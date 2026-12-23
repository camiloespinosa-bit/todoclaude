-- 046: Diagnóstico de oído gratis (Nivel 0 del programa de adultos), 23 dic 2026.
--
-- Qué es: la puerta de entrada del programa de adultos. La persona entra con Google o con un enlace a
-- su correo, autoriza el uso de sus datos y de su voz, y hace 3 partes en /diagnostico/:
--   1. Dictado: 10 frases, máximo 3 escuchas, escribe lo que suena.
--   2. Pares: 20 pares, ¿suenan igual o diferente?
--   3. Lectura: lee 10 frases en voz alta; la califica una IA (Azure, función `diagnostico`).
-- Al final ve su "mapa de oído" (resultado guardado para compararlo al terminar el Nivel 0).
--
-- Reglas (decididas con Camilo el 23 dic 2026):
-- - Quien hace el diagnóstico NO es estudiante: no se le crea fila en `cuentas` ni ficha en
--   `estudiantes`, así que no sale en /admin/ ni en las listas. Solo ve su propio diagnóstico.
-- - Cerrado al público hasta que un abogado revise el texto de la autorización. Mientras
--   `diag_config.abierto` sea false, solo lo pueden hacer cuentas de administración o docentes
--   (para probarlo). Para abrirlo: update public.diag_config set abierto = true;
-- - Las frases y la clave de respuestas NO viven en este repositorio (es público): se cargan aparte
--   con el archivo del repositorio privado (gimnasio-cerebro-privado, diagnostico/items.sql).
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Después: cargar items.sql del repositorio privado y desplegar la función `diagnostico`
-- (ver diagnostico/README.md).

-- ---------- Tablas ----------

create table if not exists public.diag_config (
  id int primary key default 1 check (id = 1),
  abierto boolean not null default false,
  version_autorizacion text not null default 'diag-2026-12-borrador'
);
insert into public.diag_config (id) values (1) on conflict (id) do nothing;

-- Ítems de la prueba. parte: dictado | pares | lectura.
-- dictado: texto = la frase.  pares: texto = "palabra1|palabra2" (lo que suena), igual = respuesta.
-- lectura: texto = la frase que se lee.  area: vocales | consonantes | finales (solo pares).
create table if not exists public.diag_items (
  id serial primary key,
  parte text not null check (parte in ('dictado', 'pares', 'lectura')),
  orden int not null check (orden between 1 and 40),
  audio text check (audio ~ '^[a-z0-9-]{1,40}\.mp3$'),
  texto text not null check (length(texto) between 1 and 200),
  igual boolean,
  area text check (area in ('vocales', 'consonantes', 'finales')),
  unique (parte, orden)
);

create table if not exists public.diag_intentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null default 'entrada' check (tipo in ('entrada', 'salida')),
  nombre text not null check (length(nombre) between 2 and 60),
  autorizacion_version text not null,
  autorizado_en timestamptz not null default now(),
  creado_en timestamptz not null default now(),
  terminado_en timestamptz,
  resultado jsonb
);
create index if not exists diag_intentos_user on public.diag_intentos (user_id, creado_en desc);

create table if not exists public.diag_respuestas (
  intento_id uuid not null references public.diag_intentos (id) on delete cascade,
  item_id int not null references public.diag_items (id) on delete cascade,
  texto text check (length(texto) <= 300),          -- dictado
  igual boolean,                                    -- pares
  palabras jsonb,                                   -- lectura: [{"w": "very", "acc": 54.0, "err": "Mispronunciation"}]
  puntaje numeric,                                  -- lectura: AccuracyScore de la frase (0-100)
  respondido_en timestamptz not null default now(),
  primary key (intento_id, item_id)
);

alter table public.diag_config enable row level security;
alter table public.diag_items enable row level security;
alter table public.diag_intentos enable row level security;
alter table public.diag_respuestas enable row level security;
revoke all on public.diag_config from public, anon, authenticated;
revoke all on public.diag_items from public, anon, authenticated;
revoke all on public.diag_intentos from public, anon, authenticated;
revoke all on public.diag_respuestas from public, anon, authenticated;

-- Grabaciones de la lectura (privadas). Sirven para el piloto: comparar lo que dice la IA con el oído
-- del docente. Solo las lee la función del servidor.
insert into storage.buckets (id, name, public) values ('diagnostico', 'diagnostico', false)
on conflict (id) do nothing;

-- ---------- Ayudas ----------

create or replace function public.diag_puede()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    (select abierto from diag_config where id = 1)
    or coalesce(cuenta_rol() in ('admin', 'docente'), false));
$$;

-- Palabras de un texto: minúsculas, sin signos (deja el apóstrofo: I'm, don't).
create or replace function public.diag_palabras(p text)
returns text[] language sql immutable as $$
  select coalesce(array_remove(regexp_split_to_array(
    trim(regexp_replace(lower(replace(coalesce(p, ''), '’', '''')), '[^a-z0-9'' ]+', ' ', 'g')), '\s+'), ''), '{}');
$$;

-- Cuántas palabras de la frase escribió (cada palabra escrita cuenta una sola vez).
create or replace function public.diag_aciertos(p_ref text, p_resp text)
returns int language plpgsql immutable as $$
declare
  r text[] := diag_palabras(p_ref);
  a text[] := diag_palabras(p_resp);
  w text; i int; n int := 0;
begin
  foreach w in array r loop
    i := array_position(a, w);
    if i is not null then
      n := n + 1;
      a := a[1:i-1] || a[i+1:];
    end if;
  end loop;
  return n;
end $$;

-- ---------- Funciones que llama la página ----------

-- Estado al abrir la página: si puede hacerlo y su último intento.
create or replace function public.diag_estado()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sesion', auth.uid() is not null,
    'puede', diag_puede(),
    'version', (select version_autorizacion from diag_config where id = 1),
    'intento', (select jsonb_build_object('id', i.id, 'terminado', i.terminado_en is not null, 'resultado', i.resultado,
                                          'nombre', i.nombre)
                from diag_intentos i where i.user_id = auth.uid() order by i.creado_en desc limit 1));
$$;

-- Empezar (o retomar) el diagnóstico de entrada. Devuelve los ítems SIN respuestas.
create or replace function public.diag_empezar(p_nombre text, p_acepta boolean, p_version text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not diag_puede() then raise exception 'NO_AUTORIZADO'; end if;
  if not coalesce(p_acepta, false) then raise exception 'SIN_AUTORIZACION'; end if;
  if p_version is distinct from (select version_autorizacion from diag_config where id = 1) then
    raise exception 'VERSION_INVALIDA';
  end if;
  if length(trim(coalesce(p_nombre, ''))) not between 2 and 60 then raise exception 'NOMBRE_INVALIDO'; end if;
  if (select count(*) from diag_items) = 0 then raise exception 'SIN_ITEMS'; end if;

  select id into v_id from diag_intentos where user_id = auth.uid() and tipo = 'entrada' order by creado_en desc limit 1;
  if v_id is null then
    insert into diag_intentos (user_id, nombre, autorizacion_version)
    values (auth.uid(), trim(p_nombre), p_version) returning id into v_id;
  end if;

  return jsonb_build_object(
    'intento', v_id,
    'terminado', (select terminado_en is not null from diag_intentos where id = v_id),
    'items', (select jsonb_agg(jsonb_build_object(
                'id', it.id, 'parte', it.parte, 'orden', it.orden, 'audio', it.audio,
                'texto', case when it.parte = 'lectura' then it.texto end,
                'hecho', exists (select 1 from diag_respuestas r where r.intento_id = v_id and r.item_id = it.id))
              order by it.parte, it.orden) from diag_items it));
end $$;

create or replace function public.diag_responder(p_intento uuid, p_item int, p_texto text default null, p_igual boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_parte text;
begin
  if not exists (select 1 from diag_intentos where id = p_intento and user_id = auth.uid() and terminado_en is null) then
    raise exception 'NO_AUTORIZADO';
  end if;
  select parte into v_parte from diag_items where id = p_item;
  if v_parte = 'dictado' then
    insert into diag_respuestas (intento_id, item_id, texto) values (p_intento, p_item, left(coalesce(p_texto, ''), 300))
    on conflict (intento_id, item_id) do update set texto = excluded.texto, respondido_en = now();
  elsif v_parte = 'pares' and p_igual is not null then
    insert into diag_respuestas (intento_id, item_id, igual) values (p_intento, p_item, p_igual)
    on conflict (intento_id, item_id) do nothing;   -- una sola respuesta por par
  else
    raise exception 'DATOS_INVALIDOS';
  end if;
end $$;

-- La función del servidor `diagnostico` guarda aquí lo que dijo la IA (solo con la llave secreta).
create or replace function public.diag_guardar_lectura(p_intento uuid, p_item int, p_palabras jsonb, p_puntaje numeric)
returns void language sql security definer set search_path = public as $$
  insert into diag_respuestas (intento_id, item_id, palabras, puntaje) values (p_intento, p_item, p_palabras, p_puntaje)
  on conflict (intento_id, item_id) do update set palabras = excluded.palabras, puntaje = excluded.puntaje, respondido_en = now();
$$;
revoke all on function public.diag_guardar_lectura(uuid, int, jsonb, numeric) from public, anon, authenticated;

-- Terminar: calcula el mapa de oído y lo guarda.
create or replace function public.diag_terminar(p_intento uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not exists (select 1 from diag_intentos where id = p_intento and user_id = auth.uid()) then
    raise exception 'NO_AUTORIZADO';
  end if;
  if (select terminado_en from diag_intentos where id = p_intento) is not null then
    return (select resultado from diag_intentos where id = p_intento);
  end if;

  with dic as (
    select it.texto ref, r.texto resp,
           array_length(diag_palabras(it.texto), 1) total,
           diag_aciertos(it.texto, r.texto) ok
    from diag_items it left join diag_respuestas r on r.item_id = it.id and r.intento_id = p_intento
    where it.parte = 'dictado'),
  par as (
    select it.area, count(*) total, count(*) filter (where r.igual = it.igual) ok
    from diag_items it left join diag_respuestas r on r.item_id = it.id and r.intento_id = p_intento
    where it.parte = 'pares' group by it.area),
  lec as (
    select it.orden, it.texto, r.palabras
    from diag_items it left join diag_respuestas r on r.item_id = it.id and r.intento_id = p_intento
    where it.parte = 'lectura'),
  lec_pal as (
    select l.orden, p.ord, p.w ->> 'w' w, (p.w ->> 'acc')::numeric acc, p.w ->> 'err' err
    from lec l cross join lateral jsonb_array_elements(coalesce(l.palabras, '[]'::jsonb)) with ordinality p(w, ord))
  select jsonb_build_object(
    'dictado', jsonb_build_object('ok', (select coalesce(sum(ok), 0) from dic), 'total', (select coalesce(sum(total), 0) from dic),
                                  'frases_completas', (select count(*) from dic where ok = total), 'frases', (select count(*) from dic)),
    'pares', jsonb_build_object('ok', (select coalesce(sum(ok), 0) from par), 'total', (select coalesce(sum(total), 0) from par),
                                'areas', (select jsonb_object_agg(area, jsonb_build_object('ok', ok, 'total', total)) from par)),
    'lectura', jsonb_build_object(
      -- Palabras de la frase que la IA reconoció sin error (las que no leyó cuentan como no entendidas).
      'ok', (select count(*) from lec_pal where err = 'None' and coalesce(acc, 0) >= 60),
      'total', (select coalesce(sum(array_length(diag_palabras(texto), 1)), 0) from lec),
      'frases_leidas', (select count(*) from lec where palabras is not null),
      'costaron', (select coalesce(jsonb_agg(jsonb_build_object('frase', orden, 'palabra', w) order by orden, ord), '[]'::jsonb)
                   from (select * from lec_pal where err in ('Mispronunciation', 'Omission') or (err = 'None' and coalesce(acc, 0) < 60)
                         order by orden, ord limit 12) x),
      'frases', (select jsonb_agg(texto order by orden) from lec)))
  into v;

  update diag_intentos set terminado_en = now(), resultado = v where id = p_intento;
  return v;
end $$;

revoke all on function public.diag_estado() from public, anon;
revoke all on function public.diag_empezar(text, boolean, text) from public, anon;
revoke all on function public.diag_responder(uuid, int, text, boolean) from public, anon;
revoke all on function public.diag_terminar(uuid) from public, anon;
grant execute on function public.diag_estado() to authenticated;
grant execute on function public.diag_empezar(text, boolean, text) to authenticated;
grant execute on function public.diag_responder(uuid, int, text, boolean) to authenticated;
grant execute on function public.diag_terminar(uuid) to authenticated;
