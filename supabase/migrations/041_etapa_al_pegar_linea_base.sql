-- 041: Al pegar la carpeta Línea base, administración escoge la etapa.
--
-- 22 dic 2026: la 038 pone en línea base a todo niño sin clases en el panel al pegarle su carpeta
-- Línea base. Pero hay niños que ya hicieron su línea base antes del panel y todavía no tienen
-- clases aquí. Ahora /admin/ pregunta: "Empieza su línea base" o "Ya la hizo: va directo a clases".
-- p_entrar = false guarda la carpeta sin ponerlo en línea base.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 037, 038 y 040.

drop function if exists public.adm_pd_drive_linea_base(uuid, text);

create or replace function public.adm_pd_drive_linea_base(p_estudiante uuid, p_carpeta text, p_entrar boolean default true)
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
  if v is not null and coalesce(p_entrar, true)
     and not exists (select 1 from pd_clases where estudiante_id = p_estudiante)
     and not exists (select 1 from pd_linea_base where estudiante_id = p_estudiante) then
    insert into pd_linea_base (estudiante_id, creada_por) values (p_estudiante, auth.uid());
    v_entro := true;
  end if;
  return json_build_object('ok', true, 'carpeta', v is not null, 'entro_linea_base', v_entro);
end $$;

revoke all on function public.adm_pd_drive_linea_base(uuid, text, boolean) from public, anon;
grant execute on function public.adm_pd_drive_linea_base(uuid, text, boolean) to authenticated;
