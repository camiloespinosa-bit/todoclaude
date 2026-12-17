-- 033: pestaña "Para casa" de la app de las familias (/familias/).
--
-- Pedido por Camilo el 17 dic 2026: después de cada clase, además de preparar la clase siguiente,
-- el sistema deja actividades para la casa hechas para ese niño (hojas para imprimir, actividades en
-- familia y, más adelante, juegos con su propio contenido). Todo dentro de la app, sin WhatsApp.
--
-- El ciclo (ver profe/README.md):
--   1. El profe toma la foto del registro en /profe/ y llega al buzón del niño en Drive.
--   2. La tarea programada prepara la clase siguiente y, en la subcarpeta "Para casa" de la carpeta
--      Clases del niño, los PDF para la casa ("Para casa · Clase 8 · Hoja para imprimir · ....pdf").
--   3. La función del servidor `clases` los copia aquí cada 15 minutos.
--   4. La familia los ve de una vez, sin aprobación (decisión de Camilo, 17 dic 2026). Si algún día
--      se quiere aprobar antes: adm_casa_aprobar(true), y se publican con adm_casa_publicar.
--   5. La familia los abre y los marca como hechos.
--
-- Nada de esto guarda nombres en el repositorio: los PDF viven en el bucket privado `clases`.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 023 (cuentas y roles) y 027 (panel del docente).

-- ---------- Ajuste: ¿administración aprueba antes? ----------

create table if not exists public.casa_ajustes (
  id int primary key default 1 check (id = 1),
  aprobar boolean not null default false,  -- Camilo, 17 dic 2026: llegan solas a la familia
  actualizado_en timestamptz not null default now()
);
insert into public.casa_ajustes (id) values (1) on conflict (id) do nothing;
alter table public.casa_ajustes enable row level security;
revoke all on public.casa_ajustes from public, anon, authenticated;

create or replace function public.casa_publicar_de_una()
returns boolean language sql stable security definer set search_path = public as $$
  select not coalesce((select aprobar from casa_ajustes where id = 1), false);
$$;
revoke all on function public.casa_publicar_de_una() from public, anon, authenticated;

-- ---------- Actividades ----------

create table if not exists public.casa_actividades (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int check (numero between 1 and 999),        -- clase de la que sale
  tipo text not null default 'guia' check (tipo in ('hoja', 'familia', 'juego', 'guia')),
  titulo text not null,
  drive_id text not null unique,
  drive_modificado timestamptz not null,
  ruta text not null,                                 -- en el bucket `clases`
  copiado_en timestamptz not null default now(),
  publicada boolean not null default public.casa_publicar_de_una(),
  hecha_en timestamptz,
  hecha_por uuid references auth.users (id) on delete set null
);
create index if not exists casa_actividades_estudiante on public.casa_actividades (estudiante_id, copiado_en desc);
alter table public.casa_actividades enable row level security;
revoke all on public.casa_actividades from public, anon, authenticated;

-- ---------- Familia ----------

-- ¿Quien llama puede ver Para casa de este niño? Administración y su docente asignado (pd_puede), o
-- su familia con la app abierta (mg_puede_ver). Otro docente no: las actividades salen de los
-- objetivos del niño.
create or replace function public.casa_puede_ver(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select pd_puede(p_estudiante)
      or (coalesce(cuenta_rol(), '') not in ('docente') and mg_puede_ver(p_estudiante));
$$;
revoke all on function public.casa_puede_ver(uuid) from public, anon, authenticated;

-- Actividades publicadas de un niño, las más nuevas primero (la app las agrupa por clase).
create or replace function public.fam_para_casa(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not casa_puede_ver(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'numero', a.numero, 'tipo', a.tipo, 'titulo', a.titulo,
      'fecha', a.copiado_en, 'hecha', a.hecha_en is not null)
      order by a.copiado_en desc, a.titulo)
    from (select * from casa_actividades
           where estudiante_id = p_estudiante and publicada
           order by copiado_en desc limit 200) a), '[]'::json);
end $$;

-- Marcar (o desmarcar) una actividad como hecha.
create or replace function public.fam_casa_hecha(p_actividad uuid, p_hecha boolean)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v_est uuid;
begin
  select estudiante_id into v_est from casa_actividades where id = p_actividad and publicada;
  if v_est is null or not casa_puede_ver(v_est) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update casa_actividades
     set hecha_en = case when p_hecha then coalesce(hecha_en, now()) end,
         hecha_por = case when p_hecha then coalesce(hecha_por, auth.uid()) end
   where id = p_actividad;
  return json_build_object('ok', true);
end $$;

-- ¿Quien llama puede abrir el PDF? Administración y el docente del niño siempre; la familia, si
-- ya está publicada. Lo pregunta la función `clases` con la sesión de quien llama.
create or replace function public.casa_puede_abrir(p_actividad uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select pd_puede(a.estudiante_id) or (a.publicada and casa_puede_ver(a.estudiante_id))
                     from casa_actividades a where a.id = p_actividad), false);
$$;

-- ---------- Administración ----------

-- Lo que falta publicar (y si hoy se aprueba antes).
create or replace function public.adm_casa_pendientes()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return json_build_object(
    'aprobar', (select aprobar from casa_ajustes where id = 1),
    'pendientes', coalesce((select json_agg(json_build_object(
        'id', a.id, 'estudiante', e.nombre_pila, 'numero', a.numero, 'tipo', a.tipo,
        'titulo', a.titulo, 'fecha', a.copiado_en)
        order by e.nombre_pila, a.copiado_en desc)
      from casa_actividades a join estudiantes e on e.id = a.estudiante_id
      where not a.publicada), '[]'::json));
end $$;

create or replace function public.adm_casa_publicar(p_actividad uuid, p_publicar boolean)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update casa_actividades set publicada = p_publicar where id = p_actividad;
  if not found then raise exception 'NO_EXISTE'; end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.adm_casa_aprobar(p_aprobar boolean)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update casa_ajustes set aprobar = p_aprobar, actualizado_en = now() where id = 1;
  return json_build_object('ok', true);
end $$;

revoke all on function public.fam_para_casa(uuid) from public, anon;
revoke all on function public.fam_casa_hecha(uuid, boolean) from public, anon;
revoke all on function public.casa_puede_abrir(uuid) from public, anon;
revoke all on function public.adm_casa_pendientes() from public, anon;
revoke all on function public.adm_casa_publicar(uuid, boolean) from public, anon;
revoke all on function public.adm_casa_aprobar(boolean) from public, anon;
grant execute on function public.fam_para_casa(uuid) to authenticated;
grant execute on function public.fam_casa_hecha(uuid, boolean) to authenticated;
grant execute on function public.casa_puede_abrir(uuid) to authenticated;
grant execute on function public.adm_casa_pendientes() to authenticated;
grant execute on function public.adm_casa_publicar(uuid, boolean) to authenticated;
grant execute on function public.adm_casa_aprobar(boolean) to authenticated;
