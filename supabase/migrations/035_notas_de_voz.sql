-- 035: notas de voz del profe en el panel del docente (/profe/).
--
-- Pedido por Camilo el 21 dic 2026: la hoja del registro no alcanza para todo lo que el profe quiere
-- contar de la clase. Además de la foto, el profe graba una nota de voz desde /profe/. La nota llega al
-- buzón del niño en Drive, se transcribe sola y la transcripción (un .txt al lado del audio) la lee la
-- tarea programada al preparar la clase siguiente. Videos: todavía no (esperan al abogado).
--
-- El ciclo (ver profe/README.md):
--   1. El profe graba la nota en /profe/ (máximo 5 minutos).
--   2. La función del servidor `clases` la guarda en el bucket privado `clases`, la sube al buzón
--      ("Clase 8 · Nota de voz · 2026-12-21 16h05.webm") y la manda a transcribir.
--   3. La transcripción queda en el buzón ("Clase 8 · Nota de voz (texto) · 2026-12-21 16h05.txt") y
--      aquí, para que el profe la vea en su panel.
--   4. Si Drive o la transcripción fallan, se reintenta cada 15 minutos (sincronizar_todo).
--   5. Cuando todo quedó en Drive, el audio se borra del bucket (ruta = null) para no llenar el espacio.
--
-- Nada de esto guarda nombres en el repositorio. Cómo correrlo: Supabase > SQL Editor > pegar todo >
-- Run. Se puede correr varias veces. Requiere 027 (panel del docente).

create table if not exists public.pd_notas (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int check (numero between 1 and 999),
  duracion_seg int check (duracion_seg between 0 and 900),
  ruta text unique,                                   -- en el bucket `clases`; null cuando ya se borró
  tipo text not null,                                 -- audio/webm, audio/mp4, ...
  nombre_drive text not null,                         -- sin extensión
  drive_id text,                                      -- el audio en el buzón
  transcripcion text,
  texto_drive_id text,                                -- el .txt en el buzón
  error text,
  intentos int not null default 0,
  subida_por uuid references auth.users (id) on delete set null,
  subida_en timestamptz not null default now()
);
create index if not exists pd_notas_estudiante on public.pd_notas (estudiante_id, subida_en desc);
alter table public.pd_notas enable row level security;
revoke all on public.pd_notas from public, anon, authenticated;

-- Todo lo de un niño: igual que en 027, más las notas de voz (las 20 más nuevas).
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
      'notas', coalesce((select json_agg(json_build_object(
          'id', n.id, 'numero', n.numero, 'subida_en', n.subida_en, 'duracion_seg', n.duracion_seg,
          'en_drive', n.drive_id is not null, 'transcripcion', n.transcripcion,
          'texto_en_drive', n.texto_drive_id is not null, 'error', n.error is not null)
          order by n.subida_en desc)
        from (select * from pd_notas n where n.estudiante_id = e.id order by n.subida_en desc limit 20) n), '[]'::json),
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

revoke all on function public.pd_estudiante(uuid) from public, anon;
grant execute on function public.pd_estudiante(uuid) to authenticated;
