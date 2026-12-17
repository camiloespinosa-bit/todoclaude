-- El Gimnasio del Cerebro: docente por sesión, asistencia y vínculo reserva → ficha del estudiante.
--
-- Qué trae este archivo:
-- 1. `sesiones.docente_id`: quién da cada clase. Hoy solo hay un docente; sirve para cuando haya varios
--    y para que la familia vea en la app con quién es su clase.
-- 2. `reservas.estudiante_id`: une la reserva (que hoy solo tiene nombre y teléfono en texto) con la
--    ficha única. Así la app sabe cuántas clases ha visto cada estudiante y cuál es la próxima.
-- 3. `reservas.asistencia`: asistió, faltó o faltó con excusa. Solo las que dicen "asistió" cuentan
--    como clase vista.
--
-- Permisos (decisión de Camilo, 15 dic 2026):
-- - Administración asigna docentes y vincula reservas con fichas. Mover y cancelar siguen como antes
--   (panel de reservas, función `reservar`), y en el panel administrativo serán solo de administración.
-- - El docente marca asistencia solo en sus propias sesiones, el mismo día o después.
-- - El docente no ve teléfono ni correo de las reservas; administración sí.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 001 (sesiones, reservas), 022 (estudiantes) y 023 (cuentas).

alter table public.sesiones add column if not exists docente_id uuid references auth.users (id) on delete set null;

alter table public.reservas add column if not exists estudiante_id uuid references public.estudiantes (id) on delete set null;
alter table public.reservas add column if not exists asistencia text;
alter table public.reservas add column if not exists asistencia_por uuid references auth.users (id) on delete set null;
alter table public.reservas add column if not exists asistencia_en timestamptz;

do $$ begin
  alter table public.reservas add constraint reservas_asistencia_valida
    check (asistencia is null or asistencia in ('asistio', 'falto', 'excusa'));
exception when duplicate_object then null; end $$;

create index if not exists reservas_estudiante on public.reservas (estudiante_id) where estudiante_id is not null;
create index if not exists sesiones_docente on public.sesiones (docente_id, fecha) where docente_id is not null;

-- ¿Quien llama da esta sesión (o es administración)?
create or replace function public.da_sesion(p_sesion uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select es_admin() or (cuenta_rol() = 'docente'
    and exists (select 1 from sesiones s where s.id = p_sesion and s.docente_id = auth.uid()));
$$;
revoke all on function public.da_sesion(uuid) from public, anon, authenticated;

-- ---------- Agenda del panel administrativo ----------

-- Se redefine en 025 con el cierre de clase real. Aquí existe para que esta migración funcione sola.
-- Solo se crea si no existe, para no pisar la de 025 si se vuelve a correr este archivo.
do $do$ begin
  if to_regprocedure('public.clase_cerrada(uuid)') is null then
    create function public.clase_cerrada(p_reserva uuid)
    returns boolean language sql stable security definer set search_path = public as $$ select false; $$;
  end if;
end $do$;
revoke all on function public.clase_cerrada(uuid) from public, anon, authenticated;


-- Sesiones con reservas activas entre dos fechas (máximo 62 días). Administración ve todas y los datos
-- de contacto; el docente ve solo las suyas y sin teléfono ni correo.
create or replace function public.pm_agenda(p_desde date, p_hasta date)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := es_admin();
begin
  if coalesce(cuenta_rol(), '') not in ('admin', 'docente') then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', s.id, 'fecha', s.fecha, 'inicio', s.inicio, 'clase', s.clase, 'modalidad', s.modalidad,
      'enlace_meet', s.enlace_meet, 'docente_id', s.docente_id,
      'docente', (select c.nombre_visible from cuentas c where c.user_id = s.docente_id),
      'asistentes', (
        select json_agg(json_build_object(
          'id', r.id, 'tipo', r.tipo, 'nombre', r.nombre, 'personas', r.personas,
          'telefono', case when v_admin then r.telefono end,
          'correo', case when v_admin then r.correo end,
          'programa', r.programa, 'estudiante_id', r.estudiante_id,
          'codigo', e.codigo, 'nivel', e.nivel, 'asistencia', r.asistencia,
          'cerrada', clase_cerrada(r.id)
        ) order by r.creada_en)
        from reservas r left join estudiantes e on e.id = r.estudiante_id
        where r.sesion_id = s.id and r.estado = 'activa')
    ) order by s.fecha, s.inicio)
    from sesiones s
    where s.fecha between p_desde and least(p_hasta, p_desde + 62)
      and ocupados(s.id) > 0
      and (v_admin or s.docente_id = auth.uid())
  ), '[]'::json);
end $$;

-- ---------- Administración ----------

-- Asigna (o quita, con null) el docente de una sesión.
create or replace function public.adm_sesion_docente(p_sesion uuid, p_docente uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if p_docente is not null and not exists (
       select 1 from cuentas where user_id = p_docente and rol in ('admin', 'docente') and activa) then
    raise exception 'DOCENTE_NO_EXISTE';
  end if;
  update sesiones set docente_id = p_docente where id = p_sesion;
  if not found then raise exception 'SESION_NO_EXISTE'; end if;
end $$;

-- Docentes activos (para el selector del panel).
create or replace function public.adm_docentes()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object('user_id', user_id, 'nombre', nombre_visible) order by nombre_visible)
                     from cuentas where rol in ('admin', 'docente') and activa), '[]'::json);
end $$;

-- Une una reserva con una ficha (o la suelta, con null). Con p_iguales = true también une las demás
-- reservas activas sin ficha que tengan el mismo teléfono y el mismo nombre (clases fijas semanales).
create or replace function public.adm_reserva_estudiante(p_reserva uuid, p_estudiante uuid, p_iguales boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_r reservas; v_n integer;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into v_r from reservas where id = p_reserva;
  if v_r.id is null then raise exception 'RESERVA_NO_EXISTE'; end if;
  if p_estudiante is not null and not exists (select 1 from estudiantes where id = p_estudiante) then
    raise exception 'ESTUDIANTE_NO_EXISTE';
  end if;
  update reservas set estudiante_id = p_estudiante
   where id = p_reserva
      or (p_iguales and p_estudiante is not null and estado = 'activa' and estudiante_id is null
          and telefono = v_r.telefono and lower(btrim(nombre)) = lower(btrim(v_r.nombre)));
  get diagnostics v_n = row_count;
  return json_build_object('unidas', v_n);
end $$;

-- ---------- Docente ----------

-- Marca (o borra, con null) la asistencia de una reserva. Solo en sesiones de hoy o anteriores.
create or replace function public.doc_asistencia(p_reserva uuid, p_valor text)
returns void language plpgsql security definer set search_path = public as $$
declare v_sesion uuid; v_fecha date;
begin
  select r.sesion_id, s.fecha into v_sesion, v_fecha
    from reservas r join sesiones s on s.id = r.sesion_id where r.id = p_reserva and r.estado = 'activa';
  if v_sesion is null then raise exception 'RESERVA_NO_EXISTE'; end if;
  if not da_sesion(v_sesion) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if v_fecha > ahora_bogota()::date then raise exception 'CLASE_FUTURA'; end if;
  if p_valor is not null and p_valor not in ('asistio', 'falto', 'excusa') then raise exception 'VALOR_INVALIDO'; end if;
  update reservas set asistencia = p_valor,
                      asistencia_por = case when p_valor is null then null else auth.uid() end,
                      asistencia_en = case when p_valor is null then null else now() end
   where id = p_reserva;
end $$;

revoke all on function public.pm_agenda(date, date) from public, anon;
revoke all on function public.adm_sesion_docente(uuid, uuid) from public, anon;
revoke all on function public.adm_docentes() from public, anon;
revoke all on function public.adm_reserva_estudiante(uuid, uuid, boolean) from public, anon;
revoke all on function public.doc_asistencia(uuid, text) from public, anon;
grant execute on function public.pm_agenda(date, date) to authenticated;
grant execute on function public.adm_sesion_docente(uuid, uuid) to authenticated;
grant execute on function public.adm_docentes() to authenticated;
grant execute on function public.adm_reserva_estudiante(uuid, uuid, boolean) to authenticated;
grant execute on function public.doc_asistencia(uuid, text) to authenticated;
