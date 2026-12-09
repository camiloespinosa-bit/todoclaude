-- El Gimnasio del Cerebro: registro de clase de los programas individualizados.
-- Reemplaza la foto del "Registro rápido" escrito a mano: el facilitador lo llena en el celular
-- al terminar la clase (registro/index.html) y queda guardado aquí.
--
-- Seguridad (léelo antes de cambiar algo):
-- - Estas tablas tienen datos de menores. Están cerradas para todos (anon y authenticated):
--   nadie las lee directo desde el navegador.
-- - Solo se usan a través de las funciones de abajo, que revisan que quien llama haya iniciado
--   sesión con Supabase Auth y esté en la tabla `docentes` (la misma del panel de reservas).
-- - Solo se guarda el nombre de pila y un código corto. Nada de apellidos, documentos, teléfonos
--   ni datos de los papás: eso vive en el expediente de Drive.
-- - Este archivo está en un repositorio público: aquí va la estructura, nunca datos.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 002_panel_docente.sql (tabla docentes y función es_docente).

-- ---------- Tablas ----------

create table if not exists public.pi_estudiantes (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-Z]{2,4}$'),          -- por ejemplo ABC
  nombre_pila text not null check (length(nombre_pila) between 1 and 40),
  programa text not null default '' check (length(programa) <= 80),      -- por ejemplo "Lectoescritura"
  activo boolean not null default true,
  creado_en timestamptz not null default now()
);

create table if not exists public.pi_registros (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.pi_estudiantes (id) on delete cascade,
  clase_n int not null check (clase_n between 1 and 500),
  fecha date not null,
  facilitador uuid references auth.users (id) on delete set null,
  -- Escala de caritas de 1 a 5 (null si no se tomó).
  animo_llega smallint check (animo_llega between 1 and 5),
  animo_durante smallint check (animo_durante between 1 and 5),
  animo_termina smallint check (animo_termina between 1 and 5),
  -- Lista de objetivos de la guía: [{"texto": "Lee la, le, li, lo, lu", "logrado": 4, "total": 5, "nota": "..."}]
  objetivos jsonb not null default '[]'::jsonb check (jsonb_typeof(objetivos) = 'array'),
  logro text not null default '' check (length(logro) <= 2000),          -- lo que salió bien / sorprendió
  le_costo text not null default '' check (length(le_costo) <= 2000),     -- lo que no salió
  observaciones text not null default '' check (length(observaciones) <= 4000),
  alerta boolean not null default false,                                  -- algo para revisar con calma
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (estudiante_id, clase_n)
);

create index if not exists pi_registros_estudiante on public.pi_registros (estudiante_id, clase_n desc);

alter table public.pi_estudiantes enable row level security;
alter table public.pi_registros enable row level security;
revoke all on public.pi_estudiantes from public, anon, authenticated;
revoke all on public.pi_registros from public, anon, authenticated;

-- ---------- Funciones (solo docentes) ----------

create or replace function public.pi_docente_ok()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and es_docente(auth.uid());
$$;

-- Estudiantes activos, con el número de su último registro.
create or replace function public.pi_estudiantes_lista()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'programa', e.programa,
      'ultima_clase', (select max(r.clase_n) from pi_registros r where r.estudiante_id = e.id)
    ) order by e.nombre_pila)
    from pi_estudiantes e where e.activo
  ), '[]'::json);
end $$;

-- Últimos registros de un estudiante (para prellenar los objetivos y ver la historia).
create or replace function public.pi_registros_lista(p_estudiante uuid, p_limite int default 12)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(x order by x.clase_n desc) from (
      select r.id, r.clase_n, r.fecha, r.animo_llega, r.animo_durante, r.animo_termina,
             r.objetivos, r.logro, r.le_costo, r.observaciones, r.alerta, r.actualizado_en
      from pi_registros r
      where r.estudiante_id = p_estudiante
      order by r.clase_n desc
      limit least(greatest(coalesce(p_limite, 12), 1), 50)
    ) x
  ), '[]'::json);
end $$;

-- Guarda (o corrige) el registro de una clase. Valida cada objetivo.
create or replace function public.pi_registro_guardar(
  p_estudiante uuid, p_clase_n int, p_fecha date,
  p_animo_llega int, p_animo_durante int, p_animo_termina int,
  p_objetivos jsonb, p_logro text, p_le_costo text, p_observaciones text, p_alerta boolean
) returns json language plpgsql volatile security definer set search_path = public as $$
declare
  o jsonb;
  v_id uuid;
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from pi_estudiantes where id = p_estudiante and activo) then
    raise exception 'ESTUDIANTE_NO_EXISTE';
  end if;
  if p_fecha is null or p_fecha > (now() at time zone 'America/Bogota')::date + 1 then
    raise exception 'FECHA_INVALIDA';
  end if;
  if p_objetivos is null or jsonb_typeof(p_objetivos) <> 'array' or jsonb_array_length(p_objetivos) > 20 then
    raise exception 'OBJETIVOS_INVALIDOS';
  end if;
  for o in select * from jsonb_array_elements(p_objetivos) loop
    if jsonb_typeof(o) <> 'object'
       or length(coalesce(o->>'texto', '')) not between 1 and 200
       or length(coalesce(o->>'nota', '')) > 300
       or (o ? 'total' and jsonb_typeof(o->'total') <> 'null'
           and ((o->>'total')::numeric not between 1 and 50
                or (o->>'logrado')::numeric not between 0 and (o->>'total')::numeric))
    then
      raise exception 'OBJETIVOS_INVALIDOS';
    end if;
  end loop;

  insert into pi_registros as r (estudiante_id, clase_n, fecha, facilitador, animo_llega, animo_durante,
    animo_termina, objetivos, logro, le_costo, observaciones, alerta)
  values (p_estudiante, p_clase_n, p_fecha, auth.uid(), p_animo_llega, p_animo_durante, p_animo_termina,
    p_objetivos, coalesce(p_logro, ''), coalesce(p_le_costo, ''), coalesce(p_observaciones, ''), coalesce(p_alerta, false))
  on conflict (estudiante_id, clase_n) do update set
    fecha = excluded.fecha, facilitador = excluded.facilitador,
    animo_llega = excluded.animo_llega, animo_durante = excluded.animo_durante, animo_termina = excluded.animo_termina,
    objetivos = excluded.objetivos, logro = excluded.logro, le_costo = excluded.le_costo,
    observaciones = excluded.observaciones, alerta = excluded.alerta, actualizado_en = now()
  returning r.id into v_id;

  return json_build_object('id', v_id, 'clase_n', p_clase_n);
end $$;

revoke all on function public.pi_docente_ok() from public, anon, authenticated;
revoke all on function public.pi_estudiantes_lista() from public, anon;
revoke all on function public.pi_registros_lista(uuid, int) from public, anon;
revoke all on function public.pi_registro_guardar(uuid, int, date, int, int, int, jsonb, text, text, text, boolean) from public, anon;
grant execute on function public.pi_estudiantes_lista() to authenticated;
grant execute on function public.pi_registros_lista(uuid, int) to authenticated;
grant execute on function public.pi_registro_guardar(uuid, int, date, int, int, int, jsonb, text, text, text, boolean) to authenticated;

-- ---------- Alta de estudiantes (una vez, en el SQL Editor) ----------
-- insert into pi_estudiantes (codigo, nombre_pila, programa) values ('ABC', 'NOMBRE_DE_PILA', 'PROGRAMA');
-- Para que Adriana entre: créale usuario en Authentication > Users (Auto Confirm) y luego
-- insert into docentes (user_id) select id from auth.users where email = 'CORREO_DE_ADRIANA';
