-- 036: Para casa como continuación de cada clase (objetivos, refuerzo y recorrido).
--
-- Pedido por Camilo el 21 dic 2026: que la familia vea, clase por clase, qué se trabajó en clase y
-- qué quedó por reforzar, y que las actividades de la casa refuercen justo lo que faltó. Que se pueda
-- seguir la secuencia de cada objetivo: clase → casa → clase siguiente.
--
-- El ciclo (ver profe/README.md):
--   1. La tarea programada lee la foto del registro (cada objetivo marcado: lo logró / en proceso /
--      aún no) y deja en la subcarpeta "Para casa" del niño un archivo de texto por clase:
--      "Para casa · Clase 7 · Objetivos.txt", con líneas como
--          logrado | Leer sílabas con m
--          proceso | Escribir su nombre sin modelo
--          aun_no  | Reconocer la letra p
--          actividad | Sílabas con p | Reconocer la letra p
--      (la última dice qué objetivo refuerza la actividad "Sílabas con p").
--   2. La función del servidor `clases` lo lee cada 15 minutos y llena casa_objetivos y
--      casa_actividades.objetivo.
--   3. El docente del niño (o administración) corrige en /profe/ lo que el agente leyó mal. Lo que
--      corrige el profe gana: el agente no lo vuelve a pisar, y la función reescribe el archivo en
--      Drive para que la tarea vea la corrección al preparar la clase siguiente.
--   4. La familia lo ve en /familias/ > Para casa (por clase y en "Recorrido").
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 033 (Para casa).

-- ---------- Objetivos de cada clase ----------

create table if not exists public.casa_objetivos (
  id uuid primary key default gen_random_uuid(),
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int not null check (numero between 1 and 999),
  objetivo text not null check (length(objetivo) between 1 and 300),
  estado text not null check (estado in ('logrado', 'proceso', 'aun_no')),
  fuente text not null default 'agente' check (fuente in ('agente', 'profe')),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null,
  unique (estudiante_id, numero, objetivo)
);
create index if not exists casa_objetivos_estudiante on public.casa_objetivos (estudiante_id, numero);
alter table public.casa_objetivos enable row level security;
revoke all on public.casa_objetivos from public, anon, authenticated;

-- Archivos de objetivos ya leídos (para no bajarlos otra vez si no cambiaron).
create table if not exists public.casa_objetivos_archivos (
  drive_id text primary key,
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  numero int not null,
  drive_modificado timestamptz not null
);
alter table public.casa_objetivos_archivos enable row level security;
revoke all on public.casa_objetivos_archivos from public, anon, authenticated;

-- Qué objetivo refuerza cada actividad (texto igual al de casa_objetivos.objetivo).
alter table public.casa_actividades add column if not exists objetivo text;

-- ---------- Familia ----------

-- Igual que en 033, ahora con el objetivo que refuerza cada actividad.
create or replace function public.fam_para_casa(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not casa_puede_ver(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'numero', a.numero, 'tipo', a.tipo, 'titulo', a.titulo,
      'fecha', a.copiado_en, 'hecha', a.hecha_en is not null, 'objetivo', a.objetivo)
      order by a.copiado_en desc, a.titulo)
    from (select * from casa_actividades
           where estudiante_id = p_estudiante and publicada
           order by copiado_en desc limit 200) a), '[]'::json);
end $$;

-- Objetivos trabajados en cada clase y cómo quedaron. Sin notas ni comentarios: solo el estado.
create or replace function public.fam_casa_objetivos(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not casa_puede_ver(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object(
      'numero', o.numero, 'objetivo', o.objetivo, 'estado', o.estado)
      order by o.numero, o.objetivo)
    from casa_objetivos o where o.estudiante_id = p_estudiante), '[]'::json);
end $$;

-- ---------- Docente (y administración) ----------

-- Lo que leyó el agente, para corregirlo. Solo el docente asignado y administración (pd_puede).
create or replace function public.pd_casa_objetivos(p_estudiante uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pd_puede(p_estudiante) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((select json_agg(json_build_object(
      'id', o.id, 'numero', o.numero, 'objetivo', o.objetivo, 'estado', o.estado,
      'fuente', o.fuente, 'actualizado_en', o.actualizado_en)
      order by o.numero desc, o.objetivo)
    from casa_objetivos o where o.estudiante_id = p_estudiante), '[]'::json);
end $$;

create or replace function public.pd_casa_objetivo_estado(p_objetivo uuid, p_estado text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v_est uuid;
begin
  if p_estado not in ('logrado', 'proceso', 'aun_no') then raise exception 'ESTADO_INVALIDO'; end if;
  select estudiante_id into v_est from casa_objetivos where id = p_objetivo;
  if v_est is null or not pd_puede(v_est) then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  update casa_objetivos
     set estado = p_estado, fuente = 'profe', actualizado_en = now(), actualizado_por = auth.uid()
   where id = p_objetivo;
  return json_build_object('ok', true);
end $$;

revoke all on function public.fam_para_casa(uuid) from public, anon;
revoke all on function public.fam_casa_objetivos(uuid) from public, anon;
revoke all on function public.pd_casa_objetivos(uuid) from public, anon;
revoke all on function public.pd_casa_objetivo_estado(uuid, text) from public, anon;
grant execute on function public.fam_para_casa(uuid) to authenticated;
grant execute on function public.fam_casa_objetivos(uuid) to authenticated;
grant execute on function public.pd_casa_objetivos(uuid) to authenticated;
grant execute on function public.pd_casa_objetivo_estado(uuid, text) to authenticated;
