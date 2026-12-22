-- 039: Un niño que ya va en clases no puede quedar en línea base.
--
-- 22 dic 2026: en /profe/ salió en línea base una niña que ya iba en la clase 3. En /admin/ el botón
-- "Poner en línea base" se ofrecía también a los niños que ya tenían clases, y basta un toque en la
-- fila equivocada. Esta migración:
--   1. Quita la línea base (sin terminar ni aprobar) de los niños que ya tienen clases en el panel.
--      No borra clases, fotos, notas de voz ni carpetas: solo la marca de línea base.
--   2. Hace que adm_linea_base rechace a un niño con clases (TIENE_CLASES).
--   3. Agrega a adm_pd_resumen cuántas clases tiene cada niño, para que /admin/ no ofrezca el botón.
--   4. Al final muestra una tabla de revisión (solo en el SQL Editor; nada queda guardado aquí).
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 037 y 038.

delete from public.pd_linea_base l
 where l.estado <> 'aprobada'
   and exists (select 1 from public.pd_clases c where c.estudiante_id = l.estudiante_id);

create or replace function public.adm_linea_base(p_estudiante uuid, p_activa boolean, p_sesiones int default 4)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from estudiantes where id = p_estudiante and activo) then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
  if not p_activa then
    delete from pd_linea_base where estudiante_id = p_estudiante;
    return json_build_object('ok', true, 'linea_base', false);
  end if;
  if p_sesiones is null or p_sesiones not between 1 and 20 then raise exception 'SESIONES_INVALIDAS'; end if;
  if not exists (select 1 from pd_drive where estudiante_id = p_estudiante and carpeta_linea_base is not null) then
    raise exception 'SIN_CARPETA_LINEA_BASE';
  end if;
  -- Un niño que ya tiene clases ya hizo su línea base: no se le puede volver a poner.
  if not exists (select 1 from pd_linea_base where estudiante_id = p_estudiante)
     and exists (select 1 from pd_clases where estudiante_id = p_estudiante) then
    raise exception 'TIENE_CLASES';
  end if;
  insert into pd_linea_base (estudiante_id, sesiones, creada_por)
  values (p_estudiante, p_sesiones, auth.uid())
  on conflict (estudiante_id) do update set sesiones = excluded.sesiones;
  return json_build_object('ok', true, 'linea_base', true);
end $$;

revoke all on function public.adm_linea_base(uuid, boolean, int) from public, anon;
grant execute on function public.adm_linea_base(uuid, boolean, int) to authenticated;

create or replace function public.adm_pd_resumen()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return json_build_object(
    'docentes', coalesce((select json_agg(json_build_object(
        'user_id', c.user_id, 'nombre', coalesce(nullif(c.nombre_visible, ''), u.email), 'rol', c.rol)
        order by c.nombre_visible)
      from cuentas c join auth.users u on u.id = c.user_id
      where c.activa and c.rol in ('admin', 'docente')), '[]'::json),
    'estudiantes', coalesce((select json_agg(json_build_object(
        'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'programa', e.programa,
        'carpeta_buzon', d.carpeta_buzon, 'carpeta_clases', d.carpeta_clases, 'carpeta_linea_base', d.carpeta_linea_base,
        'clases', (select count(*) from pd_clases c where c.estudiante_id = e.id),
        'docentes', coalesce((select json_agg(a.user_id) from pd_docente_estudiantes a where a.estudiante_id = e.id), '[]'::json))
        order by e.nombre_pila)
      from estudiantes e left join pd_drive d on d.estudiante_id = e.id
      where e.activo), '[]'::json),
    'sugerencias_sin_leer', (select count(*) from pd_sugerencias where not leida),
    'sugerencias', coalesce((select json_agg(json_build_object(
        'id', s.id, 'estudiante', e.nombre_pila, 'numero', s.numero, 'texto', s.texto, 'creado_en', s.creado_en,
        'autor', coalesce(nullif(cu.nombre_visible, ''), 'Docente'), 'leida', s.leida)
        order by s.leida, s.creado_en desc)
      from (select * from pd_sugerencias order by leida, creado_en desc limit 40) s
      join estudiantes e on e.id = s.estudiante_id
      left join cuentas cu on cu.user_id = s.autor), '[]'::json)
  );
end $$;

revoke all on function public.adm_pd_resumen() from public, anon;
grant execute on function public.adm_pd_resumen() to authenticated;

-- Revisión: cómo queda cada niño activo. "carpeta_linea_base" es el código de la carpeta pegada
-- (compárelo con el enlace de Drive de ese niño para ver que no esté cruzada con la de otro).
select e.nombre_pila as nino,
       coalesce(l.estado, case when exists (select 1 from public.pd_clases c where c.estudiante_id = e.id)
                               then 'en clases' else 'sin etapa' end) as etapa,
       (select count(*) from public.pd_clases c where c.estudiante_id = e.id) as clases,
       d.carpeta_linea_base
  from public.estudiantes e
  left join public.pd_drive d on d.estudiante_id = e.id
  left join public.pd_linea_base l on l.estudiante_id = e.id
 where e.activo
 order by 1;
