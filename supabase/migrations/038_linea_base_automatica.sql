-- 038: Un niño nuevo entra solo a la línea base.
--
-- Pedido por Camilo el 21 dic 2026: al pegar la carpeta Línea base de un niño en /admin/ > Carpetas
-- y profes, el niño debe quedar en línea base sin otro paso. Antes había que tocar además "Poner en
-- línea base", y el profe veía "Todavía no hay clases aquí", que confunde.
--
-- Regla: si el niño tiene carpeta Línea base y todavía no tiene ninguna clase en el panel
-- (pd_clases), entra a la línea base con 4 sesiones. Los niños que ya van en el ciclo de clases no
-- se tocan. Administración puede cambiar el número de sesiones o quitarla después.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 037 (línea base).

create or replace function public.adm_pd_drive_linea_base(p_estudiante uuid, p_carpeta text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  v text := nullif(trim(coalesce(p_carpeta, '')), '');
  v_entro boolean := false;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if v is not null and v !~ '^[A-Za-z0-9_-]{10,80}$' then raise exception 'CARPETA_INVALIDA'; end if;
  update pd_drive set carpeta_linea_base = v, actualizado_en = now() where estudiante_id = p_estudiante;
  if not found then raise exception 'SIN_CARPETAS'; end if;
  -- Niño sin clases todavía: entra solo a la línea base.
  if v is not null
     and not exists (select 1 from pd_clases where estudiante_id = p_estudiante)
     and not exists (select 1 from pd_linea_base where estudiante_id = p_estudiante) then
    insert into pd_linea_base (estudiante_id, creada_por) values (p_estudiante, auth.uid());
    v_entro := true;
  end if;
  return json_build_object('ok', true, 'carpeta', v is not null, 'entro_linea_base', v_entro);
end $$;

revoke all on function public.adm_pd_drive_linea_base(uuid, text) from public, anon;
grant execute on function public.adm_pd_drive_linea_base(uuid, text) to authenticated;

-- Para el inicio del profe: además, qué sesiones ya tienen reporte (para decir "Sesión 3 de 4").
create or replace function public.pd_lineas_base()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if cuenta_rol() not in ('admin', 'docente') then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'estudiante_id', l.estudiante_id, 'sesiones', l.sesiones, 'estado', l.estado,
      'terminada_en', l.terminada_en, 'aprobada_en', l.aprobada_en,
      'con_reporte', coalesce((
        select json_agg(distinct x.numero order by x.numero) from (
          select numero from pd_fotos where estudiante_id = l.estudiante_id and numero is not null and subida_en >= l.creada_en
          union select numero from pd_notas where estudiante_id = l.estudiante_id and numero is not null and subida_en >= l.creada_en
        ) x), '[]'::json)))
    from pd_linea_base l
    where pd_puede(l.estudiante_id)), '[]'::json);
end $$;

revoke all on function public.pd_lineas_base() from public, anon;
grant execute on function public.pd_lineas_base() to authenticated;

-- Los que ya tienen carpeta Línea base pegada y ninguna clase entran ahora.
insert into public.pd_linea_base (estudiante_id)
select d.estudiante_id
  from public.pd_drive d
  join public.estudiantes e on e.id = d.estudiante_id and e.activo
 where d.carpeta_linea_base is not null
   and not exists (select 1 from public.pd_clases c where c.estudiante_id = d.estudiante_id)
on conflict (estudiante_id) do nothing;
