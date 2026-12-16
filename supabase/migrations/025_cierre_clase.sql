-- El Gimnasio del Cerebro: cierre de clase y resumen para Mi Gimnasio (la app del estudiante).
--
-- Qué trae este archivo:
-- 1. `clase_cierres`: lo que el docente anota al terminar cada clase de cada estudiante, en menos de
--    2 minutos: sesión de la malla (1 a 20), tema, retro para el estudiante, minutos de fluidez si los
--    midió y el reto para la casa. Cerrar una clase la marca como "asistió".
-- 2. `clase_errores`: hasta 5 errores por clase, con lo que dijo, la forma mejor y por qué. Es lo que
--    la app muestra en "Mis errores".
-- 3. `mg_resumen`: todo lo que ve la app en una sola llamada (nivel, meta de fluidez, clases vistas,
--    próxima clase y con qué docente, últimas retros y errores).
--
-- Metas de fluidez por nivel (decisión de Camilo, 12 dic 2026), en segundos:
--   Rookie 120-240, Rookie+ 240-360, Gladiator 360-480, Gladiator+ 480-600, Avenger 600 o más.
--
-- Seguridad: tablas cerradas; el docente solo cierra clases de sus sesiones (o administración); la
-- familia solo ve su ficha vinculada y, si es menor, con la autorización aceptada (ver 023).
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 022, 023 y 024.

create table if not exists public.clase_cierres (
  id uuid primary key default gen_random_uuid(),
  reserva_id uuid not null unique references public.reservas (id) on delete cascade,
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  docente_id uuid references auth.users (id) on delete set null,
  sesion_malla smallint check (sesion_malla between 1 and 20),
  tema text not null default '' check (length(tema) <= 120),
  retro text not null default '' check (length(retro) <= 600),
  fluidez_seg smallint check (fluidez_seg between 0 and 1800),
  reto text not null default '' check (length(reto) <= 200),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists public.clase_errores (
  id uuid primary key default gen_random_uuid(),
  cierre_id uuid not null references public.clase_cierres (id) on delete cascade,
  orden smallint not null check (orden between 1 and 5),
  dijo text not null check (length(dijo) between 1 and 200),
  mejor text not null check (length(mejor) between 1 and 200),
  porque text not null default '' check (length(porque) <= 300),
  unique (cierre_id, orden)
);

create index if not exists clase_cierres_estudiante on public.clase_cierres (estudiante_id, creado_en desc);

alter table public.clase_cierres enable row level security;
alter table public.clase_errores enable row level security;
revoke all on public.clase_cierres from public, anon, authenticated;
revoke all on public.clase_errores from public, anon, authenticated;

create or replace function public.clase_cerrada(p_reserva uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from clase_cierres where reserva_id = p_reserva);
$$;
revoke all on function public.clase_cerrada(uuid) from public, anon, authenticated;

-- Meta de fluidez del nivel, en segundos. Avenger no tiene techo (max null).
create or replace function public.meta_fluidez(p_nivel text)
returns json language sql immutable set search_path = public as $$
  select case p_nivel
    when 'rookie'         then json_build_object('min', 120, 'max', 240)
    when 'rookie_plus'    then json_build_object('min', 240, 'max', 360)
    when 'gladiator'      then json_build_object('min', 360, 'max', 480)
    when 'gladiator_plus' then json_build_object('min', 480, 'max', 600)
    when 'avenger'        then json_build_object('min', 600, 'max', null)
  end;
$$;

-- ---------- Docente ----------

-- Cierra (o corrige) la clase de una reserva. p_errores: lista de hasta 5 {dijo, mejor, porque}.
-- Reemplaza los errores anteriores de ese cierre.
create or replace function public.doc_cerrar_clase(
  p_reserva uuid, p_sesion_malla smallint, p_tema text, p_retro text,
  p_fluidez_seg smallint, p_reto text, p_errores jsonb default '[]'::jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v_r reservas; v_fecha date; v_cierre uuid; v_e jsonb; v_i integer := 0;
begin
  select r.* into v_r from reservas r where r.id = p_reserva and r.estado = 'activa';
  if v_r.id is null then raise exception 'RESERVA_NO_EXISTE'; end if;
  if not da_sesion(v_r.sesion_id) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if v_r.estudiante_id is null then raise exception 'RESERVA_SIN_FICHA'; end if;   -- administración la vincula
  select fecha into v_fecha from sesiones where id = v_r.sesion_id;
  if v_fecha > ahora_bogota()::date then raise exception 'CLASE_FUTURA'; end if;
  if jsonb_typeof(coalesce(p_errores, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_errores, '[]'::jsonb)) > 5 then
    raise exception 'ERRORES_INVALIDOS';
  end if;

  insert into clase_cierres (reserva_id, estudiante_id, docente_id, sesion_malla, tema, retro, fluidez_seg, reto)
  values (p_reserva, v_r.estudiante_id, auth.uid(), p_sesion_malla, coalesce(btrim(p_tema), ''),
          coalesce(btrim(p_retro), ''), p_fluidez_seg, coalesce(btrim(p_reto), ''))
  on conflict (reserva_id) do update set
    sesion_malla = excluded.sesion_malla, tema = excluded.tema, retro = excluded.retro,
    fluidez_seg = excluded.fluidez_seg, reto = excluded.reto, actualizado_en = now()
  returning id into v_cierre;

  delete from clase_errores where cierre_id = v_cierre;
  for v_e in select * from jsonb_array_elements(coalesce(p_errores, '[]'::jsonb)) loop
    v_i := v_i + 1;
    insert into clase_errores (cierre_id, orden, dijo, mejor, porque)
    values (v_cierre, v_i, btrim(v_e->>'dijo'), btrim(v_e->>'mejor'), coalesce(btrim(v_e->>'porque'), ''));
  end loop;

  update reservas set asistencia = 'asistio', asistencia_por = auth.uid(), asistencia_en = now()
   where id = p_reserva and asistencia is distinct from 'asistio';
  return json_build_object('cierre_id', v_cierre);
end $$;

-- Lo anotado en una reserva (para corregir un cierre).
create or replace function public.doc_cierre_ver(p_reserva uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_sesion uuid;
begin
  select sesion_id into v_sesion from reservas where id = p_reserva;
  if v_sesion is null or not da_sesion(v_sesion) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return (select json_build_object(
            'sesion_malla', c.sesion_malla, 'tema', c.tema, 'retro', c.retro, 'fluidez_seg', c.fluidez_seg,
            'reto', c.reto,
            'errores', coalesce((select json_agg(json_build_object('dijo', x.dijo, 'mejor', x.mejor, 'porque', x.porque)
                                                 order by x.orden) from clase_errores x where x.cierre_id = c.id), '[]'::json))
          from clase_cierres c where c.reserva_id = p_reserva);
end $$;

-- ---------- Mi Gimnasio ----------

create or replace function public.mg_resumen(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_e estudiantes;
begin
  if not mg_puede_ver(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into v_e from estudiantes where id = p_estudiante;
  return json_build_object(
    'estudiante', json_build_object('nombre', v_e.nombre_pila, 'programa', v_e.programa, 'fase', v_e.fase,
                                    'nivel', v_e.nivel),
    'meta_fluidez', meta_fluidez(v_e.nivel),
    'clases_vistas', (select count(*) from reservas where estudiante_id = p_estudiante and estado = 'activa'
                                                       and asistencia = 'asistio'),
    'sesion_malla', (select c.sesion_malla from clase_cierres c where c.estudiante_id = p_estudiante
                       and c.sesion_malla is not null order by c.creado_en desc limit 1),
    'ultima_fluidez_seg', (select c.fluidez_seg from clase_cierres c where c.estudiante_id = p_estudiante
                             and c.fluidez_seg is not null order by c.creado_en desc limit 1),
    'proxima', (select json_build_object('fecha', s.fecha, 'inicio', s.inicio, 'modalidad', s.modalidad,
                                         'enlace_meet', s.enlace_meet,
                                         'docente', (select nombre_visible from cuentas where user_id = s.docente_id))
                  from reservas r join sesiones s on s.id = r.sesion_id
                 where r.estudiante_id = p_estudiante and r.estado = 'activa'
                   and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
                 order by s.fecha, s.inicio limit 1),
    'retros', coalesce((select json_agg(x) from (
                 select s.fecha, c.sesion_malla, c.tema, c.retro, c.reto, c.fluidez_seg,
                        (select nombre_visible from cuentas where user_id = c.docente_id) as docente
                   from clase_cierres c join reservas r on r.id = c.reserva_id join sesiones s on s.id = r.sesion_id
                  where c.estudiante_id = p_estudiante order by s.fecha desc, s.inicio desc limit 5) x), '[]'::json),
    'errores', coalesce((select json_agg(x) from (
                 select s.fecha, e.dijo, e.mejor, e.porque
                   from clase_errores e join clase_cierres c on c.id = e.cierre_id
                   join reservas r on r.id = c.reserva_id join sesiones s on s.id = r.sesion_id
                  where c.estudiante_id = p_estudiante order by s.fecha desc, e.orden limit 10) x), '[]'::json)
  );
end $$;

revoke all on function public.meta_fluidez(text) from public, anon;
revoke all on function public.doc_cerrar_clase(uuid, smallint, text, text, smallint, text, jsonb) from public, anon;
revoke all on function public.doc_cierre_ver(uuid) from public, anon;
revoke all on function public.mg_resumen(uuid) from public, anon;
grant execute on function public.meta_fluidez(text) to authenticated;
grant execute on function public.doc_cerrar_clase(uuid, smallint, text, text, smallint, text, jsonb) to authenticated;
grant execute on function public.doc_cierre_ver(uuid) to authenticated;
grant execute on function public.mg_resumen(uuid) to authenticated;
