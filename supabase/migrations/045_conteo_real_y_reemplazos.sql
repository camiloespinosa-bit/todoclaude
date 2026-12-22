-- 045: Conteo real de clases y profe de reemplazo (22 dic 2026, pedidos por administración).
--
-- 1. Conteo real. /admin/ decía "4 clases en el panel" contando los PDF que el panel guarda, y el
--    panel solo guarda las dos últimas clases del ciclo actual. Por eso salía 4 en casi todos.
--    Ahora la función `clases` (cada 15 minutos) cuenta todas las clases de la carpeta Clases de Drive
--    y guarda el resumen en pd_progreso: ciclo actual, clase en que va y total de clases de todos los
--    ciclos. Una clase = un número de clase dentro de un ciclo, tenga uno o varios PDF (guía,
--    materiales…). "Ciclo2_Sesion4" es la clase 4 del ciclo 2; un archivo sin "Ciclo" es del ciclo 1.
--    Cómo se cuentan las preparadas que aún no se dan: el total cuenta todas las clases preparadas
--    (lo construido). Aparte se dice cuántas ya se dieron: la clase actual cuenta como dada cuando
--    el profe sube su reporte (foto o nota de voz con ese número) después de que se preparó.
--    pd_clases sigue igual (las dos últimas clases para abrir en /profe/) y adm_pd_resumen sigue
--    devolviendo "clases" igual que antes, porque la línea base depende de eso (039).
--
-- 2. Profe de reemplazo. Si en /admin/ > Clases se elige para una clase un profe que no es el fijo
--    del niño, ese profe ve al niño en /profe/ con la etiqueta "Reemplazo" el día antes y el día de
--    la clase. Puede abrir la clase preparada y subir el reporte (fotos y nota de voz). No ve las
--    fotos ni notas de otros profes, ni sugerencias, ni objetivos de Para casa, ni línea base.
--    Al día siguiente de la clase deja de verlo solo. Si administración devuelve la clase al profe
--    fijo, el reemplazo deja de verlo en ese momento. No hay tabla nueva: sale de la clase misma.
--    El reemplazo nunca cuenta como profe fijo: la 044 (la clase toma sola al profe del niño) mira
--    solo pd_docente_estudiantes, que esto no toca.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 044. Después hay que redesplegar la función `clases` (con Verify JWT apagado).

-- ---------- 1. Conteo real ----------

create table if not exists public.pd_progreso (
  estudiante_id uuid primary key references public.estudiantes (id) on delete cascade,
  ciclo int not null check (ciclo between 1 and 99),
  clase int not null check (clase between 1 and 999),
  total int not null check (total between 0 and 9999),
  por_ciclo jsonb not null default '{}'::jsonb,     -- {"1": 7, "2": 4}
  clase_desde timestamptz,                          -- cuándo se preparó la clase actual en Drive
  actualizado_en timestamptz not null default now()
);
alter table public.pd_progreso enable row level security;
revoke all on public.pd_progreso from public, anon, authenticated;

-- Resumen de un niño. null si la función `clases` aún no lo ha contado.
create or replace function public.pd_progreso_de(p_estudiante uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
      'ciclo', p.ciclo, 'clase', p.clase, 'total', p.total, 'por_ciclo', p.por_ciclo,
      'actual_dada', x.dada,
      'dadas', greatest(0, p.total - case when x.dada then 0 else 1 end),
      'actualizado_en', p.actualizado_en)
    from pd_progreso p
    cross join lateral (select (
        exists (select 1 from pd_fotos f where f.estudiante_id = p.estudiante_id and f.numero = p.clase
                   and f.subida_en >= coalesce(p.clase_desde, '-infinity'))
     or exists (select 1 from pd_notas n where n.estudiante_id = p.estudiante_id and n.numero = p.clase
                   and n.subida_en >= coalesce(p.clase_desde, '-infinity'))) as dada) x
   where p.estudiante_id = p_estudiante;
$$;

-- Igual que en 039, y además "progreso" de cada niño.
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
        'progreso', pd_progreso_de(e.id),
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

revoke all on function public.pd_progreso_de(uuid) from public, anon, authenticated;
revoke all on function public.adm_pd_resumen() from public, anon;
grant execute on function public.adm_pd_resumen() to authenticated;

-- ---------- 2. Profe de reemplazo ----------

-- La clase por la que quien llama es reemplazo de este niño (hoy o mañana), o null.
-- Reemplazo = docente de una clase con reserva activa del niño, sin ser profe fijo del niño.
create or replace function public.pd_reemplazo(p_estudiante uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('fecha', s.fecha, 'inicio', s.inicio)
    from sesiones s
    join reservas r on r.sesion_id = s.id and r.estado = 'activa' and r.estudiante_id = p_estudiante
   where auth.uid() is not null
     and s.docente_id = auth.uid()
     and cuenta_rol() in ('admin', 'docente')
     and s.fecha between ahora_bogota()::date and ahora_bogota()::date + 1
     and not exists (select 1 from pd_docente_estudiantes d where d.user_id = auth.uid() and d.estudiante_id = p_estudiante)
   order by s.fecha, s.inicio
   limit 1;
$$;

-- ¿Puede abrir la clase preparada y subir el reporte? El profe fijo, administración o el reemplazo.
-- Todo lo demás del niño (sugerencias, objetivos, línea base, Para casa) sigue con pd_puede.
create or replace function public.pd_puede_clase(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(pd_puede(p_estudiante) or pd_reemplazo(p_estudiante) is not null, false);
$$;

-- Mis niños: los fijos (como en 027) y los de reemplazo, con su progreso real.
create or replace function public.pd_mis_estudiantes()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if cuenta_rol() not in ('admin', 'docente') then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'programa', e.programa, 'fase', e.fase,
      'con_drive', exists (select 1 from pd_drive x where x.estudiante_id = e.id),
      'ultima_clase', (select max(c.numero) from pd_clases c where c.estudiante_id = e.id),
      'progreso', pd_progreso_de(e.id),
      'reemplazo', x.reemplazo,
      'ultima_foto', (select json_build_object('numero', f.numero, 'subida_en', f.subida_en, 'en_drive', f.drive_id is not null)
                        from pd_fotos f where f.estudiante_id = e.id
                         and (x.reemplazo is null or f.subida_por = auth.uid())
                       order by f.subida_en desc limit 1)
    ) order by x.reemplazo is not null desc, e.nombre_pila)
    from estudiantes e
    cross join lateral (select case when pd_puede(e.id) then null else pd_reemplazo(e.id) end as reemplazo) x
    where e.activo
      and (
        (pd_puede(e.id)
          -- Administración ve los niños que ya tienen carpetas o docente; el docente, los suyos.
          and (exists (select 1 from pd_drive d where d.estudiante_id = e.id)
               or exists (select 1 from pd_docente_estudiantes d where d.estudiante_id = e.id)))
        or x.reemplazo is not null)
  ), '[]'::json);
end $$;

-- Un niño. Igual que en 035 para el profe fijo y administración. El reemplazo ve solo las clases
-- preparadas y lo que él mismo subió (sin sugerencias ni notas de otros profes).
create or replace function public.pd_estudiante(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare v_fijo boolean := pd_puede(p_estudiante); v_reemplazo json;
begin
  if not v_fijo then
    v_reemplazo := pd_reemplazo(p_estudiante);
    if v_reemplazo is null then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  end if;
  return (
    select json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'programa', e.programa,
      'con_drive', exists (select 1 from pd_drive x where x.estudiante_id = e.id),
      'reemplazo', v_reemplazo,
      'progreso', pd_progreso_de(e.id),
      'clases', coalesce((select json_agg(json_build_object(
          'id', c.id, 'numero', c.numero, 'titulo', c.titulo, 'drive_modificado', c.drive_modificado)
          order by c.numero desc nulls last, c.drive_modificado desc)
        from (select * from pd_clases c where c.estudiante_id = e.id
               order by c.numero desc nulls last, c.drive_modificado desc limit 30) c), '[]'::json),
      'fotos', coalesce((select json_agg(json_build_object(
          'id', f.id, 'numero', f.numero, 'subida_en', f.subida_en, 'en_drive', f.drive_id is not null,
          'error', f.drive_error is not null)
          order by f.subida_en desc)
        from (select * from pd_fotos f where f.estudiante_id = e.id and (v_fijo or f.subida_por = auth.uid())
               order by f.subida_en desc limit 20) f), '[]'::json),
      'notas', coalesce((select json_agg(json_build_object(
          'id', n.id, 'numero', n.numero, 'subida_en', n.subida_en, 'duracion_seg', n.duracion_seg,
          'en_drive', n.drive_id is not null, 'transcripcion', n.transcripcion,
          'texto_en_drive', n.texto_drive_id is not null, 'error', n.error is not null)
          order by n.subida_en desc)
        from (select * from pd_notas n where n.estudiante_id = e.id and (v_fijo or n.subida_por = auth.uid())
               order by n.subida_en desc limit 20) n), '[]'::json),
      'sugerencias', case when v_fijo then coalesce((select json_agg(json_build_object(
          'id', s.id, 'numero', s.numero, 'texto', s.texto, 'creado_en', s.creado_en,
          'autor', coalesce(nullif(cu.nombre_visible, ''), 'Docente'), 'leida', s.leida)
          order by s.creado_en desc)
        from (select * from pd_sugerencias s where s.estudiante_id = e.id order by s.creado_en desc limit 20) s
        left join cuentas cu on cu.user_id = s.autor), '[]'::json) else '[]'::json end
    )
    from estudiantes e where e.id = p_estudiante and e.activo
  );
end $$;

revoke all on function public.pd_reemplazo(uuid) from public, anon;
revoke all on function public.pd_puede_clase(uuid) from public, anon;
revoke all on function public.pd_mis_estudiantes() from public, anon;
revoke all on function public.pd_estudiante(uuid) from public, anon;
-- pd_puede_clase la usa la función del servidor con la sesión del docente para revisar el permiso.
grant execute on function public.pd_puede_clase(uuid) to authenticated;
grant execute on function public.pd_mis_estudiantes() to authenticated;
grant execute on function public.pd_estudiante(uuid) to authenticated;
