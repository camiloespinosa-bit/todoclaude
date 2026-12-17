-- 031: las familias registradas reservan las clases de sus hijos desde su app (/familias/).
--
-- Decidido por Camilo el 17 dic 2026:
-- - La página pública /reservas/ queda para la clase de prueba gratis. Las familias que ya pagan
--   reservan dentro de su app, sin formulario: los datos salen de su registro.
-- - Por ahora no hay límite de clases (el pago automático con Bold está pendiente).
-- - La familia no cancela ni mueve sola: pide el cambio por WhatsApp y lo hace administración.
--
-- Las reglas de siempre (grupos de 5, una fase y una modalidad por grupo, 24 horas, festivos)
-- las sigue revisando `reservar`: esta función solo arma los datos y marca la ficha del niño.
-- La llama la función del servidor `reservar` (acción "familia_reservar") con la llave secreta,
-- después de comprobar quién inició sesión.

-- Texto de fase que entiende `fase_de_programa` (los grupos son de una sola fase).
create or replace function public.programa_de_ficha(p_fase text, p_programa text)
returns text language sql immutable set search_path = public as $$
  select case p_fase
           when 'sensorial' then 'Fase 0 a 2 años'
           when 'ludica' then 'Fase 3 a 5 años'
           when 'logica' then 'Fase 6 a 10 años'
           when 'critica' then 'Fase 11 a 15 años'
           when 'experta' then 'Fase Experta (16 años en adelante y adultos)'
           when 'adulto_vital' then 'Adulto Vital (65+)'
         end
         || case p_programa
              when 'individualizado' then ' · Programa individualizado'
              when 'adultos' then ' · Inglés adultos'
              when 'aviacion' then ' · Aviation English'
              when 'fase_cca' then ' · Fase CCA'
              else ''
            end;
$$;

-- ¿Esta cuenta puede reservar por esta ficha? Cuenta de familia activa, vinculada a la ficha
-- (como acudiente o como el mismo estudiante), ficha activa y con la autorización de la app.
create or replace function public.fam_puede_reservar(p_user uuid, p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from cuenta_estudiantes ce
      join cuentas c on c.user_id = ce.user_id and c.activa and c.rol = 'familia'
      join estudiantes e on e.id = ce.estudiante_id and e.activo
     where ce.user_id = p_user and ce.estudiante_id = p_estudiante)
    and est_app_autorizado(p_estudiante);
$$;

create or replace function public.fam_reservar(
  p_user uuid, p_estudiante uuid, p_tipo text, p_modalidad text, p_fecha date, p_inicio smallint, p_serie uuid default null
)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_e estudiantes;
  v_correo text;
  v_celular text;
  v_whatsapp boolean;
  v_r json;
begin
  if p_user is null or not fam_puede_reservar(p_user, p_estudiante) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  -- La clase de prueba sigue en la página pública.
  if p_tipo is null or p_tipo not in ('clase', 'bloque') then raise exception 'TIPO_INVALIDO'; end if;

  select * into v_e from estudiantes where id = p_estudiante;
  select u.email into v_correo from auth.users u where u.id = p_user;
  select regexp_replace(f.celular, '[^0-9+]', '', 'g'), f.acepta_whatsapp
    into v_celular, v_whatsapp from familia_datos f where f.user_id = p_user;
  if v_celular is null or v_celular !~ '^\+?[0-9]{10,13}$' or v_correo is null then
    raise exception 'FALTAN_TUS_DATOS';
  end if;

  v_r := reservar(p_tipo, p_modalidad, p_fecha, p_inicio, v_e.nombre_pila, v_celular, v_correo,
                  programa_de_ficha(v_e.fase, v_e.programa), 1::smallint, coalesce(v_whatsapp, false),
                  'app-familias', p_serie);

  -- Marca la ficha en lo que se acaba de guardar (misma transacción: misma hora `now()`).
  update reservas set estudiante_id = p_estudiante
   where sesion_id in (select (x)::uuid from json_array_elements_text(v_r -> 'sesiones') x)
     and creada_en = now() and correo = v_correo and estudiante_id is null;
  -- Lo demás lo usa el servidor para confirmar por WhatsApp.
  return json_build_object('sesiones', v_r -> 'sesiones', 'nombre', v_e.nombre_pila, 'telefono', v_celular,
                           'correo', v_correo, 'acepta_whatsapp', coalesce(v_whatsapp, false));
end $$;

-- Próximas clases de una ficha, para la pestaña "Clases" de la app.
create or replace function public.fam_mis_reservas(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not fam_puede_reservar(auth.uid(), p_estudiante) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return coalesce((select json_agg(x order by x.fecha, x.inicio) from (
    select r.id, r.tipo, r.bloque_id, s.fecha, s.inicio, s.modalidad, s.enlace_meet,
           (select nombre_visible from cuentas where user_id = s.docente_id) as docente
      from reservas r join sesiones s on s.id = r.sesion_id
     where r.estudiante_id = p_estudiante and r.estado = 'activa'
       and (s.fecha + make_interval(mins => s.inicio)) >= ahora_bogota()
     order by s.fecha, s.inicio
     limit 40) x), '[]'::json);
end $$;

revoke all on function public.programa_de_ficha(text, text) from public, anon, authenticated;
revoke all on function public.fam_puede_reservar(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fam_reservar(uuid, uuid, text, text, date, smallint, uuid) from public, anon, authenticated;
revoke all on function public.fam_mis_reservas(uuid) from public, anon;
grant execute on function public.fam_reservar(uuid, uuid, text, text, date, smallint, uuid) to service_role;
grant execute on function public.fam_mis_reservas(uuid) to authenticated;
