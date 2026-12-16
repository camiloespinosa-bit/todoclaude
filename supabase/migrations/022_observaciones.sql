-- El Gimnasio del Cerebro: ficha única de estudiante y observaciones (línea base y seguimiento).
--
-- Qué trae este archivo:
-- 1. `estudiantes`: una sola ficha por estudiante, para todos los programas. La app del estudiante
--    (Mi Gimnasio), las reservas, el registro de clase y las observaciones se cuelgan de ella.
--    Las cuentas de familia con Google, los pagos, la asistencia y el docente por sesión llegan en
--    migraciones siguientes sobre esta misma tabla.
-- 2. `obs_*`: las observaciones que vienen de la plataforma anterior (Lovable), empezando por la
--    Fase Crítica (11 a 15 años). Se llaman "observación" y "reporte de avance", nunca "evaluación".
--    La primera observación de cada estudiante es su línea base.
--
-- Seguridad (léelo antes de cambiar algo):
-- - Estas tablas tienen datos de menores. Están cerradas para todos (anon y authenticated): nadie
--   las lee directo desde el navegador. Solo se usan con las funciones de abajo.
-- - Las funciones de docente revisan que quien llama haya iniciado sesión y esté en `docentes`.
-- - El estudiante entra con un enlace personal de 64 caracteres. Del enlace solo se guarda la huella
--   (sha256). Vence a los 14 días o cuando el docente cierra la observación, y un enlace equivocado
--   tarda medio segundo en responder (frena adivinanzas).
-- - Solo se guarda el nombre de pila, un código y el mes y año de nacimiento (para la edad en meses).
--   Nada de apellidos, documentos, teléfonos ni datos de los papás.
-- - Sin autorización de la familia no se puede crear una observación (ver obs_autorizado). La única
--   excepción son las fichas de prueba (`es_prueba`), que no son personas reales.
-- - Este archivo está en un repositorio público: aquí va la estructura, nunca datos.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 018_registro_clases.sql y 019_autorizacion_programas.sql.

-- ---------- Ficha única de estudiante ----------

create table if not exists public.estudiantes (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-Z0-9]{2,8}$'),              -- por ejemplo CR01
  nombre_pila text not null check (length(nombre_pila) between 1 and 40),
  -- Solo mes y año (siempre el día 1). Sirve para la edad en meses de las observaciones.
  nacimiento_mes date check (nacimiento_mes is null or extract(day from nacimiento_mes) = 1),
  fase text not null check (fase in ('sensorial', 'ludica', 'logica', 'critica', 'experta', 'adulto_vital')),
  -- Programa en el que está: inglés de adultos, fase CCA, programa individualizado o aviación.
  programa text not null check (programa in ('adultos', 'fase_cca', 'individualizado', 'aviacion')),
  -- Nivel del programa de inglés, si aplica.
  nivel text check (nivel in ('rookie', 'rookie_plus', 'gladiator', 'gladiator_plus', 'avenger')),
  -- Enlace con el registro de clase y su consentimiento (programas individualizados), si existe.
  pi_estudiante_id uuid unique references public.pi_estudiantes (id) on delete set null,
  es_prueba boolean not null default false,                                     -- ficha inventada, para probar
  activo boolean not null default true,
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now()
);

alter table public.estudiantes enable row level security;
revoke all on public.estudiantes from public, anon, authenticated;

-- ---------- Observaciones ----------

-- Tareas de cada fase. Solo nombres y orden: el contenido de las tareas y los bancos de preguntas
-- nunca van en este repositorio público (se verían las respuestas).
create table if not exists public.obs_tareas (
  id text primary key check (id ~ '^[a-z_]+\.[a-z_]+$'),                   -- fase.tarea
  fase text not null,
  area text not null check (area in ('DC', 'HL', 'IE')),
  orden smallint not null,
  nombre text not null,
  activa boolean not null default true
);

-- Versiones del consentimiento que autorizan observaciones. Empieza VACÍA a propósito: la versión
-- actual (pi-2026-12-v1) es de los programas individualizados y no habla de observaciones. Cuando el
-- abogado apruebe una versión que las cubra, se agrega aquí con un insert.
create table if not exists public.obs_versiones_autorizacion (
  version text primary key check (length(version) between 1 and 20),
  agregada_en timestamptz not null default now()
);

create table if not exists public.obs_sesiones (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  fase text not null,
  tipo text not null check (tipo in ('linea_base', 'seguimiento')),
  edad_meses smallint check (edad_meses between 0 and 1500),                -- al crearla
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  vence_en timestamptz not null default now() + interval '14 days',
  cerrada_en timestamptz,
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now()
);

create table if not exists public.obs_resultados (
  id uuid primary key default gen_random_uuid(),
  sesion_id uuid not null references public.obs_sesiones (id) on delete cascade,
  tarea_id text not null references public.obs_tareas (id),
  -- Datos crudos de la tarea (aciertos, tiempos, niveles...). Se guardan tal cual para poder
  -- recalcular si la fórmula cambia.
  metricas jsonb not null check (jsonb_typeof(metricas) = 'object'),
  version_app text not null default '' check (length(version_app) <= 40),
  -- Índice de 0 a 100 y semáforo: los calcula el servidor en el paso siguiente (tareas). Es tamizaje
  -- con umbrales de diseño, no diagnóstico ni normas por edad.
  indice smallint check (indice between 0 and 100),
  version_formula text,
  guardado_en timestamptz not null default now(),
  unique (sesion_id, tarea_id)                                               -- si se repite, queda la última
);

create index if not exists obs_sesiones_estudiante on public.obs_sesiones (estudiante_id, creado_en desc);

alter table public.obs_tareas enable row level security;
alter table public.obs_versiones_autorizacion enable row level security;
alter table public.obs_sesiones enable row level security;
alter table public.obs_resultados enable row level security;
revoke all on public.obs_tareas from public, anon, authenticated;
revoke all on public.obs_versiones_autorizacion from public, anon, authenticated;
revoke all on public.obs_sesiones from public, anon, authenticated;
revoke all on public.obs_resultados from public, anon, authenticated;

-- Las 13 tareas del tamizaje de la Fase Crítica (las mismas de la plataforma anterior).
insert into public.obs_tareas (id, fase, area, orden, nombre) values
  ('critica.dc_working_memory',        'critica', 'DC', 1, 'Secuencias Complejas'),
  ('critica.dc_inhibitory_control',    'critica', 'DC', 2, 'Freno de Emergencia'),
  ('critica.dc_cognitive_flexibility', 'critica', 'DC', 3, 'Cambio de Reglas'),
  ('critica.dc_planning',              'critica', 'DC', 4, 'Camaleón Mental'),
  ('critica.dc_sustained_attention',   'critica', 'DC', 5, 'Código Veloz'),
  ('critica.hl_receptive_vocabulary',  'critica', 'HL', 1, 'Palabras Ocultas'),
  ('critica.hl_reading_comprehension', 'critica', 'HL', 2, 'Detector de Falacias'),
  ('critica.hl_analogy_bridge',        'critica', 'HL', 3, 'Puente de Analogías'),
  ('critica.hl_reading_inference',     'critica', 'HL', 4, 'Lector entre Líneas'),
  ('critica.ie_emotion_recognition',   'critica', 'IE', 1, 'Radar Emocional'),
  ('critica.ie_thermometer',           'critica', 'IE', 2, 'Mi Termómetro'),
  ('critica.ie_perspective_taking',    'critica', 'IE', 3, 'La Otra Cara'),
  ('critica.ie_frustration_tolerance', 'critica', 'IE', 4, 'Bajo Presión')
on conflict (id) do nothing;

-- ---------- Ayudas internas ----------

create or replace function public.obs_huella(p_token text)
returns text language sql immutable set search_path = public as $$
  select case when p_token ~ '^[0-9a-f]{64}$' then encode(sha256(convert_to(p_token, 'UTF8')), 'hex') end;
$$;

-- ¿La familia autorizó las observaciones? Las fichas de prueba no lo necesitan. Las reales necesitan
-- su última autorización firmada con participación = Sí y en una versión que cubra observaciones.
create or replace function public.obs_autorizado(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.es_prueba or exists (
      select 1 from (
        select a.version, a.participacion from pi_autorizaciones a
         where a.estudiante_id = e.pi_estudiante_id
         order by a.aceptado_en desc limit 1
      ) ultima
      where ultima.participacion
        and ultima.version in (select version from obs_versiones_autorizacion))
    from estudiantes e where e.id = p_estudiante
  ), false);
$$;

revoke all on function public.obs_huella(text) from public, anon, authenticated;
revoke all on function public.obs_autorizado(uuid) from public, anon, authenticated;

-- ---------- Docentes ----------

-- Fichas activas, con su autorización y sus observaciones.
create or replace function public.est_lista()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'nacimiento_mes', e.nacimiento_mes,
      'fase', e.fase, 'programa', e.programa, 'nivel', e.nivel, 'pi_estudiante_id', e.pi_estudiante_id, 'es_prueba', e.es_prueba,
      'obs_autorizado', obs_autorizado(e.id),
      'observaciones', (
        select coalesce(json_agg(json_build_object(
          'id', s.id, 'tipo', s.tipo, 'fase', s.fase, 'creado_en', s.creado_en,
          'abierta', s.cerrada_en is null and s.vence_en > now(),
          'tareas_hechas', (select count(*) from obs_resultados r where r.sesion_id = s.id)
        ) order by s.creado_en desc), '[]'::json)
        from obs_sesiones s where s.estudiante_id = e.id)
    ) order by e.nombre_pila)
    from estudiantes e where e.activo
  ), '[]'::json);
end $$;

-- Crea o corrige una ficha. Con p_id null crea una nueva.
create or replace function public.est_guardar(
  p_id uuid, p_codigo text, p_nombre text, p_nacimiento_mes date, p_fase text, p_programa text, p_nivel text,
  p_pi_estudiante uuid, p_es_prueba boolean
) returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v_id uuid;
  v_mes date := case when p_nacimiento_mes is null then null else date_trunc('month', p_nacimiento_mes)::date end;
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if coalesce(upper(trim(p_codigo)), '') !~ '^[A-Z0-9]{2,8}$'
     or length(trim(coalesce(p_nombre, ''))) not between 1 and 40
     or coalesce(p_fase, '') not in ('sensorial', 'ludica', 'logica', 'critica', 'experta', 'adulto_vital')
     or coalesce(p_programa, '') not in ('adultos', 'fase_cca', 'individualizado', 'aviacion')
     or coalesce(nullif(p_nivel, ''), 'rookie') not in ('rookie', 'rookie_plus', 'gladiator', 'gladiator_plus', 'avenger')
  then
    raise exception 'DATOS_INVALIDOS';
  end if;
  if exists (select 1 from estudiantes where codigo = upper(trim(p_codigo)) and id is distinct from p_id) then
    raise exception 'CODIGO_EN_USO';
  end if;
  if v_mes is not null and (v_mes > now()::date or v_mes < date '1900-01-01') then
    raise exception 'FECHA_INVALIDA';
  end if;
  if p_pi_estudiante is not null and not exists (select 1 from pi_estudiantes where id = p_pi_estudiante) then
    raise exception 'ESTUDIANTE_NO_EXISTE';
  end if;
  if p_id is null then
    insert into estudiantes (codigo, nombre_pila, nacimiento_mes, fase, programa, nivel, pi_estudiante_id, es_prueba, creado_por)
    values (upper(trim(p_codigo)), trim(p_nombre), v_mes, p_fase, p_programa, nullif(p_nivel, ''), p_pi_estudiante,
            coalesce(p_es_prueba, false), auth.uid())
    returning id into v_id;
  else
    update estudiantes set codigo = upper(trim(p_codigo)), nombre_pila = trim(p_nombre), nacimiento_mes = v_mes,
      fase = p_fase, programa = p_programa, nivel = nullif(p_nivel, ''), pi_estudiante_id = p_pi_estudiante,
      es_prueba = coalesce(p_es_prueba, false)
     where id = p_id and activo
    returning id into v_id;
    if v_id is null then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
  end if;
  return json_build_object('id', v_id);
end $$;

-- Abre una observación y devuelve el enlace del estudiante una sola vez. La primera de cada
-- estudiante es su línea base; las siguientes, seguimiento.
create or replace function public.obs_sesion_crear(p_estudiante uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  e estudiantes;
  v_token text;
  v_id uuid;
  v_tipo text;
  v_vence timestamptz;
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into e from estudiantes where id = p_estudiante and activo;
  if e.id is null then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
  if not obs_autorizado(e.id) then raise exception 'SIN_AUTORIZACION'; end if;
  if not exists (select 1 from obs_tareas where fase = e.fase and activa) then
    raise exception 'FASE_SIN_TAREAS';                                       -- por ahora solo Crítica
  end if;
  -- Una sola observación abierta por estudiante.
  update obs_sesiones set cerrada_en = now()
   where estudiante_id = e.id and cerrada_en is null and vence_en > now()
     and not exists (select 1 from obs_resultados r where r.sesion_id = obs_sesiones.id);
  if exists (select 1 from obs_sesiones where estudiante_id = e.id and cerrada_en is null and vence_en > now()) then
    raise exception 'YA_HAY_UNA_ABIERTA';
  end if;
  v_tipo := case when exists (
      select 1 from obs_sesiones s where s.estudiante_id = e.id
         and exists (select 1 from obs_resultados r where r.sesion_id = s.id))
    then 'seguimiento' else 'linea_base' end;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into obs_sesiones (estudiante_id, fase, tipo, edad_meses, token_sha256, creado_por)
  values (e.id, e.fase, v_tipo,
          case when e.nacimiento_mes is null then null
               else (extract(year from age(now()::date, e.nacimiento_mes)) * 12
                   + extract(month from age(now()::date, e.nacimiento_mes)))::smallint end,
          obs_huella(v_token), auth.uid())
  returning id, vence_en into v_id, v_vence;
  return json_build_object('id', v_id, 'tipo', v_tipo, 'token', v_token, 'vence_en', v_vence);
end $$;

-- Cierra una observación: el enlace deja de servir.
create or replace function public.obs_sesion_cerrar(p_sesion uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update obs_sesiones set cerrada_en = coalesce(cerrada_en, now()) where id = p_sesion;
  if not found then raise exception 'SESION_NO_EXISTE'; end if;
  return json_build_object('id', p_sesion);
end $$;

-- Resultados crudos de una observación (para el reporte de avance).
create or replace function public.obs_resultados_ver(p_sesion uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'tarea', t.id, 'area', t.area, 'nombre', t.nombre, 'metricas', r.metricas,
      'indice', r.indice, 'version_formula', r.version_formula, 'guardado_en', r.guardado_en
    ) order by t.area, t.orden)
    from obs_resultados r join obs_tareas t on t.id = r.tarea_id
    where r.sesion_id = p_sesion
  ), '[]'::json);
end $$;

-- ---------- Estudiante (con el enlace) ----------

-- Qué ve el estudiante al abrir su enlace: su nombre de pila y las tareas, con las que ya hizo.
-- Null si el enlace no sirve (no dice por qué).
create or replace function public.obs_ver(p_token text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  s obs_sesiones;
  v json;
begin
  select * into s from obs_sesiones
   where token_sha256 = obs_huella(p_token) and cerrada_en is null and vence_en > now();
  if s.id is null then perform pg_sleep(0.5); return null; end if;
  select json_build_object(
    'nombre', e.nombre_pila, 'fase', s.fase, 'tipo', s.tipo,
    'tareas', (select json_agg(json_build_object(
        'id', t.id, 'area', t.area, 'orden', t.orden, 'nombre', t.nombre,
        'hecha', exists (select 1 from obs_resultados r where r.sesion_id = s.id and r.tarea_id = t.id)
      ) order by t.area, t.orden)
      from obs_tareas t where t.fase = s.fase and t.activa))
    into v
    from estudiantes e where e.id = s.estudiante_id;
  return v;
end $$;

-- Guarda los datos crudos de una tarea. Si la tarea se repite, queda la última.
create or replace function public.obs_guardar(p_token text, p_tarea text, p_metricas jsonb, p_version_app text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  s obs_sesiones;
begin
  select * into s from obs_sesiones
   where token_sha256 = obs_huella(p_token) and cerrada_en is null and vence_en > now();
  if s.id is null then perform pg_sleep(0.5); raise exception 'ENLACE_INVALIDO'; end if;
  if not exists (select 1 from obs_tareas where id = p_tarea and fase = s.fase and activa) then
    raise exception 'TAREA_INVALIDA';
  end if;
  if p_metricas is null or jsonb_typeof(p_metricas) <> 'object' or octet_length(p_metricas::text) > 200000 then
    raise exception 'DATOS_INVALIDOS';
  end if;
  insert into obs_resultados (sesion_id, tarea_id, metricas, version_app)
  values (s.id, p_tarea, p_metricas, left(coalesce(p_version_app, ''), 40))
  on conflict (sesion_id, tarea_id) do update set
    metricas = excluded.metricas, version_app = excluded.version_app,
    indice = null, version_formula = null, guardado_en = now();
  return json_build_object('tarea', p_tarea, 'guardado', true);
end $$;

revoke all on function public.est_lista() from public, anon;
revoke all on function public.est_guardar(uuid, text, text, date, text, text, text, uuid, boolean) from public, anon;
revoke all on function public.obs_sesion_crear(uuid) from public, anon;
revoke all on function public.obs_sesion_cerrar(uuid) from public, anon;
revoke all on function public.obs_resultados_ver(uuid) from public, anon;
revoke all on function public.obs_ver(text) from public;
revoke all on function public.obs_guardar(text, text, jsonb, text) from public;
grant execute on function public.est_lista() to authenticated;
grant execute on function public.est_guardar(uuid, text, text, date, text, text, text, uuid, boolean) to authenticated;
grant execute on function public.obs_sesion_crear(uuid) to authenticated;
grant execute on function public.obs_sesion_cerrar(uuid) to authenticated;
grant execute on function public.obs_resultados_ver(uuid) to authenticated;
grant execute on function public.obs_ver(text) to anon, authenticated;
grant execute on function public.obs_guardar(text, text, jsonb, text) to anon, authenticated;
