-- El Gimnasio del Cerebro: registro de familias desde un enlace (Mi Gimnasio).
--
-- Qué trae este archivo:
-- 1. El papá o la mamá entra con Google en mi-gimnasio/registro.html, deja sus datos, registra a su
--    hijo firmando la autorización y llena la historia del desarrollo. La ficha del niño se crea sola
--    y le aparece a administración en "Registros nuevos" del panel administrativo.
-- 2. `familia_datos`: nombre, parentesco y celular de quien registra (para escribirle).
-- 3. `est_historia`: la historia del desarrollo (embarazo, primeros años, colegio, salud, familia,
--    idiomas, fortalezas). Son datos de salud de menores: solo se guardan si la familia dijo Sí a
--    "datos sensibles" en la autorización.
--
-- Autorización (decisión de Camilo, 16 dic 2026): dentro del registro se firma el MISMO texto que
-- hoy firman las familias por enlace (autorizacion/index.html, versión pi-2026-12-v1). La firma queda
-- en pi_autorizaciones, igual que hoy. Por eso cada niño registrado también tiene su fila en
-- pi_estudiantes. Esa versión se agrega a app_versiones_autorizacion para que abra la app.
-- Sin el Sí en participación NO se guarda nada del niño.
--
-- Seguridad: tablas cerradas; todo por funciones. Una familia solo ve y cambia a sus propios hijos.
-- Este archivo está en un repositorio público: aquí va la estructura, nunca datos.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 018, 019, 022, 023 y 027.

alter table public.estudiantes add column if not exists registro_en timestamptz;   -- vino del enlace de familias
alter table public.estudiantes add column if not exists revisado_en timestamptz;   -- administración ya lo vio

create table if not exists public.familia_datos (
  user_id uuid primary key references public.cuentas (user_id) on delete cascade,
  nombre text not null check (length(nombre) between 3 and 120),
  parentesco text not null check (length(parentesco) between 2 and 40),
  celular text not null check (celular ~ '^\+?[0-9 ]{7,20}$'),
  acepta_whatsapp boolean not null default false,
  actualizado_en timestamptz not null default now()
);

create table if not exists public.est_historia (
  estudiante_id uuid primary key references public.estudiantes (id) on delete cascade,
  respuestas jsonb not null default '{}'::jsonb check (jsonb_typeof(respuestas) = 'object'),
  secciones text[] not null default '{}',                                    -- secciones terminadas
  actualizado_por uuid references auth.users (id) on delete set null,
  actualizado_en timestamptz not null default now()
);

alter table public.familia_datos enable row level security;
alter table public.est_historia enable row level security;
revoke all on public.familia_datos from public, anon, authenticated;
revoke all on public.est_historia from public, anon, authenticated;

-- La autorización que hoy firman las familias también abre la app (decisión de Camilo).
insert into public.app_versiones_autorizacion (version) values ('pi-2026-12-v1') on conflict do nothing;

-- La puerta de la app (023) ahora acepta también la firma de pi_autorizaciones (la de hoy).
create or replace function public.est_app_autorizado(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.es_prueba or not est_menor(e.id)
      or exists (
        select 1 from (
          select a.version, a.acepta from app_autorizaciones a
           where a.estudiante_id = e.id order by a.aceptado_en desc limit 1
        ) ultima
        where ultima.acepta and ultima.version in (select version from app_versiones_autorizacion))
      or exists (
        select 1 from (
          select p.version, p.participacion from pi_autorizaciones p
           where p.estudiante_id = e.pi_estudiante_id order by p.aceptado_en desc limit 1
        ) ultima
        where ultima.participacion and ultima.version in (select version from app_versiones_autorizacion))
    from estudiantes e where e.id = p_estudiante and e.activo), false);
$$;
revoke all on function public.est_app_autorizado(uuid) from public, anon, authenticated;

-- ¿La familia autorizó datos sensibles (salud y desarrollo)? Última firma de pi_autorizaciones.
create or replace function public.est_datos_sensibles_ok(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.participacion and p.datos_sensibles from estudiantes e
      join pi_autorizaciones p on p.estudiante_id = e.pi_estudiante_id
     where e.id = p_estudiante order by p.aceptado_en desc limit 1), false);
$$;
revoke all on function public.est_datos_sensibles_ok(uuid) from public, anon, authenticated;

-- ¿Quien llama es acudiente de este estudiante?
create or replace function public.es_acudiente(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cuenta_estudiantes ce join cuentas c on c.user_id = ce.user_id and c.activa
                  where ce.user_id = auth.uid() and ce.estudiante_id = p_estudiante and ce.relacion = 'acudiente');
$$;
revoke all on function public.es_acudiente(uuid) from public, anon, authenticated;

-- Código corto al azar (3 letras sin I ni O), que no exista ni en estudiantes ni en pi_estudiantes.
create or replace function public.codigo_nuevo()
returns text language plpgsql volatile security definer set search_path = public as $$
declare v text; letras text := 'ABCDEFGHJKLMNPQRSTUVWXYZ'; i int;
begin
  for intento in 1..200 loop
    v := '';
    for i in 1..3 loop v := v || substr(letras, 1 + floor(random() * length(letras))::int, 1); end loop;
    if not exists (select 1 from estudiantes where codigo = v) and not exists (select 1 from pi_estudiantes where codigo = v) then
      return v;
    end if;
  end loop;
  raise exception 'SIN_CODIGOS';
end $$;
revoke all on function public.codigo_nuevo() from public, anon, authenticated;

-- Fase por edad en meses.
create or replace function public.fase_por_edad(p_nacimiento date)
returns text language sql stable set search_path = public as $$
  select case
    when age(current_date, p_nacimiento) < interval '3 years' then 'sensorial'
    when age(current_date, p_nacimiento) < interval '6 years' then 'ludica'
    when age(current_date, p_nacimiento) < interval '11 years' then 'logica'
    when age(current_date, p_nacimiento) < interval '16 years' then 'critica'
    else 'experta'
  end;
$$;

-- ---------- Familia ----------

-- Paso "Tus datos": crea la cuenta de familia (si no tiene una) y guarda sus datos de contacto.
-- Nunca cambia el rol de una cuenta de administración o docente.
create or replace function public.fam_mis_datos_guardar(p_nombre text, p_parentesco text, p_celular text, p_whatsapp boolean)
returns json language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  insert into cuentas (user_id, rol, nombre_visible) values (auth.uid(), 'familia', left(btrim(p_nombre), 60))
  on conflict (user_id) do nothing;
  if not exists (select 1 from cuentas where user_id = auth.uid() and activa) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  insert into familia_datos (user_id, nombre, parentesco, celular, acepta_whatsapp)
  values (auth.uid(), btrim(p_nombre), btrim(p_parentesco), btrim(p_celular), coalesce(p_whatsapp, false))
  on conflict (user_id) do update set nombre = excluded.nombre, parentesco = excluded.parentesco,
    celular = excluded.celular, acepta_whatsapp = excluded.acepta_whatsapp, actualizado_en = now();
  return json_build_object('ok', true);
exception when check_violation then raise exception 'DATOS_INVALIDOS';
end $$;

-- Mis datos y mis hijos, con su autorización y cuánto lleva de historia.
create or replace function public.fam_estado()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'rol', cuenta_rol(),
    'datos', (select json_build_object('nombre', f.nombre, 'parentesco', f.parentesco, 'celular', f.celular,
                                       'whatsapp', f.acepta_whatsapp)
                from familia_datos f where f.user_id = auth.uid()),
    'hijos', coalesce((
      select json_agg(json_build_object(
        'id', e.id, 'nombre', e.nombre_pila, 'fase', e.fase, 'nacimiento_mes', e.nacimiento_mes,
        'autorizado', est_app_autorizado(e.id), 'datos_sensibles', est_datos_sensibles_ok(e.id),
        'secciones', coalesce((select h.secciones from est_historia h where h.estudiante_id = e.id), '{}')
      ) order by e.creado_en)
      from cuenta_estudiantes ce join estudiantes e on e.id = ce.estudiante_id
      where ce.user_id = auth.uid() and ce.relacion = 'acudiente' and e.activo), '[]'::json));
$$;

-- Registra un hijo y firma su autorización en un solo paso. Si la familia no autoriza la
-- participación, no se guarda nada del niño. p_firma trae los mismos campos que autorizacion/
-- (incluido estudiante_nombre, el nombre completo, que queda solo en la firma).
create or replace function public.fam_registrar_hijo(p_nombre text, p_nacimiento_mes date, p_version text, p_firma jsonb)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v_mes date := date_trunc('month', p_nacimiento_mes)::date;
  v_codigo text; v_pi uuid; v_est uuid; v_fase text; b text; v_navegador text;
begin
  if not exists (select 1 from familia_datos f join cuentas c on c.user_id = f.user_id and c.activa
                  where f.user_id = auth.uid()) then
    raise exception 'FALTAN_TUS_DATOS';
  end if;
  if (select count(*) from cuenta_estudiantes where user_id = auth.uid() and relacion = 'acudiente') >= 8 then
    raise exception 'DEMASIADOS_HIJOS';
  end if;
  if p_version is distinct from 'pi-2026-12-v1' then raise exception 'VERSION_INVALIDA'; end if;
  if length(btrim(coalesce(p_nombre, ''))) not between 1 and 40 or p_nombre ~ '\s\S+\s\S+' then
    raise exception 'DATOS_INVALIDOS';
  end if;
  if v_mes is null or v_mes > current_date or v_mes < current_date - interval '19 years' then raise exception 'FECHA_INVALIDA'; end if;

  -- Misma revisión que pi_autorizacion_firmar (019).
  if p_firma is null or jsonb_typeof(p_firma) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;
  foreach b in array array['participacion', 'datos_sensibles', 'herramientas_digitales', 'fotos_familia', 'whatsapp', 'declaracion'] loop
    if jsonb_typeof(p_firma->b) is distinct from 'boolean' then raise exception 'DATOS_INVALIDOS'; end if;
  end loop;
  if (p_firma->>'declaracion')::boolean is not true then raise exception 'DATOS_INVALIDOS'; end if;
  if coalesce(p_firma->>'fotos_redes', '') not in ('con_cara', 'sin_cara', 'no')
     or coalesce(p_firma->>'opinion_estudiante', '') not in ('si', 'no_aplica')
     or length(trim(coalesce(p_firma->>'firma_nombre', ''))) not between 3 and 120
     or length(trim(coalesce(p_firma->>'firma_documento', ''))) not between 4 and 30
     or length(trim(coalesce(p_firma->>'firma_parentesco', ''))) not between 2 and 40
     or length(trim(coalesce(p_firma->>'firma_telefono', ''))) > 30
     or length(trim(coalesce(p_firma->>'segundo_cuidador', ''))) > 120
     or length(trim(coalesce(p_firma->>'estudiante_nombre', ''))) not between 2 and 120
  then
    raise exception 'DATOS_INVALIDOS';
  end if;

  if not (p_firma->>'participacion')::boolean then
    return json_build_object('registrado', false);                         -- sin autorización no se guarda nada
  end if;

  v_codigo := codigo_nuevo();
  v_fase := fase_por_edad(v_mes);
  insert into pi_estudiantes (codigo, nombre_pila, programa) values (v_codigo, btrim(p_nombre), 'Registro de familia')
  returning id into v_pi;
  insert into estudiantes (codigo, nombre_pila, nacimiento_mes, fase, programa, pi_estudiante_id, creado_por, registro_en)
  values (v_codigo, btrim(p_nombre), v_mes, v_fase, 'individualizado', v_pi, auth.uid(), now())
  returning id into v_est;
  insert into cuenta_estudiantes (user_id, estudiante_id, relacion) values (auth.uid(), v_est, 'acudiente');

  begin
    v_navegador := left(coalesce(current_setting('request.headers', true)::json->>'user-agent', ''), 300);
  exception when others then v_navegador := ''; end;

  insert into pi_autorizaciones (
    estudiante_id, enlace_id, version, estudiante_nombre, firma_nombre, firma_documento, firma_parentesco,
    firma_telefono, segundo_cuidador, participacion, datos_sensibles, herramientas_digitales, fotos_familia,
    fotos_redes, whatsapp, opinion_estudiante, navegador)
  values (
    v_pi, null, p_version, trim(p_firma->>'estudiante_nombre'), trim(p_firma->>'firma_nombre'), trim(p_firma->>'firma_documento'),
    trim(p_firma->>'firma_parentesco'), trim(coalesce(p_firma->>'firma_telefono', '')),
    trim(coalesce(p_firma->>'segundo_cuidador', '')), true, (p_firma->>'datos_sensibles')::boolean,
    (p_firma->>'herramientas_digitales')::boolean, (p_firma->>'fotos_familia')::boolean, p_firma->>'fotos_redes',
    (p_firma->>'whatsapp')::boolean, p_firma->>'opinion_estudiante', v_navegador);

  return json_build_object('registrado', true, 'id', v_est, 'fase', v_fase,
                           'datos_sensibles', (p_firma->>'datos_sensibles')::boolean);
end $$;

-- Guarda una sección de la historia del desarrollo. Solo el acudiente, y solo si autorizó datos sensibles.
create or replace function public.fam_historia_guardar(p_estudiante uuid, p_seccion text, p_respuestas jsonb, p_terminada boolean)
returns json language plpgsql security definer set search_path = public as $$
declare v_secciones text[];
begin
  if not es_acudiente(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not est_datos_sensibles_ok(p_estudiante) then raise exception 'SIN_DATOS_SENSIBLES'; end if;
  if p_seccion !~ '^[a-z_]{2,30}$' or jsonb_typeof(p_respuestas) <> 'object' or length(p_respuestas::text) > 8000 then
    raise exception 'DATOS_INVALIDOS';
  end if;
  insert into est_historia (estudiante_id, respuestas, secciones, actualizado_por)
  values (p_estudiante, jsonb_build_object(p_seccion, p_respuestas),
          case when p_terminada then array[p_seccion] else '{}' end, auth.uid())
  on conflict (estudiante_id) do update set
    respuestas = est_historia.respuestas || jsonb_build_object(p_seccion, p_respuestas),
    secciones = case when p_terminada and not (p_seccion = any (est_historia.secciones))
                     then est_historia.secciones || p_seccion else est_historia.secciones end,
    actualizado_por = auth.uid(), actualizado_en = now()
  returning secciones into v_secciones;
  return json_build_object('secciones', v_secciones);
end $$;

-- Ver la historia: el acudiente, administración y el docente asignado a ese niño (pd_puede, de 027).
-- Son datos de salud de menores: un profe solo ve los de sus niños.
create or replace function public.historia_ver(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not (es_acudiente(p_estudiante) or pd_puede(p_estudiante)) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return (select json_build_object('respuestas', h.respuestas, 'secciones', h.secciones, 'actualizado_en', h.actualizado_en)
            from est_historia h where h.estudiante_id = p_estudiante);
end $$;

-- ---------- Administración ----------

-- Registros que llegaron del enlace y administración no ha revisado.
create or replace function public.adm_registros_nuevos()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'fase', e.fase, 'nacimiento_mes', e.nacimiento_mes,
      'registro_en', e.registro_en, 'autorizado', est_app_autorizado(e.id),
      'datos_sensibles', est_datos_sensibles_ok(e.id),
      'secciones', coalesce((select h.secciones from est_historia h where h.estudiante_id = e.id), '{}'),
      'acudiente', (select json_build_object('nombre', f.nombre, 'parentesco', f.parentesco, 'celular', f.celular,
                                             'whatsapp', f.acepta_whatsapp)
                      from cuenta_estudiantes ce join familia_datos f on f.user_id = ce.user_id
                     where ce.estudiante_id = e.id and ce.relacion = 'acudiente' limit 1)
    ) order by e.registro_en)
    from estudiantes e where e.registro_en is not null and e.revisado_en is null and e.activo
  ), '[]'::json);
end $$;

-- Marca un registro como revisado (se llama al elegirle profe).
create or replace function public.adm_registro_revisado(p_estudiante uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update estudiantes set revisado_en = now() where id = p_estudiante;
end $$;

revoke all on function public.fase_por_edad(date) from public, anon;
revoke all on function public.fam_mis_datos_guardar(text, text, text, boolean) from public, anon;
revoke all on function public.fam_estado() from public, anon;
revoke all on function public.fam_registrar_hijo(text, date, text, jsonb) from public, anon;
revoke all on function public.fam_historia_guardar(uuid, text, jsonb, boolean) from public, anon;
revoke all on function public.historia_ver(uuid) from public, anon;
revoke all on function public.adm_registros_nuevos() from public, anon;
revoke all on function public.adm_registro_revisado(uuid) from public, anon;
grant execute on function public.fase_por_edad(date) to authenticated;
grant execute on function public.fam_mis_datos_guardar(text, text, text, boolean) to authenticated;
grant execute on function public.fam_estado() to authenticated;
grant execute on function public.fam_registrar_hijo(text, date, text, jsonb) to authenticated;
grant execute on function public.fam_historia_guardar(uuid, text, jsonb, boolean) to authenticated;
grant execute on function public.historia_ver(uuid) to authenticated;
grant execute on function public.adm_registros_nuevos() to authenticated;
grant execute on function public.adm_registro_revisado(uuid) to authenticated;
