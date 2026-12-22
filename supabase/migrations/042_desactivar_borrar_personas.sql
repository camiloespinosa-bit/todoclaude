-- 042: Desactivar, volver a activar y borrar personas desde /admin/ (pestaña Fichas y cuentas).
--
-- 22 dic 2026, aprobado por administración:
-- - Desactivar es lo normal y se puede deshacer: la persona deja de entrar, sale de las listas y su
--   historia se guarda. Las funciones de acceso ya miran `estudiantes.activo` y `cuentas.activa`.
--   Al desactivar una ficha se pueden cancelar sus clases reservadas desde ahora y desactivar las
--   cuentas de familia que no tengan otra ficha activa.
-- - Borrar definitivamente solo se puede con alguien ya inactivo y escribiendo su código (o su
--   correo, si es una cuenta). Lo hace la función del servidor `clases`, que además borra los
--   archivos del bucket y el acceso con Google (eso no se puede desde SQL).
-- - Nunca se puede desactivar ni borrar la cuenta propia, ni la última cuenta de administración activa.
-- - Las carpetas de Google Drive no se tocan: se borran a mano.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 023, 024, 027, 032, 033, 035 y 037. Después, redeploy de la función `clases`.

alter table public.estudiantes add column if not exists desactivado_en timestamptz;
alter table public.cuentas add column if not exists desactivada_en timestamptz;

-- ---------- Lista de personas (estudiantes y cuentas, activas e inactivas) ----------

create or replace function public.adm_personas()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return json_build_object(
    'yo', auth.uid(),
    'estudiantes', coalesce((
      select json_agg(json_build_object(
        'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'fase', e.fase, 'programa', e.programa,
        'nivel', e.nivel, 'es_prueba', e.es_prueba, 'activo', e.activo, 'desactivado_en', e.desactivado_en,
        'familias', coalesce((
          select json_agg(json_build_object(
            'user_id', c.user_id, 'nombre', c.nombre_visible, 'relacion', ce.relacion, 'activa', c.activa,
            -- ¿Esta cuenta tiene otra ficha activa además de esta?
            'otras_activas', exists (select 1 from cuenta_estudiantes o join estudiantes oe on oe.id = o.estudiante_id
                                      where o.user_id = c.user_id and o.estudiante_id <> e.id and oe.activo)))
            from cuenta_estudiantes ce join cuentas c on c.user_id = ce.user_id
           where ce.estudiante_id = e.id and c.rol = 'familia'), '[]'::json),
        'reservas_futuras', (
          select count(distinct coalesce(r.bloque_id, r.id)) from reservas r join sesiones s on s.id = r.sesion_id
           where r.estudiante_id = e.id and r.estado = 'activa'
             and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota())
      ) order by e.activo desc, e.nombre_pila)
      from estudiantes e), '[]'::json),
    'cuentas', coalesce((
      select json_agg(json_build_object(
        'user_id', c.user_id, 'correo', u.email, 'rol', c.rol, 'nombre', c.nombre_visible,
        'activa', c.activa, 'desactivada_en', c.desactivada_en,
        'fichas', coalesce((select json_agg(e.codigo order by e.codigo) from cuenta_estudiantes ce
                              join estudiantes e on e.id = ce.estudiante_id where ce.user_id = c.user_id), '[]'::json),
        'clases_futuras', (
          select count(*) from sesiones s
           where s.docente_id = c.user_id and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
             and exists (select 1 from reservas r where r.sesion_id = s.id and r.estado = 'activa'))
      ) order by c.activa desc, c.rol, c.nombre_visible)
      from cuentas c join auth.users u on u.id = c.user_id), '[]'::json)
  );
end $$;

-- ---------- Ficha: desactivar o volver a activar ----------

-- Devuelve las sesiones que cambiaron, para que /admin/ actualice Google Calendar con la función `reservar`.
create or replace function public.adm_estudiante_activo(
  p_estudiante uuid, p_activo boolean, p_cancelar_reservas boolean default false, p_desactivar_familias boolean default false
)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v_sesiones uuid[] := '{}';
  v_canceladas int := 0;
  v_cuentas int := 0;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from estudiantes where id = p_estudiante) then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;

  if p_activo then
    update estudiantes set activo = true, desactivado_en = null where id = p_estudiante;
    return json_build_object('activo', true, 'sesiones', '[]'::json, 'canceladas', 0, 'cuentas', 0);
  end if;

  update estudiantes set activo = false, desactivado_en = coalesce(desactivado_en, now()) where id = p_estudiante;

  if coalesce(p_cancelar_reservas, false) then
    with canceladas as (
      update reservas r set estado = 'cancelada'
        from sesiones s
       where s.id = r.sesion_id and r.estudiante_id = p_estudiante and r.estado = 'activa'
         and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
      returning r.sesion_id, coalesce(r.bloque_id, r.id) as clase
    )
    select coalesce(array_agg(distinct sesion_id), '{}'), count(distinct clase) into v_sesiones, v_canceladas from canceladas;
  end if;

  -- Cuentas de familia vinculadas que ya no tienen otra ficha activa (nunca la propia).
  if coalesce(p_desactivar_familias, false) then
    with apagadas as (
      update cuentas c set activa = false, desactivada_en = now()
       where c.rol = 'familia' and c.activa and c.user_id <> auth.uid()
         and exists (select 1 from cuenta_estudiantes ce where ce.user_id = c.user_id and ce.estudiante_id = p_estudiante)
         and not exists (select 1 from cuenta_estudiantes o join estudiantes oe on oe.id = o.estudiante_id
                          where o.user_id = c.user_id and oe.activo)
      returning 1
    )
    select count(*) into v_cuentas from apagadas;
  end if;

  return json_build_object('activo', false, 'sesiones', to_json(v_sesiones), 'canceladas', v_canceladas, 'cuentas', v_cuentas);
end $$;

-- ---------- Cuenta: desactivar o volver a activar ----------

create or replace function public.adm_cuenta_activa(p_user uuid, p_activa boolean)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v_c cuentas; v_clases int;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into v_c from cuentas where user_id = p_user;
  if v_c.user_id is null then raise exception 'CUENTA_NO_EXISTE'; end if;

  if p_activa then
    update cuentas set activa = true, desactivada_en = null where user_id = p_user;
    if v_c.rol in ('admin', 'docente') then insert into docentes (user_id) values (p_user) on conflict do nothing; end if;
    return json_build_object('activa', true);
  end if;

  if p_user = auth.uid() then raise exception 'NO_PUEDES_QUITARTE_ADMIN'; end if;
  if v_c.rol = 'admin' and not exists (select 1 from cuentas where rol = 'admin' and activa and user_id <> p_user) then
    raise exception 'ULTIMO_ADMIN';
  end if;
  -- Profe con clases futuras: primero se le pone otro profe a esas clases (pestaña Clases).
  select count(*) into v_clases from sesiones s
   where s.docente_id = p_user and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
     and exists (select 1 from reservas r where r.sesion_id = s.id and r.estado = 'activa');
  if v_clases > 0 then raise exception 'PROFE_CON_CLASES'; end if;

  update cuentas set activa = false, desactivada_en = coalesce(desactivada_en, now()) where user_id = p_user;
  -- Los paneles de antes dejan pasar a quien esté en `docentes`.
  delete from docentes where user_id = p_user;
  -- Sus niños quedan sin profe asignado en Carpetas y profes.
  delete from pd_docente_estudiantes where user_id = p_user;
  return json_build_object('activa', false);
end $$;

-- ---------- Borrar definitivamente (solo la llama la función `clases`, con la sesión de administración) ----------

-- Borra la ficha y todo lo que cuelga de ella. Devuelve las rutas de archivos del bucket `clases`
-- (para que la función los borre) y las sesiones con reservas canceladas (para el calendario).
create or replace function public.adm_estudiante_borrar(p_estudiante uuid, p_codigo text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v_e estudiantes;
  v_rutas text[];
  v_sesiones uuid[];
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into v_e from estudiantes where id = p_estudiante;
  if v_e.id is null then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
  if v_e.activo then raise exception 'PRIMERO_DESACTIVAR'; end if;
  if upper(btrim(coalesce(p_codigo, ''))) <> v_e.codigo then raise exception 'CODIGO_NO_COINCIDE'; end if;

  select coalesce(array_agg(x.ruta), '{}') into v_rutas from (
    select ruta from pd_fotos where estudiante_id = p_estudiante
    union select ruta from pd_clases where estudiante_id = p_estudiante
    union select ruta from pd_notas where estudiante_id = p_estudiante and ruta is not null
    union select ruta from casa_actividades where estudiante_id = p_estudiante
  ) x where x.ruta is not null;

  -- Reservas futuras: se cancelan para liberar los cupos.
  with canceladas as (
    update reservas r set estado = 'cancelada'
      from sesiones s
     where s.id = r.sesion_id and r.estudiante_id = p_estudiante and r.estado = 'activa'
       and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
    returning r.sesion_id
  )
  select coalesce(array_agg(distinct sesion_id), '{}') into v_sesiones from canceladas;

  -- Las clases pasadas siguen contando en la agenda, pero sin datos de contacto ni nombre.
  update reservas set nombre = 'Ficha borrada', telefono = '0000000000', correo = 'ficha-borrada@gimnasiodelcerebro.co'
   where estudiante_id = p_estudiante;

  -- Registro de clase y autorizaciones del programa individualizado, si estaba unido.
  if v_e.pi_estudiante_id is not null then
    delete from pi_estudiantes where id = v_e.pi_estudiante_id;
  end if;

  -- El resto (fotos, clases, notas, Para casa, objetivos, línea base, historia, observaciones,
  -- autorizaciones, vínculos con cuentas, carpetas guardadas) se borra en cascada.
  delete from estudiantes where id = p_estudiante;

  return json_build_object('rutas', to_json(v_rutas), 'sesiones', to_json(v_sesiones));
end $$;

-- Revisa que la cuenta se pueda borrar y borra su fila (vínculos y datos de familia en cascada).
-- El acceso con Google (auth.users) lo borra después la función `clases`.
create or replace function public.adm_cuenta_borrar(p_user uuid, p_correo text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v_c cuentas; v_correo text;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into v_c from cuentas where user_id = p_user;
  if v_c.user_id is null then raise exception 'CUENTA_NO_EXISTE'; end if;
  if p_user = auth.uid() then raise exception 'NO_PUEDES_QUITARTE_ADMIN'; end if;
  if v_c.activa then raise exception 'PRIMERO_DESACTIVAR'; end if;
  select email into v_correo from auth.users where id = p_user;
  if lower(btrim(coalesce(p_correo, ''))) <> lower(coalesce(v_correo, '')) then raise exception 'CORREO_NO_COINCIDE'; end if;
  delete from docentes where user_id = p_user;
  delete from cuentas where user_id = p_user;
  return json_build_object('user_id', p_user);
end $$;

-- ---------- Permisos ----------

revoke all on function public.adm_personas() from public, anon;
revoke all on function public.adm_estudiante_activo(uuid, boolean, boolean, boolean) from public, anon;
revoke all on function public.adm_cuenta_activa(uuid, boolean) from public, anon;
revoke all on function public.adm_estudiante_borrar(uuid, text) from public, anon;
revoke all on function public.adm_cuenta_borrar(uuid, text) from public, anon;
grant execute on function public.adm_personas() to authenticated;
grant execute on function public.adm_estudiante_activo(uuid, boolean, boolean, boolean) to authenticated;
grant execute on function public.adm_cuenta_activa(uuid, boolean) to authenticated;
-- Las de borrar las llama la función `clases` con la sesión de administración (es_admin lo revisa).
grant execute on function public.adm_estudiante_borrar(uuid, text) to authenticated;
grant execute on function public.adm_cuenta_borrar(uuid, text) to authenticated;
