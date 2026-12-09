-- El Gimnasio del Cerebro: consentimiento informado y autorización de datos de los programas
-- individualizados, firmado por la familia en el celular (autorizacion/index.html).
--
-- Cómo funciona:
-- - El facilitador crea un enlace personal para un estudiante desde registro/index.html y lo manda
--   por WhatsApp. El enlace vence en 14 días y sirve una sola vez.
-- - La familia lo abre, lee el consentimiento, marca Sí o No en cada autorización y firma con su
--   nombre y documento. Aquí queda la prueba: quién, cuándo, qué versión del texto y qué marcó.
--
-- Seguridad (léelo antes de cambiar algo):
-- - Las tablas están cerradas para todos (anon y authenticated). Solo se usan con las funciones
--   de abajo.
-- - Del enlace solo se guarda la huella (sha256), nunca el enlace. Sin el enlace no se puede ver
--   ni firmar nada, y un enlace equivocado tarda medio segundo en responder (frena adivinanzas).
-- - Ver el estado de las autorizaciones y crear enlaces pide sesión de docente (tabla docentes).
-- - Esta tabla sí guarda el nombre completo del niño y el nombre y documento de quien firma: es
--   la prueba de la autorización que exige la Ley 1581 de 2012. No va a ningún otro lado.
-- - Este archivo está en un repositorio público: aquí va la estructura, nunca datos.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 018_registro_clases.sql (pi_estudiantes y pi_docente_ok).
--
-- Versiones del texto: el texto exacto de cada versión está en autorizacion/index.html (el historial
-- de git guarda las anteriores). Si cambias el texto, crea una versión nueva y agrégala a la lista de
-- pi_autorizacion_firmar.

-- ---------- Tablas ----------

create table if not exists public.pi_autorizacion_enlaces (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.pi_estudiantes (id) on delete cascade,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now(),
  vence_en timestamptz not null default now() + interval '14 days',
  usado_en timestamptz
);

create table if not exists public.pi_autorizaciones (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.pi_estudiantes (id) on delete cascade,
  enlace_id uuid references public.pi_autorizacion_enlaces (id) on delete set null,
  version text not null check (length(version) between 1 and 20),
  -- Quién firma y por quién
  estudiante_nombre text not null check (length(estudiante_nombre) between 2 and 120),
  firma_nombre text not null check (length(firma_nombre) between 3 and 120),
  firma_documento text not null check (length(firma_documento) between 4 and 30),
  firma_parentesco text not null check (length(firma_parentesco) between 2 and 40),
  firma_telefono text not null default '' check (length(firma_telefono) <= 30),
  segundo_cuidador text not null default '' check (length(segundo_cuidador) <= 120),
  -- Respuestas (cada una Sí o No por separado)
  participacion boolean not null,
  datos_sensibles boolean not null,
  herramientas_digitales boolean not null,
  fotos_familia boolean not null,
  fotos_redes text not null check (fotos_redes in ('con_cara', 'sin_cara', 'no')),
  whatsapp boolean not null,
  opinion_estudiante text not null check (opinion_estudiante in ('si', 'no_aplica')),
  -- Constancia técnica
  navegador text not null default '' check (length(navegador) <= 300),
  aceptado_en timestamptz not null default now()
);

create index if not exists pi_autorizaciones_estudiante on public.pi_autorizaciones (estudiante_id, aceptado_en desc);
create index if not exists pi_autorizacion_enlaces_estudiante on public.pi_autorizacion_enlaces (estudiante_id);

alter table public.pi_autorizacion_enlaces enable row level security;
alter table public.pi_autorizaciones enable row level security;
revoke all on public.pi_autorizacion_enlaces from public, anon, authenticated;
revoke all on public.pi_autorizaciones from public, anon, authenticated;

-- Huella de un enlace. Solo acepta enlaces bien formados (64 caracteres hexadecimales).
create or replace function public.pi_autorizacion_huella(p_token text)
returns text language sql immutable set search_path = public as $$
  select case when p_token ~ '^[0-9a-f]{64}$' then encode(sha256(convert_to(p_token, 'UTF8')), 'hex') end;
$$;
revoke all on function public.pi_autorizacion_huella(text) from public, anon, authenticated;

-- ---------- Docentes ----------

-- Crea un enlace nuevo para un estudiante. Anula los enlaces anteriores que no se usaron.
-- Devuelve el enlace una sola vez: no se puede volver a consultar.
create or replace function public.pi_autorizacion_enlace_crear(p_estudiante uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v_token text;
  v_vence timestamptz;
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from pi_estudiantes where id = p_estudiante and activo) then
    raise exception 'ESTUDIANTE_NO_EXISTE';
  end if;
  update pi_autorizacion_enlaces set vence_en = now()
   where estudiante_id = p_estudiante and usado_en is null and vence_en > now();
  -- Dos uuid aleatorios: 64 caracteres hexadecimales, imposible de adivinar.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into pi_autorizacion_enlaces (estudiante_id, token_sha256, creado_por)
  values (p_estudiante, pi_autorizacion_huella(v_token), auth.uid())
  returning vence_en into v_vence;
  return json_build_object('token', v_token, 'vence_en', v_vence);
end $$;

-- Estado de cada estudiante activo: su última autorización firmada y si hay un enlace pendiente.
create or replace function public.pi_autorizaciones_estado()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'nombre', e.nombre_pila, 'programa', e.programa,
      'autorizacion', (
        select json_build_object(
          'version', a.version, 'aceptado_en', a.aceptado_en,
          'firma_nombre', a.firma_nombre, 'firma_parentesco', a.firma_parentesco,
          'participacion', a.participacion, 'datos_sensibles', a.datos_sensibles,
          'herramientas_digitales', a.herramientas_digitales, 'fotos_familia', a.fotos_familia,
          'fotos_redes', a.fotos_redes, 'whatsapp', a.whatsapp)
        from pi_autorizaciones a where a.estudiante_id = e.id
        order by a.aceptado_en desc limit 1),
      'enlace_vence', (
        select max(l.vence_en) from pi_autorizacion_enlaces l
        where l.estudiante_id = e.id and l.usado_en is null and l.vence_en > now())
    ) order by e.nombre_pila)
    from pi_estudiantes e where e.activo
  ), '[]'::json);
end $$;

-- ---------- Familias (con el enlace) ----------

-- Qué muestra la página al abrir el enlace. Null si el enlace no sirve (no dice por qué).
create or replace function public.pi_autorizacion_ver(p_token text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v json;
begin
  select json_build_object('nombre', e.nombre_pila, 'firmada', l.usado_en is not null)
    into v
    from pi_autorizacion_enlaces l
    join pi_estudiantes e on e.id = l.estudiante_id
   where l.token_sha256 = pi_autorizacion_huella(p_token)
     and (l.usado_en is not null or l.vence_en > now());
  if v is null then perform pg_sleep(0.5); end if;
  return v;
end $$;

-- Guarda la firma. Valida cada respuesta: todas son obligatorias y van por separado.
create or replace function public.pi_autorizacion_firmar(p_token text, p_version text, p_datos jsonb)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  l pi_autorizacion_enlaces;
  v_cuando timestamptz;
  v_navegador text;
  b text;
begin
  select * into l from pi_autorizacion_enlaces
   where token_sha256 = pi_autorizacion_huella(p_token)
   for update;
  if l.id is null or (l.usado_en is null and l.vence_en <= now()) then
    perform pg_sleep(0.5);
    raise exception 'ENLACE_INVALIDO';
  end if;
  if l.usado_en is not null then raise exception 'YA_FIRMADA'; end if;
  if p_version is null or p_version not in ('pi-2026-12-v1') then raise exception 'VERSION_INVALIDA'; end if;

  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;
  foreach b in array array['participacion', 'datos_sensibles', 'herramientas_digitales', 'fotos_familia', 'whatsapp', 'declaracion'] loop
    if jsonb_typeof(p_datos->b) is distinct from 'boolean' then raise exception 'DATOS_INVALIDOS'; end if;
  end loop;
  if (p_datos->>'declaracion')::boolean is not true then raise exception 'DATOS_INVALIDOS'; end if;
  if coalesce(p_datos->>'fotos_redes', '') not in ('con_cara', 'sin_cara', 'no')
     or coalesce(p_datos->>'opinion_estudiante', '') not in ('si', 'no_aplica')
     or length(trim(coalesce(p_datos->>'estudiante_nombre', ''))) not between 2 and 120
     or length(trim(coalesce(p_datos->>'firma_nombre', ''))) not between 3 and 120
     or length(trim(coalesce(p_datos->>'firma_documento', ''))) not between 4 and 30
     or length(trim(coalesce(p_datos->>'firma_parentesco', ''))) not between 2 and 40
     or length(trim(coalesce(p_datos->>'firma_telefono', ''))) > 30
     or length(trim(coalesce(p_datos->>'segundo_cuidador', ''))) > 120
  then
    raise exception 'DATOS_INVALIDOS';
  end if;

  begin
    v_navegador := left(coalesce(current_setting('request.headers', true)::json->>'user-agent', ''), 300);
  exception when others then
    v_navegador := '';
  end;

  insert into pi_autorizaciones (estudiante_id, enlace_id, version, estudiante_nombre, firma_nombre,
    firma_documento, firma_parentesco, firma_telefono, segundo_cuidador, participacion, datos_sensibles,
    herramientas_digitales, fotos_familia, fotos_redes, whatsapp, opinion_estudiante, navegador)
  values (l.estudiante_id, l.id, p_version, trim(p_datos->>'estudiante_nombre'), trim(p_datos->>'firma_nombre'),
    trim(p_datos->>'firma_documento'), trim(p_datos->>'firma_parentesco'), trim(coalesce(p_datos->>'firma_telefono', '')),
    trim(coalesce(p_datos->>'segundo_cuidador', '')), (p_datos->>'participacion')::boolean,
    (p_datos->>'datos_sensibles')::boolean, (p_datos->>'herramientas_digitales')::boolean,
    (p_datos->>'fotos_familia')::boolean, p_datos->>'fotos_redes', (p_datos->>'whatsapp')::boolean,
    p_datos->>'opinion_estudiante', coalesce(v_navegador, ''))
  returning aceptado_en into v_cuando;

  update pi_autorizacion_enlaces set usado_en = v_cuando where id = l.id;
  return json_build_object('aceptado_en', v_cuando);
end $$;

revoke all on function public.pi_autorizacion_enlace_crear(uuid) from public, anon;
revoke all on function public.pi_autorizaciones_estado() from public, anon;
revoke all on function public.pi_autorizacion_ver(text) from public;
revoke all on function public.pi_autorizacion_firmar(text, text, jsonb) from public;
grant execute on function public.pi_autorizacion_enlace_crear(uuid) to authenticated;
grant execute on function public.pi_autorizaciones_estado() to authenticated;
grant execute on function public.pi_autorizacion_ver(text) to anon, authenticated;
grant execute on function public.pi_autorizacion_firmar(text, text, jsonb) to anon, authenticated;
