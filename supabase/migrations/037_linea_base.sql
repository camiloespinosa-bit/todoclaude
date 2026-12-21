-- 037: La línea base como etapa propia, antes del ciclo de clases.
--
-- Pedido por Camilo el 21 dic 2026. Cuando un niño empieza, el docente hace primero la línea base
-- (unas cuantas sesiones de observación). Todavía no hay clases diseñadas, así que el panel del
-- docente no debe decir "Buscar clases nuevas": debe decir en qué sesión de la línea base va.
--
-- El recorrido (ver profe/README.md):
--   1. Administración pone al niño "en línea base" en /admin/ > Carpetas y profes (con cuántas
--      sesiones tiene, 4 por defecto).
--   2. El docente sube el reporte de cada sesión en /profe/ como siempre. La función `clases` lo
--      nombra "Línea base · Sesión N · Registro …" para que la tarea lo guarde en la carpeta
--      Línea base y no arme ninguna clase.
--   3. En la última sesión el docente toca "Terminé la línea base". La función deja un aviso en el
--      buzón y la tarea de cada hora prepara dos borradores: el informe para la familia y el plan del
--      niño. Camilo los revisa (y edita) en Drive. El informe lo manda la empresa, nunca el docente.
--   4. Administración elige el profe del ciclo (puede ser otro) y toca "Aprobar plan y empezar
--      clases". La función deja otro aviso en el buzón y la tarea prepara la Clase 1.
-- Sin fila en esta tabla, el niño está en el ciclo de clases de siempre.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 027 (panel del docente).

create table if not exists public.pd_linea_base (
  estudiante_id uuid primary key references public.estudiantes (id) on delete cascade,
  sesiones int not null default 4 check (sesiones between 1 and 20),
  estado text not null default 'en_curso' check (estado in ('en_curso', 'terminada', 'aprobada')),
  creada_por uuid references auth.users (id) on delete set null,
  creada_en timestamptz not null default now(),
  terminada_por uuid references auth.users (id) on delete set null,
  terminada_en timestamptz,
  aprobada_por uuid references auth.users (id) on delete set null,
  aprobada_en timestamptz,
  -- Avisos que la función `clases` deja en el buzón de Drive (id del archivo; null = falta dejarlo).
  aviso_terminada text,
  aviso_aprobada text,
  aviso_error text
);
alter table public.pd_linea_base enable row level security;
revoke all on public.pd_linea_base from public, anon, authenticated;

-- Para el docente: la línea base de los niños que puede ver (sin fila = ciclo de clases).
create or replace function public.pd_lineas_base()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if cuenta_rol() not in ('admin', 'docente') then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'estudiante_id', l.estudiante_id, 'sesiones', l.sesiones, 'estado', l.estado,
      'terminada_en', l.terminada_en, 'aprobada_en', l.aprobada_en))
    from pd_linea_base l
    where pd_puede(l.estudiante_id)), '[]'::json);
end $$;

-- El docente (o administración) avisa que ya dio la última sesión.
create or replace function public.pd_linea_base_terminar(p_estudiante uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not pd_puede(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update pd_linea_base
     set estado = 'terminada', terminada_por = auth.uid(), terminada_en = now()
   where estudiante_id = p_estudiante and estado = 'en_curso';
  if not found then raise exception 'LINEA_BASE_NO_EN_CURSO'; end if;
  return json_build_object('ok', true);
end $$;

-- ---------- Administración ----------

create or replace function public.adm_lineas_base()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'estudiante_id', l.estudiante_id, 'sesiones', l.sesiones, 'estado', l.estado,
      'creada_en', l.creada_en, 'terminada_en', l.terminada_en, 'aprobada_en', l.aprobada_en,
      'terminada_por', coalesce(nullif(ct.nombre_visible, ''), case when l.terminada_por is null then null else 'Docente' end),
      'aviso_pendiente', (l.estado = 'terminada' and l.aviso_terminada is null)
                         or (l.estado = 'aprobada' and l.aviso_aprobada is null),
      'aviso_error', l.aviso_error,
      -- Sesiones con algo subido desde el panel (foto o nota de voz), para ver cuáles faltan.
      'con_reporte', coalesce((
        select json_agg(distinct x.numero order by x.numero) from (
          select numero from pd_fotos where estudiante_id = l.estudiante_id and numero is not null and subida_en >= l.creada_en
          union select numero from pd_notas where estudiante_id = l.estudiante_id and numero is not null and subida_en >= l.creada_en
        ) x), '[]'::json)))
    from pd_linea_base l
    left join cuentas ct on ct.user_id = l.terminada_por), '[]'::json);
end $$;

-- Poner o quitar a un niño de la línea base, o cambiar cuántas sesiones tiene.
-- Quitarlo deja al niño en el ciclo de clases de siempre.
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
  insert into pd_linea_base (estudiante_id, sesiones, creada_por)
  values (p_estudiante, p_sesiones, auth.uid())
  on conflict (estudiante_id) do update set sesiones = excluded.sesiones;
  return json_build_object('ok', true, 'linea_base', true);
end $$;

-- Aprobar el plan y empezar el ciclo de clases con el profe elegido (reemplaza a los profes que
-- tenía el niño: el de la línea base puede no ser el del ciclo). Solo después de "Terminé la línea
-- base" (si el profe no lo tocó, administración puede tocarlo por él), porque ese aviso es el que
-- hace que la tarea prepare el plan que aquí se aprueba.
create or replace function public.adm_linea_base_aprobar(p_estudiante uuid, p_docente uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from cuentas where user_id = p_docente and activa and rol in ('admin', 'docente')) then
    raise exception 'DOCENTE_NO_EXISTE';
  end if;
  update pd_linea_base
     set estado = 'aprobada', aprobada_por = auth.uid(), aprobada_en = now()
   where estudiante_id = p_estudiante and estado = 'terminada';
  if not found then raise exception 'LINEA_BASE_SIN_TERMINAR'; end if;
  delete from pd_docente_estudiantes where estudiante_id = p_estudiante and user_id <> p_docente;
  insert into pd_docente_estudiantes (user_id, estudiante_id) values (p_docente, p_estudiante) on conflict do nothing;
  return json_build_object('ok', true);
end $$;

revoke all on function public.pd_lineas_base() from public, anon;
revoke all on function public.pd_linea_base_terminar(uuid) from public, anon;
revoke all on function public.adm_lineas_base() from public, anon;
revoke all on function public.adm_linea_base(uuid, boolean, int) from public, anon;
revoke all on function public.adm_linea_base_aprobar(uuid, uuid) from public, anon;
grant execute on function public.pd_lineas_base() to authenticated;
grant execute on function public.pd_linea_base_terminar(uuid) to authenticated;
grant execute on function public.adm_lineas_base() to authenticated;
grant execute on function public.adm_linea_base(uuid, boolean, int) to authenticated;
grant execute on function public.adm_linea_base_aprobar(uuid, uuid) to authenticated;
