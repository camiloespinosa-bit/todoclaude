-- El Gimnasio del Cerebro: retos de bienvenida (protocolo Brain Warm-up) en el panel del docente.
-- En la tarjeta de cada clase presencial el docente marca qué reto hizo ese día. El reto queda
-- para las personas que reservaron esa hora, y el panel muestra qué retos ya hizo cada una para
-- no repetirlos.
--
-- Seguridad (léelo antes de cambiar algo):
-- - Las tablas están cerradas para todos (anon y authenticated): nadie las lee directo desde el navegador.
-- - Solo se usan a través de las funciones de abajo, que revisan que quien llama haya iniciado sesión
--   con Supabase Auth y esté en la tabla `docentes` (la misma del panel de reservas).
-- - No se copian datos personales: un reto se guarda por clase (sesion_id). Las personas salen de las
--   reservas activas de esa clase; a la misma persona se la reconoce en otras clases por su WhatsApp
--   (últimos 10 dígitos) o por su correo.
-- - Este archivo está en un repositorio público: aquí va la estructura, nunca datos de estudiantes.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 001_reservas_clases.sql y 002_panel_docente.sql (tablas sesiones, reservas, docentes).

-- ---------- Tablas ----------

create table if not exists public.retos_catalogo (
  id      text primary key check (id ~ '^[a-z0-9_]{2,30}$'),
  orden   smallint not null,
  nombre  text not null check (length(nombre) between 2 and 80),
  funcion text not null check (length(funcion) between 2 and 60),
  activo  boolean not null default true
);

insert into public.retos_catalogo (id, orden, nombre, funcion) values
  ('luchins',  1, 'Jarras de Luchins',            'Flexibilidad'),
  ('pitillos', 2, 'Pitillos tramposos',           'Insight'),
  ('hanoi',    3, 'Torre de Hanoi',               'Planificación'),
  ('stroop',   4, 'Stroop saltado (Color Trap)',  'Inhibición'),
  ('puntos9',  5, 'Los 9 puntos',                 'Salir del marco'),
  ('vaso',     6, 'El vaso escondido',            'Memoria de trabajo'),
  ('hedbanz',  7, 'Hedbanz',                      'Inferencia'),
  ('buki',     8, 'Buki',                         'Razonamiento espacial')
on conflict (id) do update set orden = excluded.orden, nombre = excluded.nombre, funcion = excluded.funcion;

-- Un reto por clase. Si la clase se borra, su reto también.
create table if not exists public.retos_aplicados (
  sesion_id  uuid primary key references public.sesiones (id) on delete cascade,
  reto       text not null references public.retos_catalogo (id),
  nota       text not null default '' check (length(nota) <= 300),
  marcado_por uuid references auth.users (id) on delete set null,
  marcado_en timestamptz not null default now()
);

create index if not exists retos_aplicados_reto on public.retos_aplicados (reto);

alter table public.retos_catalogo enable row level security;
alter table public.retos_aplicados enable row level security;
revoke all on public.retos_catalogo from public, anon, authenticated;
revoke all on public.retos_aplicados from public, anon, authenticated;

-- ---------- Funciones ----------

create or replace function public.retos_docente_ok()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and es_docente(auth.uid());
$$;

-- Últimos 10 dígitos del WhatsApp: +57 300..., 57300... y 300... son la misma persona.
create or replace function public.retos_tel(p_telefono text)
returns text language sql immutable set search_path = public as $$
  select nullif(right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 10), '');
$$;

-- Para las clases que muestra el panel: el catálogo, el reto marcado en cada clase y, por cada
-- persona que reservó, los retos que ya hizo en otras clases.
create or replace function public.retos_panel(p_sesiones uuid[])
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not retos_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if p_sesiones is null or cardinality(p_sesiones) > 300 then raise exception 'DATOS_INVALIDOS'; end if;
  return json_build_object(
    'catalogo', (
      select coalesce(json_agg(json_build_object('id', c.id, 'nombre', c.nombre, 'funcion', c.funcion) order by c.orden), '[]'::json)
      from retos_catalogo c where c.activo
    ),
    'sesiones', (
      select coalesce(json_object_agg(s.id, json_build_object(
        'reto', a.reto,
        'nota', coalesce(a.nota, ''),
        'personas', (
          select coalesce(json_agg(json_build_object(
            'reserva', r.id,
            'nombre', r.nombre,
            'hechos', (
              select coalesce(json_agg(json_build_object('reto', h.reto, 'fecha', h.fecha) order by h.fecha), '[]'::json)
              from (
                select distinct a2.reto, s2.fecha
                from retos_aplicados a2
                join sesiones s2 on s2.id = a2.sesion_id
                join reservas r2 on r2.sesion_id = s2.id and r2.estado = 'activa'
                where a2.sesion_id <> s.id
                  and (retos_tel(r2.telefono) = retos_tel(r.telefono) or lower(r2.correo) = lower(r.correo))
              ) h
            )
          ) order by r.creada_en), '[]'::json)
          from reservas r where r.sesion_id = s.id and r.estado = 'activa'
        )
      )), '{}'::json)
      from sesiones s
      left join retos_aplicados a on a.sesion_id = s.id
      where s.id = any(p_sesiones)
    )
  );
end $$;

-- Marca (o cambia) el reto de una clase.
create or replace function public.reto_marcar(p_sesion uuid, p_reto text, p_nota text default '')
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not retos_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from sesiones where id = p_sesion) then raise exception 'SESION_NO_EXISTE'; end if;
  if not exists (select 1 from retos_catalogo where id = p_reto and activo) then raise exception 'RETO_NO_EXISTE'; end if;
  if length(coalesce(p_nota, '')) > 300 then raise exception 'NOTA_MUY_LARGA'; end if;
  insert into retos_aplicados (sesion_id, reto, nota, marcado_por)
  values (p_sesion, p_reto, coalesce(p_nota, ''), auth.uid())
  on conflict (sesion_id) do update set
    reto = excluded.reto, nota = excluded.nota, marcado_por = excluded.marcado_por, marcado_en = now();
  return json_build_object('sesion', p_sesion, 'reto', p_reto);
end $$;

-- Quita el reto de una clase (por si se marcó por error).
create or replace function public.reto_quitar(p_sesion uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not retos_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  delete from retos_aplicados where sesion_id = p_sesion;
  return json_build_object('sesion', p_sesion, 'reto', null);
end $$;

revoke all on function public.retos_docente_ok() from public, anon, authenticated;
revoke all on function public.retos_tel(text) from public, anon, authenticated;
revoke all on function public.retos_panel(uuid[]) from public, anon;
revoke all on function public.reto_marcar(uuid, text, text) from public, anon;
revoke all on function public.reto_quitar(uuid) from public, anon;
grant execute on function public.retos_panel(uuid[]) to authenticated;
grant execute on function public.reto_marcar(uuid, text, text) to authenticated;
grant execute on function public.reto_quitar(uuid) to authenticated;

-- Para revisar: deben salir los 8 retos.
select orden, nombre, funcion from public.retos_catalogo order by orden;
