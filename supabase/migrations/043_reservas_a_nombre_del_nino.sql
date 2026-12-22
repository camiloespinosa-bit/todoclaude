-- 043: La reserva que hace un papá o una mamá registrados sale a nombre del niño.
--
-- 22 dic 2026, aprobado por administración (propuesta disenos/reservas-a-nombre-del-nino.png):
-- Cuando alguien reserva en la página pública, la base busca sola la ficha del niño:
--   1. Correo: cuentas activas (familia o propia) con ese correo de Google y sus fichas activas.
--   2. Si no hay, celular: el que la familia dejó en su registro (familia_datos), últimos 10 dígitos.
--   3. Si hay más de una ficha, se queda con la de la fase que se eligió al reservar.
--   4. Si aún hay duda, la reserva queda sin ficha y el panel muestra "¿Cuál hijo?" con un botón por
--      ficha (adm_reserva_opciones dentro de pm_agenda).
-- Las reservas activas sin ficha (clases fijas incluidas) se unen al correr este archivo, y las
-- pendientes se vuelven a revisar cuando una familia se registra o cambia su celular.
-- Adultos que reservan para sí mismos sin cuenta: no cambia nada.
--
-- Privacidad: el correo del formulario público no está verificado, así que nada de esto vuelve a
-- quien reserva. `reservas.nombre` no se toca: el evento de Google y el correo siguen con el nombre
-- del adulto. El nombre del niño solo sale en pm_agenda (administración y su docente).
--
-- También: pm_agenda dice si la ficha está activa, para que Inicio no muestre a desactivados.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 010, 023, 024, 028, 031 y 042. No hay que desplegar funciones.

-- Fase de la ficha en el código que usa fase_de_programa (los grupos son de una sola fase).
create or replace function public.fase_de_ficha(p_fase text)
returns text language sql immutable set search_path = public as $$
  select case p_fase
           when 'sensorial' then 'f0_2'
           when 'ludica' then 'f3_5'
           when 'logica' then 'f6_10'
           when 'critica' then 'f11_15'
           when 'experta' then 'experta'
           when 'adulto_vital' then 'vital'
         end;
$$;

create or replace function public.solo_10_digitos(p text)
returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 10), '');
$$;

-- Fichas activas que pueden ser de esta reserva. Primero por correo; si no hay, por celular.
create or replace function public.reserva_candidatas(p_correo text, p_telefono text)
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare v uuid[];
begin
  select coalesce(array_agg(distinct e.id), '{}') into v
    from auth.users u
    join cuentas c on c.user_id = u.id and c.activa and c.rol = 'familia'
    join cuenta_estudiantes ce on ce.user_id = c.user_id
    join estudiantes e on e.id = ce.estudiante_id and e.activo and not e.es_prueba
   where lower(btrim(u.email)) = lower(btrim(p_correo));
  if cardinality(v) > 0 then return v; end if;

  if solo_10_digitos(p_telefono) is null or length(solo_10_digitos(p_telefono)) < 10 then return '{}'; end if;
  select coalesce(array_agg(distinct e.id), '{}') into v
    from familia_datos f
    join cuentas c on c.user_id = f.user_id and c.activa and c.rol = 'familia'
    join cuenta_estudiantes ce on ce.user_id = c.user_id
    join estudiantes e on e.id = ce.estudiante_id and e.activo and not e.es_prueba
   where solo_10_digitos(f.celular) = solo_10_digitos(p_telefono);
  return v;
end $$;

-- La ficha de la reserva si se sabe con certeza; null si no hay o si hay duda.
create or replace function public.reserva_ficha_segura(p_correo text, p_telefono text, p_programa text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid[] := reserva_candidatas(p_correo, p_telefono); v_fase uuid[];
begin
  if cardinality(v) = 1 then return v[1]; end if;
  if cardinality(v) = 0 then return null; end if;
  select coalesce(array_agg(e.id), '{}') into v_fase
    from estudiantes e where e.id = any(v) and fase_de_ficha(e.fase) = fase_de_programa(p_programa);
  if cardinality(v_fase) = 1 then return v_fase[1]; end if;
  return null;
end $$;

-- Al guardar una reserva de la página pública. Las de la app de familias ya traen su ficha
-- (fam_reservar la marca justo después, con la ficha que eligió la familia), así que no se tocan.
create or replace function public.reservas_ficha_sola()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estudiante_id is null and new.estado = 'activa' and new.tipo in ('clase', 'bloque')
     and coalesce(new.politica_version, '') <> 'app-familias' then
    new.estudiante_id := reserva_ficha_segura(new.correo, new.telefono, new.programa);
  end if;
  return new;
end $$;

drop trigger if exists reservas_ficha_sola on public.reservas;
create trigger reservas_ficha_sola before insert on public.reservas
  for each row execute function public.reservas_ficha_sola();

-- Une las reservas activas sin ficha de hoy en adelante (y las de los últimos 60 días, para que la
-- historia reciente también quede en la ficha). Devuelve cuántas unió.
create or replace function public.reservas_unir_pendientes()
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  update reservas r set estudiante_id = x.ficha
    from (select r2.id, reserva_ficha_segura(r2.correo, r2.telefono, r2.programa) as ficha
            from reservas r2 join sesiones s on s.id = r2.sesion_id
           where r2.estado = 'activa' and r2.estudiante_id is null and r2.tipo in ('clase', 'bloque')
             and coalesce(r2.politica_version, '') <> 'app-familias'
             and s.fecha >= ahora_bogota()::date - 60) x
   where r.id = x.id and x.ficha is not null and r.estudiante_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Cuando una familia se registra (vínculo con la ficha) o deja o cambia su celular.
create or replace function public.reservas_unir_al_registrar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform reservas_unir_pendientes();
  return null;
end $$;

drop trigger if exists reservas_unir_cuenta_estudiantes on public.cuenta_estudiantes;
create trigger reservas_unir_cuenta_estudiantes after insert on public.cuenta_estudiantes
  for each statement execute function public.reservas_unir_al_registrar();
drop trigger if exists reservas_unir_familia_datos on public.familia_datos;
create trigger reservas_unir_familia_datos after insert or update of celular on public.familia_datos
  for each statement execute function public.reservas_unir_al_registrar();

-- Para el botón "Es de ..." del panel: las fichas posibles de una reserva sin ficha (solo administración).
create or replace function public.adm_reserva_opciones(p_correo text, p_telefono text)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', e.id, 'nombre', e.nombre_pila, 'codigo', e.codigo)
                           order by e.nombre_pila), '[]'::json)
    from estudiantes e where e.id = any(reserva_candidatas(p_correo, p_telefono));
$$;

-- Misma agenda que en 024, con el nombre del niño, si la ficha está activa y las opciones.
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
          'cerrada', clase_cerrada(r.id),
          'nino', e.nombre_pila,
          'activo', coalesce(e.activo, true),
          'opciones', case when v_admin and r.estudiante_id is null and r.tipo in ('clase', 'bloque')
                           then adm_reserva_opciones(r.correo, r.telefono) end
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

-- Nadie las llama desde el navegador salvo pm_agenda (que ya existe con sus permisos).
revoke all on function public.fase_de_ficha(text) from public, anon, authenticated;
revoke all on function public.solo_10_digitos(text) from public, anon, authenticated;
revoke all on function public.reserva_candidatas(text, text) from public, anon, authenticated;
revoke all on function public.reserva_ficha_segura(text, text, text) from public, anon, authenticated;
revoke all on function public.reservas_ficha_sola() from public, anon, authenticated;
revoke all on function public.reservas_unir_pendientes() from public, anon, authenticated;
revoke all on function public.reservas_unir_al_registrar() from public, anon, authenticated;
revoke all on function public.adm_reserva_opciones(text, text) from public, anon, authenticated;
revoke all on function public.pm_agenda(date, date) from public, anon;
grant execute on function public.pm_agenda(date, date) to authenticated;

-- Une una vez las reservas que ya existen (clases fijas incluidas). El resultado dice cuántas.
select reservas_unir_pendientes() as reservas_unidas;
