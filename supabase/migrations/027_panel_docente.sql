-- El Gimnasio del Cerebro: panel del docente con el ciclo de clases de los programas individualizados.
--
-- El ciclo (ver profe/README.md):
--   1. El docente abre la clase del niño en profe/ y toma la foto del registro.
--   2. La función del servidor `clases` guarda la foto aquí (Storage, carpeta privada) y la sube al
--      instante a la carpeta del niño dentro del buzón de Drive.
--   3. La tarea programada de Claude lee el buzón y prepara la clase siguiente en la carpeta Clases
--      del niño (como siempre).
--   4. La función `clases` copia los PDF nuevos de Clases a Storage y el docente los ve en su panel.
-- Los docentes nunca entran al Drive.
--
-- Qué crea:
-- - pd_drive: las carpetas de Drive de cada ficha (buzón y Clases). Solo administración.
-- - pd_docente_estudiantes: qué niños tiene cada docente. Solo administración.
-- - pd_fotos, pd_clases, pd_sugerencias.
-- Todo cerrado: se usa con funciones que revisan el rol (cuentas, migración 023). Los archivos viven
-- en el bucket privado `clases`, al que solo entra la función del servidor.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 022 (estudiantes) y 023 (cuentas y roles).

-- ---------- Tablas ----------

create table if not exists public.pd_drive (
  estudiante_id uuid primary key references public.estudiantes (id) on delete cascade,
  carpeta_buzon text not null check (carpeta_buzon ~ '^[A-Za-z0-9_-]{10,80}$'),
  carpeta_clases text not null check (carpeta_clases ~ '^[A-Za-z0-9_-]{10,80}$'),
  actualizado_en timestamptz not null default now()
);

create table if not exists public.pd_docente_estudiantes (
  user_id uuid not null references public.cuentas (user_id) on delete cascade,
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  creado_en timestamptz not null default now(),
  primary key (user_id, estudiante_id)
);

create table if not exists public.pd_fotos (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int check (numero between 1 and 999),
  ruta text not null unique,                          -- en el bucket `clases`
  nombre_drive text not null,
  drive_id text,                                      -- null mientras no se haya subido a Drive
  drive_error text,
  subida_por uuid references auth.users (id) on delete set null,
  subida_en timestamptz not null default now()
);
create index if not exists pd_fotos_estudiante on public.pd_fotos (estudiante_id, subida_en desc);

create table if not exists public.pd_clases (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int check (numero between 1 and 999),
  titulo text not null,
  drive_id text not null,
  drive_modificado timestamptz not null,
  ruta text not null,                                 -- en el bucket `clases`
  copiado_en timestamptz not null default now(),
  unique (drive_id)
);
create index if not exists pd_clases_estudiante on public.pd_clases (estudiante_id, numero desc);

create table if not exists public.pd_sugerencias (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int check (numero between 1 and 999),
  texto text not null check (length(texto) between 3 and 2000),
  autor uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now(),
  leida boolean not null default false
);

alter table public.pd_drive enable row level security;
alter table public.pd_docente_estudiantes enable row level security;
alter table public.pd_fotos enable row level security;
alter table public.pd_clases enable row level security;
alter table public.pd_sugerencias enable row level security;
revoke all on public.pd_drive, public.pd_docente_estudiantes, public.pd_fotos, public.pd_clases, public.pd_sugerencias
  from public, anon, authenticated;

-- Bucket privado para fotos y clases. Sin políticas: solo entra la función del servidor.
insert into storage.buckets (id, name, public)
values ('clases', 'clases', false)
on conflict (id) do nothing;

-- ---------- Ayudas ----------

-- ¿Quien llama puede trabajar con este niño? Administración, o el docente que lo tiene asignado.
create or replace function public.pd_puede(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    es_admin()
    or (cuenta_rol() = 'docente' and exists (
          select 1 from pd_docente_estudiantes d
           where d.user_id = auth.uid() and d.estudiante_id = p_estudiante)),
    false);
$$;

-- ---------- Docente ----------

-- Mis niños, con la última clase preparada y la última foto.
create or replace function public.pd_mis_estudiantes()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if cuenta_rol() not in ('admin', 'docente') then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'programa', e.programa, 'fase', e.fase,
      'con_drive', exists (select 1 from pd_drive x where x.estudiante_id = e.id),
      'ultima_clase', (select max(c.numero) from pd_clases c where c.estudiante_id = e.id),
      'ultima_foto', (select json_build_object('numero', f.numero, 'subida_en', f.subida_en, 'en_drive', f.drive_id is not null)
                        from pd_fotos f where f.estudiante_id = e.id order by f.subida_en desc limit 1)
    ) order by e.nombre_pila)
    from estudiantes e
    where e.activo and pd_puede(e.id)
      -- Administración ve los niños que ya tienen carpetas o docente; el docente, los suyos.
      and (exists (select 1 from pd_drive x where x.estudiante_id = e.id)
           or exists (select 1 from pd_docente_estudiantes d where d.estudiante_id = e.id))
  ), '[]'::json);
end $$;

-- Todo lo de un niño: clases preparadas (más recientes primero), fotos y sugerencias.
create or replace function public.pd_estudiante(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pd_puede(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return (
    select json_build_object(
      'id', e.id, 'codigo', e.codigo, 'nombre', e.nombre_pila, 'programa', e.programa,
      'con_drive', exists (select 1 from pd_drive x where x.estudiante_id = e.id),
      'clases', coalesce((select json_agg(json_build_object(
          'id', c.id, 'numero', c.numero, 'titulo', c.titulo, 'drive_modificado', c.drive_modificado)
          order by c.numero desc nulls last, c.drive_modificado desc)
        from (select * from pd_clases c where c.estudiante_id = e.id
               order by c.numero desc nulls last, c.drive_modificado desc limit 30) c), '[]'::json),
      'fotos', coalesce((select json_agg(json_build_object(
          'id', f.id, 'numero', f.numero, 'subida_en', f.subida_en, 'en_drive', f.drive_id is not null,
          'error', f.drive_error is not null)
          order by f.subida_en desc)
        from (select * from pd_fotos f where f.estudiante_id = e.id order by f.subida_en desc limit 20) f), '[]'::json),
      'sugerencias', coalesce((select json_agg(json_build_object(
          'id', s.id, 'numero', s.numero, 'texto', s.texto, 'creado_en', s.creado_en,
          'autor', coalesce(nullif(cu.nombre_visible, ''), 'Docente'), 'leida', s.leida)
          order by s.creado_en desc)
        from (select * from pd_sugerencias s where s.estudiante_id = e.id order by s.creado_en desc limit 20) s
        left join cuentas cu on cu.user_id = s.autor), '[]'::json)
    )
    from estudiantes e where e.id = p_estudiante and e.activo
  );
end $$;

-- Sugerencia del docente sobre una clase (para mejorar el diseño de las clases).
create or replace function public.pd_sugerir(p_estudiante uuid, p_numero int, p_texto text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not pd_puede(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if length(trim(coalesce(p_texto, ''))) not between 3 and 2000 or (p_numero is not null and p_numero not between 1 and 999) then
    raise exception 'DATOS_INVALIDOS';
  end if;
  insert into pd_sugerencias (estudiante_id, numero, texto, autor)
  values (p_estudiante, p_numero, trim(p_texto), auth.uid()) returning id into v_id;
  return json_build_object('id', v_id);
end $$;

-- ---------- Administración ----------

-- Docentes activos y fichas con sus carpetas y asignaciones (para la pestaña de administración).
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
        'carpeta_buzon', d.carpeta_buzon, 'carpeta_clases', d.carpeta_clases,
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

-- Carpetas de Drive de una ficha (el id es lo que sale en el enlace de la carpeta, después de /folders/).
create or replace function public.adm_pd_drive(p_estudiante uuid, p_buzon text, p_clases text)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if not exists (select 1 from estudiantes where id = p_estudiante and activo) then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
  if nullif(trim(coalesce(p_buzon, '')), '') is null and nullif(trim(coalesce(p_clases, '')), '') is null then
    delete from pd_drive where estudiante_id = p_estudiante;
    return json_build_object('id', p_estudiante, 'carpetas', false);
  end if;
  if trim(coalesce(p_buzon, '')) !~ '^[A-Za-z0-9_-]{10,80}$' or trim(coalesce(p_clases, '')) !~ '^[A-Za-z0-9_-]{10,80}$' then
    raise exception 'CARPETA_INVALIDA';
  end if;
  insert into pd_drive (estudiante_id, carpeta_buzon, carpeta_clases)
  values (p_estudiante, trim(p_buzon), trim(p_clases))
  on conflict (estudiante_id) do update
    set carpeta_buzon = excluded.carpeta_buzon, carpeta_clases = excluded.carpeta_clases, actualizado_en = now();
  return json_build_object('id', p_estudiante, 'carpetas', true);
end $$;

-- Asignar o quitar un niño a un docente.
create or replace function public.adm_pd_asignar(p_docente uuid, p_estudiante uuid, p_asignar boolean)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if p_asignar then
    if not exists (select 1 from cuentas where user_id = p_docente and activa and rol in ('admin', 'docente')) then
      raise exception 'DOCENTE_NO_EXISTE';
    end if;
    if not exists (select 1 from estudiantes where id = p_estudiante and activo) then raise exception 'ESTUDIANTE_NO_EXISTE'; end if;
    insert into pd_docente_estudiantes (user_id, estudiante_id) values (p_docente, p_estudiante) on conflict do nothing;
  else
    delete from pd_docente_estudiantes where user_id = p_docente and estudiante_id = p_estudiante;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.adm_pd_sugerencia_leida(p_id uuid)
returns json language plpgsql volatile security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update pd_sugerencias set leida = true where id = p_id;
  return json_build_object('ok', found);
end $$;

-- ---------- Permisos ----------

revoke all on function public.pd_puede(uuid) from public, anon;
revoke all on function public.pd_mis_estudiantes() from public, anon;
revoke all on function public.pd_estudiante(uuid) from public, anon;
revoke all on function public.pd_sugerir(uuid, int, text) from public, anon;
revoke all on function public.adm_pd_resumen() from public, anon;
revoke all on function public.adm_pd_drive(uuid, text, text) from public, anon;
revoke all on function public.adm_pd_asignar(uuid, uuid, boolean) from public, anon;
revoke all on function public.adm_pd_sugerencia_leida(uuid) from public, anon;
-- pd_puede la usa la función del servidor con la sesión del docente para revisar el permiso.
grant execute on function public.pd_puede(uuid) to authenticated;
grant execute on function public.pd_mis_estudiantes() to authenticated;
grant execute on function public.pd_estudiante(uuid) to authenticated;
grant execute on function public.pd_sugerir(uuid, int, text) to authenticated;
grant execute on function public.adm_pd_resumen() to authenticated;
grant execute on function public.adm_pd_drive(uuid, text, text) to authenticated;
grant execute on function public.adm_pd_asignar(uuid, uuid, boolean) to authenticated;
grant execute on function public.adm_pd_sugerencia_leida(uuid) to authenticated;
