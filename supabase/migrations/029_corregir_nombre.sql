-- El Gimnasio del Cerebro: corregir el nombre de pila de un niño registrado por su familia.
--
-- Para cuando la familia se equivoca al escribirlo en mi-gimnasio/registro.html. Lo puede hacer el
-- acudiente del niño o administración. Cambia el nombre de pila en la ficha (estudiantes) y en su
-- fila de pi_estudiantes. NO cambia la firma guardada en pi_autorizaciones: esa es la constancia
-- de lo que se firmó y se queda como está.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces. Requiere 028.

create or replace function public.fam_hijo_nombre(p_estudiante uuid, p_nombre text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v_nombre text := btrim(coalesce(p_nombre, '')); v_pi uuid;
begin
  if not (es_acudiente(p_estudiante) or es_admin()) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if length(v_nombre) not between 1 and 40 or v_nombre ~ '\s\S+\s\S+' then raise exception 'DATOS_INVALIDOS'; end if;
  update estudiantes set nombre_pila = v_nombre where id = p_estudiante and activo returning pi_estudiante_id into v_pi;
  if not found then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
  if v_pi is not null then update pi_estudiantes set nombre_pila = v_nombre where id = v_pi; end if;
  return json_build_object('ok', true, 'nombre', v_nombre);
end $$;

revoke all on function public.fam_hijo_nombre(uuid, text) from public, anon;
grant execute on function public.fam_hijo_nombre(uuid, text) to authenticated;
