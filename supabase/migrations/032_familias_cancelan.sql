-- 032: la familia cancela o reprograma las clases de su hijo desde su app (/familias/ > Clases).
--
-- Cambio de decisión de Camilo (17 dic 2026): antes la familia pedía los cambios por WhatsApp;
-- ahora lo hace sola con un botón, hasta cierto tiempo antes de la clase (fam_limite_cambio).
-- Con menos tiempo, la app le pide escribir por WhatsApp.
-- Las llama la función del servidor `reservar` (acciones familia_cancelar y familia_mover) con la
-- llave secreta, después de comprobar quién inició sesión. Reprogramar usa mover_reserva (013),
-- que revisa cupo, fase, modalidad, festivos y 24 horas en la fecha nueva; si algo falla, no
-- se cancela la clase original (todo pasa en una sola transacción).

-- Tiempo mínimo antes de la clase para cancelar o reprogramar desde la app: 4 horas (regla de
-- Camilo, 17 dic 2026: si la familia no cancela 4 horas antes, la clase se da por vista).
-- Para cambiarlo basta con volver a crear esta función con otro intervalo.
create or replace function public.fam_limite_cambio()
returns interval language sql immutable as $$ select interval '4 hours' $$;

-- La reserva (o su bloque) es de una ficha de esta familia, está activa y aún se puede cambiar.
create or replace function public.fam_reserva_cambiable(p_user uuid, p_reserva uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_est uuid; v_inicio timestamp;
begin
  select r.estudiante_id into v_est from reservas r where r.id = p_reserva and r.estado = 'activa';
  if v_est is null or not fam_puede_reservar(p_user, v_est) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  -- En un bloque cuenta la primera hora.
  select min(s.fecha + make_interval(mins => s.inicio)) into v_inicio
    from reservas r2 join sesiones s on s.id = r2.sesion_id
   where r2.estado = 'activa'
     and coalesce(r2.bloque_id, r2.id) = (select coalesce(bloque_id, id) from reservas where id = p_reserva);
  if v_inicio < ahora_bogota() + fam_limite_cambio() then raise exception 'MUY_TARDE'; end if;
  return v_est;
end $$;

create or replace function public.fam_cancelar(p_user uuid, p_reserva uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  perform fam_reserva_cambiable(p_user, p_reserva);
  return cancelar_reserva(p_reserva);
end $$;

create or replace function public.fam_mover(p_user uuid, p_reserva uuid, p_fecha date, p_inicio smallint)
returns json language plpgsql security definer set search_path = public as $$
declare v_est uuid; v_correo text; v_r json;
begin
  v_est := fam_reserva_cambiable(p_user, p_reserva);
  select correo into v_correo from reservas where id = p_reserva;
  v_r := mover_reserva(p_reserva, p_fecha, p_inicio);
  -- mover_reserva crea reservas nuevas: se les pone la ficha.
  update reservas set estudiante_id = v_est
   where estado = 'activa' and estudiante_id is null and correo = v_correo and creada_en = now()
     and sesion_id in (select (x)::uuid from json_array_elements_text(v_r -> 'sesiones') x);
  return v_r;
end $$;

-- Próximas clases de una ficha, ahora con "cambiable" (se puede cancelar o reprogramar desde la app).
create or replace function public.fam_mis_reservas(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not fam_puede_reservar(auth.uid(), p_estudiante) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return coalesce((select json_agg(x order by x.fecha, x.inicio) from (
    select r.id, r.tipo, r.bloque_id, s.fecha, s.inicio, s.modalidad, s.enlace_meet,
           (select nombre_visible from cuentas where user_id = s.docente_id) as docente,
           (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota() + fam_limite_cambio() as cambiable
      from reservas r join sesiones s on s.id = r.sesion_id
     where r.estudiante_id = p_estudiante and r.estado = 'activa'
       and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
     order by s.fecha, s.inicio
     limit 40) x), '[]'::json);
end $$;

revoke all on function public.fam_reserva_cambiable(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fam_cancelar(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fam_mover(uuid, uuid, date, smallint) from public, anon, authenticated;
revoke all on function public.fam_mis_reservas(uuid) from public, anon;
grant execute on function public.fam_cancelar(uuid, uuid) to service_role;
grant execute on function public.fam_mover(uuid, uuid, date, smallint) to service_role;
grant execute on function public.fam_mis_reservas(uuid) to authenticated;
