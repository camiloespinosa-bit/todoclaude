-- El Gimnasio del Cerebro: cuentas con Google, roles y familias (Mi Gimnasio, la app del estudiante).
--
-- Qué trae este archivo:
-- 1. `cuentas`: quién puede entrar y con qué rol. Administración (mueve y cancela clases, asigna
--    docentes, vincula familias), docente (cierra sus clases) o familia (ve la app del estudiante).
--    Todos entran con Google (Supabase Auth). Entrar con Google NO da acceso por sí solo: la cuenta
--    tiene que existir aquí, y solo la crea administración (solo se registran quienes pagan).
-- 2. `cuenta_estudiantes`: qué fichas (tabla `estudiantes`, migración 022) ve cada cuenta. Un adulto
--    se ve a sí mismo ('propio'); un papá o mamá ve a sus hijos ('acudiente'); un niño con su propia
--    cuenta de Google se vincula como 'propio'.
-- 3. La puerta de autorización: un menor de edad no se ve en la app (ni por el papá ni por el niño)
--    hasta que su acudiente acepte la autorización en la app. La lista de versiones del texto empieza
--    VACÍA a propósito: mientras el abogado no apruebe un texto, la puerta de los menores está cerrada.
--
-- Seguridad (léelo antes de cambiar algo):
-- - Tablas cerradas para todos (anon y authenticated). Solo se usan con las funciones de abajo.
-- - Las funciones de administración revisan que quien llama tenga rol 'admin' en `cuentas`.
-- - La autorización guarda nombre, documento y parentesco de quien acepta: es la prueba que exige
--   la Ley 1581 de 2012. No va a ningún otro lado.
-- - Este archivo está en un repositorio público: aquí va la estructura, nunca datos.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 002 (docentes), 018 (pi_docente_ok) y 022 (estudiantes).
--
-- Primera administradora o administrador (una sola vez, a mano, en el SQL Editor, después de entrar
-- una vez con Google para que exista el usuario). Cambia el correo y el nombre:
--   insert into public.cuentas (user_id, rol, nombre_visible)
--   select id, 'admin', 'Tu nombre' from auth.users where lower(email) = lower('tu-correo@gmail.com')
--   on conflict (user_id) do update set rol = 'admin';

-- ---------- Tablas ----------

create table if not exists public.cuentas (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rol text not null check (rol in ('admin', 'docente', 'familia')),
  -- Cómo se muestra: el nombre del docente que ven las familias, o "Mamá de ..." en el panel.
  nombre_visible text not null default '' check (length(nombre_visible) <= 60),
  activa boolean not null default true,
  creado_en timestamptz not null default now()
);

create table if not exists public.cuenta_estudiantes (
  user_id uuid not null references public.cuentas (user_id) on delete cascade,
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  relacion text not null check (relacion in ('propio', 'acudiente')),
  creado_en timestamptz not null default now(),
  primary key (user_id, estudiante_id)
);

create index if not exists cuenta_estudiantes_estudiante on public.cuenta_estudiantes (estudiante_id);

-- Versiones del texto de autorización de la app. Empieza VACÍA: se agrega con un insert cuando el
-- abogado apruebe el texto (el texto vive en la página de la app, con su número de versión).
create table if not exists public.app_versiones_autorizacion (
  version text primary key check (length(version) between 1 and 20),
  agregada_en timestamptz not null default now()
);

create table if not exists public.app_autorizaciones (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,               -- cuenta que aceptó
  version text not null references public.app_versiones_autorizacion (version),
  acepta boolean not null,
  firma_nombre text not null check (length(firma_nombre) between 3 and 120),
  firma_documento text not null check (length(firma_documento) between 4 and 30),
  firma_parentesco text not null check (length(firma_parentesco) between 2 and 40),
  aceptado_en timestamptz not null default now()
);

create index if not exists app_autorizaciones_estudiante on public.app_autorizaciones (estudiante_id, aceptado_en desc);

alter table public.cuentas enable row level security;
alter table public.cuenta_estudiantes enable row level security;
alter table public.app_versiones_autorizacion enable row level security;
alter table public.app_autorizaciones enable row level security;
revoke all on public.cuentas from public, anon, authenticated;
revoke all on public.cuenta_estudiantes from public, anon, authenticated;
revoke all on public.app_versiones_autorizacion from public, anon, authenticated;
revoke all on public.app_autorizaciones from public, anon, authenticated;

-- ---------- Ayudas internas ----------

-- Rol de quien llama: el de `cuentas`; si no tiene cuenta pero está en `docentes` (paneles de antes),
-- cuenta como docente. Sin sesión o sin cuenta: null.
create or replace function public.cuenta_rol()
returns text language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then null
    else coalesce(
      (select c.rol from cuentas c where c.user_id = auth.uid() and c.activa),
      case when es_docente(auth.uid()) then 'docente' end)
  end;
$$;

create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(cuenta_rol() = 'admin', false);
$$;

-- ¿Es menor de edad? Sin fecha de nacimiento, solo el programa de adultos cuenta como adulto.
create or replace function public.est_menor(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when e.nacimiento_mes is not null then e.nacimiento_mes > (current_date - interval '18 years')
      else e.programa <> 'adultos'
    end
    from estudiantes e where e.id = p_estudiante), true);
$$;

-- ¿Puede verse en la app? Adultos y fichas de prueba sí. Menores: solo si la última respuesta de su
-- acudiente, en una versión vigente, es Sí.
create or replace function public.est_app_autorizado(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.es_prueba or not est_menor(e.id) or exists (
      select 1 from (
        select a.version, a.acepta from app_autorizaciones a
         where a.estudiante_id = e.id order by a.aceptado_en desc limit 1
      ) ultima
      where ultima.acepta and ultima.version in (select version from app_versiones_autorizacion))
    from estudiantes e where e.id = p_estudiante and e.activo), false);
$$;

-- ¿Quien llama puede ver la app de este estudiante? Administración y docentes siempre (lo necesitan
-- para preparar la clase); familias solo si están vinculadas y la puerta está abierta.
create or replace function public.mg_puede_ver(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(cuenta_rol() in ('admin', 'docente'), false)
      or (exists (select 1 from cuenta_estudiantes ce
                   join cuentas c on c.user_id = ce.user_id and c.activa
                  where ce.user_id = auth.uid() and ce.estudiante_id = p_estudiante)
          and est_app_autorizado(p_estudiante));
$$;

revoke all on function public.cuenta_rol() from public, anon;
revoke all on function public.es_admin() from public, anon, authenticated;
revoke all on function public.est_menor(uuid) from public, anon, authenticated;
revoke all on function public.est_app_autorizado(uuid) from public, anon, authenticated;
revoke all on function public.mg_puede_ver(uuid) from public, anon, authenticated;
grant execute on function public.cuenta_rol() to authenticated;

-- ---------- Para cualquier cuenta que haya entrado con Google ----------

-- Mi cuenta: rol y fichas que puedo ver. Si no hay cuenta, rol null (la app muestra "tu cuenta aún no
-- está activa, escríbenos").
create or replace function public.mi_cuenta()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'rol', cuenta_rol(),
    'nombre', (select c.nombre_visible from cuentas c where c.user_id = auth.uid()),
    'estudiantes', coalesce((
      select json_agg(json_build_object(
        'id', e.id, 'nombre', e.nombre_pila, 'programa', e.programa, 'nivel', e.nivel, 'fase', e.fase,
        'relacion', ce.relacion, 'menor', est_menor(e.id), 'autorizado', est_app_autorizado(e.id)
      ) order by e.nombre_pila)
      from cuenta_estudiantes ce join estudiantes e on e.id = ce.estudiante_id
      where ce.user_id = auth.uid() and e.activo
        and exists (select 1 from cuentas c where c.user_id = auth.uid() and c.activa)
    ), '[]'::json));
$$;

-- El acudiente acepta (o no) la autorización de un menor vinculado a su cuenta.
create or replace function public.familia_autorizar(
  p_estudiante uuid, p_version text, p_acepta boolean,
  p_firma_nombre text, p_firma_documento text, p_firma_parentesco text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from cuenta_estudiantes ce join cuentas c on c.user_id = ce.user_id and c.activa
                  where ce.user_id = auth.uid() and ce.estudiante_id = p_estudiante
                    and ce.relacion = 'acudiente') then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if not exists (select 1 from app_versiones_autorizacion where version = p_version) then
    raise exception 'VERSION_NO_VIGENTE';
  end if;
  insert into app_autorizaciones (estudiante_id, user_id, version, acepta, firma_nombre, firma_documento, firma_parentesco)
  values (p_estudiante, auth.uid(), p_version, p_acepta, btrim(p_firma_nombre), btrim(p_firma_documento), btrim(p_firma_parentesco));
  return json_build_object('autorizado', est_app_autorizado(p_estudiante));
end $$;

revoke all on function public.mi_cuenta() from public, anon;
revoke all on function public.familia_autorizar(uuid, text, boolean, text, text, text) from public, anon;
grant execute on function public.mi_cuenta() to authenticated;
grant execute on function public.familia_autorizar(uuid, text, boolean, text, text, text) to authenticated;

-- ---------- Administración ----------

-- Crea o cambia la cuenta de alguien que ya entró una vez con Google (se busca por su correo).
-- Si el rol es docente o admin, también queda en `docentes` para que los paneles de antes funcionen.
create or replace function public.adm_cuenta_guardar(p_correo text, p_rol text, p_nombre text, p_activa boolean default true)
returns json language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(p_correo));
  if v_user is null then raise exception 'CUENTA_SIN_ENTRAR'; end if;           -- que entre una vez con Google
  if v_user = auth.uid() and (p_rol <> 'admin' or not p_activa) then
    raise exception 'NO_PUEDES_QUITARTE_ADMIN';
  end if;
  insert into cuentas (user_id, rol, nombre_visible, activa)
  values (v_user, p_rol, coalesce(btrim(p_nombre), ''), p_activa)
  on conflict (user_id) do update set rol = excluded.rol, nombre_visible = excluded.nombre_visible,
                                      activa = excluded.activa;
  if p_rol in ('admin', 'docente') and p_activa then
    insert into docentes (user_id) values (v_user) on conflict do nothing;
  else
    delete from docentes where user_id = v_user;
  end if;
  return json_build_object('user_id', v_user);
end $$;

-- Vincula una ficha a una cuenta (o la desvincula con p_relacion null).
create or replace function public.adm_vincular(p_correo text, p_estudiante uuid, p_relacion text)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select c.user_id into v_user from cuentas c join auth.users u on u.id = c.user_id
   where lower(u.email) = lower(btrim(p_correo));
  if v_user is null then raise exception 'CUENTA_NO_EXISTE'; end if;
  if p_relacion is null then
    delete from cuenta_estudiantes where user_id = v_user and estudiante_id = p_estudiante;
  else
    insert into cuenta_estudiantes (user_id, estudiante_id, relacion) values (v_user, p_estudiante, p_relacion)
    on conflict (user_id, estudiante_id) do update set relacion = excluded.relacion;
  end if;
end $$;

-- Cuentas con sus fichas vinculadas (para el panel de administración).
create or replace function public.adm_cuentas()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'user_id', c.user_id, 'correo', u.email, 'rol', c.rol, 'nombre', c.nombre_visible, 'activa', c.activa,
      'estudiantes', (select json_agg(json_build_object('id', e.id, 'codigo', e.codigo, 'relacion', ce.relacion,
                                                        'autorizado', est_app_autorizado(e.id)))
                        from cuenta_estudiantes ce join estudiantes e on e.id = ce.estudiante_id
                       where ce.user_id = c.user_id)
    ) order by c.rol, c.nombre_visible)
    from cuentas c join auth.users u on u.id = c.user_id
  ), '[]'::json);
end $$;

revoke all on function public.adm_cuenta_guardar(text, text, text, boolean) from public, anon;
revoke all on function public.adm_vincular(text, uuid, text) from public, anon;
revoke all on function public.adm_cuentas() from public, anon;
grant execute on function public.adm_cuenta_guardar(text, text, text, boolean) to authenticated;
grant execute on function public.adm_vincular(text, uuid, text) to authenticated;
grant execute on function public.adm_cuentas() to authenticated;
