-- Juegos de inglés (Time Travel Saga): base de datos de partidas.
-- Pegar completo en Supabase > SQL Editor > Run. Se puede correr varias veces sin problema.
--
-- Seguridad:
--  * Las tablas quedan cerradas (RLS sin políticas): la llave pública no puede leerlas ni escribirlas.
--  * La página solo puede llamar 3 funciones:
--      saga_save    -> guarda el avance o el resultado de una partida
--      saga_resume  -> devuelve la última partida sin terminar de un niño en una clase (para "Continue")
--      saga_history -> el historial completo, solo con el token del profe (sale de la clave del profe)
--  * No se guardan nombres: el jugador es un número (0 = Jerónimo, 1 = Luciana).

create table if not exists public.saga_runs (
  run_id      text primary key,
  room        text not null,
  game        text not null,
  player      smallint not null,
  status      text not null default 'playing',   -- playing | finished | restarted
  state       jsonb,                              -- avance guardado (para continuar)
  rows        jsonb,                              -- resultados por reto al terminar
  started_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists saga_runs_room_idx on public.saga_runs (room, game, player, updated_at desc);
alter table public.saga_runs enable row level security;

create table if not exists public.saga_config (k text primary key, v text not null);
alter table public.saga_config enable row level security;
-- SHA-256 del token del profe (el token se deriva de la clave con PBKDF2, 250.000 vueltas)
insert into public.saga_config (k, v) values ('teacher_token_sha256', '311384dadec2f57f2cd3f752a1cdc2b7ec16ca4db1334ae8ec86cd9a4cf37250')
  on conflict (k) do update set v = excluded.v;

revoke all on public.saga_runs from anon, authenticated;
revoke all on public.saga_config from anon, authenticated;

create or replace function public.saga_save(
  p_run text, p_room text, p_game text, p_player int,
  p_state jsonb default null, p_status text default 'playing', p_rows jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_run is null or length(p_run) > 40 or length(p_room) not between 4 and 6 or length(p_game) > 12
     or p_player not between 0 and 9 or p_status not in ('playing', 'finished', 'restarted')
     or coalesce(pg_column_size(p_state), 0) > 300000 or coalesce(pg_column_size(p_rows), 0) > 300000 then
    raise exception 'saga_save: bad input';
  end if;
  insert into saga_runs (run_id, room, game, player, status, state, rows)
  values (p_run, upper(p_room), p_game, p_player, p_status, p_state, p_rows)
  on conflict (run_id) do update set
    status = case when saga_runs.status = 'finished' then 'finished' else excluded.status end,
    state = case when excluded.status = 'playing' then coalesce(excluded.state, saga_runs.state) else null end,
    rows = coalesce(excluded.rows, saga_runs.rows),
    updated_at = now()
  where saga_runs.room = excluded.room and saga_runs.game = excluded.game and saga_runs.player = excluded.player;
end $$;

create or replace function public.saga_resume(p_room text, p_game text, p_player int)
returns jsonb language sql stable security definer set search_path = public as $$
  select state from saga_runs
  where room = upper(p_room) and game = p_game and player = p_player
    and status = 'playing' and state is not null and updated_at > now() - interval '30 days'
  order by updated_at desc limit 1
$$;

drop function if exists public.saga_history(text, int);
create or replace function public.saga_history(p_token text, p_days int default 365)
returns table (run_id text, room text, game text, player smallint, status text, rows jsonb,
               place text, started_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is null or encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
       is distinct from (select v from saga_config where k = 'teacher_token_sha256') then
    raise exception 'saga_history: not allowed';
  end if;
  return query
    select r.run_id, r.room, r.game, r.player, r.status, r.rows,
           r.state->>'where', r.started_at, r.updated_at
    from saga_runs r
    where r.updated_at > now() - make_interval(days => greatest(1, least(p_days, 3650)))
    order by r.updated_at desc
    limit 3000;
end $$;

revoke all on function public.saga_save(text, text, text, int, jsonb, text, jsonb) from public;
revoke all on function public.saga_resume(text, text, int) from public;
revoke all on function public.saga_history(text, int) from public;
grant execute on function public.saga_save(text, text, text, int, jsonb, text, jsonb) to anon, authenticated;
grant execute on function public.saga_resume(text, text, int) to anon, authenticated;
grant execute on function public.saga_history(text, int) to anon, authenticated;

-- ---------- Cofre de cristales ("My Look") ----------
-- Un cofre por niño, compartido por todos los juegos: cristales, cosas compradas y su look.
create table if not exists public.saga_players (
  player     smallint primary key,
  crystals   int not null default 0,
  owned      jsonb not null default '[]'::jsonb,
  look       jsonb,
  updated_at timestamptz not null default now()
);
alter table public.saga_players enable row level security;
revoke all on public.saga_players from anon, authenticated;
-- regalo de la primera clase (23 nov 2026): los cristales que recogieron ese día
insert into public.saga_players (player, crystals) values (0, 45), (1, 44) on conflict (player) do nothing;

create or replace function public.saga_wallet(
  p_player int, p_op text default 'get', p_amount int default 0,
  p_item text default null, p_price int default 0, p_look jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w saga_players;
begin
  if p_player not between 0 and 9 then raise exception 'saga_wallet: bad player'; end if;
  insert into saga_players (player) values (p_player) on conflict (player) do nothing;
  select * into w from saga_players where player = p_player for update;
  if p_op = 'earn' then
    if p_amount not between 0 and 200 then raise exception 'saga_wallet: bad amount'; end if;
    update saga_players set crystals = crystals + p_amount, updated_at = now() where player = p_player;
  elsif p_op = 'buy' then
    if p_item is null or length(p_item) > 40 or p_price not between 0 and 500 then raise exception 'saga_wallet: bad item'; end if;
    if not (w.owned ? p_item) then
      if w.crystals < p_price then raise exception 'saga_wallet: not enough crystals'; end if;
      update saga_players set crystals = crystals - p_price, owned = owned || to_jsonb(p_item), updated_at = now()
        where player = p_player;
    end if;
  elsif p_op = 'look' then
    if p_look is null or pg_column_size(p_look) > 4000 then raise exception 'saga_wallet: bad look'; end if;
    update saga_players set look = p_look, updated_at = now() where player = p_player;
  elsif p_op <> 'get' then
    raise exception 'saga_wallet: bad op';
  end if;
  select * into w from saga_players where player = p_player;
  return jsonb_build_object('crystals', w.crystals, 'owned', w.owned, 'look', w.look);
end $$;
revoke all on function public.saga_wallet(int, text, int, text, int, jsonb) from public;
grant execute on function public.saga_wallet(int, text, int, text, int, jsonb) to anon, authenticated;

-- ---------- Notas de prueba del profe (igual que supabase/notas.sql) ----------
create table if not exists public.saga_notes (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  game text not null,
  build text not null default 'live',
  place text,
  note text not null,
  device text,
  done boolean not null default false
);
alter table public.saga_notes enable row level security;
revoke all on public.saga_notes from anon, authenticated;

create or replace function public.saga_profe_ok(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_token is not null and encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
         = (select v from saga_config where k = 'teacher_token_sha256')
$$;
revoke all on function public.saga_profe_ok(text) from public, anon, authenticated;

create or replace function public.saga_note_add(p_token text, p_game text, p_build text, p_place text, p_note text, p_device text)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_note_add: not allowed'; end if;
  if coalesce(length(trim(p_note)), 0) = 0 then raise exception 'saga_note_add: empty'; end if;
  insert into saga_notes (game, build, place, note, device)
  values (left(p_game, 20), left(coalesce(p_build, 'live'), 10), left(p_place, 200), left(p_note, 2000), left(p_device, 200))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.saga_notes(p_token text, p_all boolean default false)
returns table (id bigint, created_at timestamptz, game text, build text, place text, note text, device text, done boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_notes: not allowed'; end if;
  return query select n.id, n.created_at, n.game, n.build, n.place, n.note, n.device, n.done
    from saga_notes n where p_all or not n.done order by n.created_at desc limit 500;
end $$;

create or replace function public.saga_note_done(p_token text, p_id bigint, p_done boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_note_done: not allowed'; end if;
  update saga_notes set done = p_done where id = p_id;
end $$;

-- lectura de las notas abiertas (sin token): para que Claude las lea y corrija
create or replace function public.saga_notes_open()
returns table (id bigint, created_at timestamptz, game text, build text, place text, note text, device text)
language sql stable security definer set search_path = public as $$
  select n.id, n.created_at, n.game, n.build, n.place, n.note, n.device
  from saga_notes n where not n.done order by n.created_at desc limit 200
$$;

revoke all on function public.saga_note_add(text, text, text, text, text, text) from public;
revoke all on function public.saga_notes(text, boolean) from public;
revoke all on function public.saga_note_done(text, bigint, boolean) from public;
revoke all on function public.saga_notes_open() from public;
grant execute on function public.saga_note_add(text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.saga_notes(text, boolean) to anon, authenticated;
grant execute on function public.saga_note_done(text, bigint, boolean) to anon, authenticated;
grant execute on function public.saga_notes_open() to anon, authenticated;

-- ---------- Motor de repaso (igual que supabase/repaso.sql) ----------
create table if not exists public.saga_review (
  player     smallint not null,
  item       text not null,              -- juego + huella del texto de la frase
  game       text not null,
  topic      text not null,              -- nombre corto del reto (ej. "because / so")
  quest      text,                       -- nombre del reto
  box        smallint not null default 0,
  seen       int not null default 0,     -- primeras respuestas registradas
  wrong      int not null default 0,     -- primeras respuestas equivocadas
  last_at    timestamptz not null default now(),
  due_at     timestamptz not null default now(),
  payload    jsonb,                      -- lo necesario para volver a preguntarla en el repaso
  primary key (player, item)
);
create index if not exists saga_review_player_idx on public.saga_review (player, due_at);
alter table public.saga_review enable row level security;
revoke all on public.saga_review from anon, authenticated;

create or replace function public.saga_review_put(p_player int, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if p_player not between 0 and 9 or jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_array_length(p_rows) > 100 or pg_column_size(p_rows) > 200000 then
    raise exception 'saga_review_put: bad input';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    if coalesce(length(r->>'id'), 0) not between 3 and 60 or coalesce(length(r->>'g'), 0) not between 1 and 12
       or coalesce((r->>'b')::int, -1) not between 0 and 5 then
      continue; -- a bad row is skipped, the rest is saved
    end if;
    insert into saga_review as s (player, item, game, topic, quest, box, seen, wrong, last_at, due_at, payload)
    values (
      p_player, r->>'id', r->>'g', left(coalesce(r->>'t', ''), 60), left(r->>'q', 80), (r->>'b')::int, 1,
      case when (r->>'ok')::boolean then 0 else 1 end,
      to_timestamp(coalesce((r->>'at')::double precision, extract(epoch from now()) * 1000) / 1000),
      to_timestamp(coalesce((r->>'due')::double precision, extract(epoch from now()) * 1000) / 1000),
      case when jsonb_typeof(r->'it') = 'object' and pg_column_size(r->'it') < 4000 then r->'it' end
    )
    on conflict (player, item) do update set
      game = excluded.game, topic = excluded.topic, quest = coalesce(excluded.quest, s.quest),
      box = excluded.box, seen = s.seen + 1, wrong = s.wrong + excluded.wrong,
      last_at = greatest(s.last_at, excluded.last_at), due_at = excluded.due_at,
      payload = coalesce(excluded.payload, s.payload);
  end loop;
end $$;

create or replace function public.saga_review_get(p_player int)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', item, 'g', game, 't', topic, 'q', quest, 'b', box, 'n', seen, 'w', wrong,
    'last', (extract(epoch from last_at) * 1000)::bigint, 'due', (extract(epoch from due_at) * 1000)::bigint,
    'it', payload)), '[]'::jsonb)
  from saga_review where player = p_player and p_player between 0 and 9
$$;

create or replace function public.saga_review_items(p_token text)
returns table (player smallint, item text, game text, topic text, quest text, box smallint, seen int, wrong int,
               last_at timestamptz, due_at timestamptz, sentence text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_review_items: not allowed'; end if;
  return query select r.player, r.item, r.game, r.topic, r.quest, r.box, r.seen, r.wrong, r.last_at, r.due_at,
                      r.payload->>'s'
    from saga_review r order by r.player, r.game, r.topic limit 5000;
end $$;

revoke all on function public.saga_review_put(int, jsonb) from public;
revoke all on function public.saga_review_get(int) from public;
revoke all on function public.saga_review_items(text) from public;
grant execute on function public.saga_review_put(int, jsonb) to anon, authenticated;
grant execute on function public.saga_review_get(int) to anon, authenticated;
grant execute on function public.saga_review_items(text) to anon, authenticated;

-- ---------- Voces del escenario (igual que supabase/voces.sql) ----------
create table if not exists public.saga_voices (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  room text,
  game text not null,
  player smallint not null,
  run_id text,
  wi int,
  world text,
  secs int,
  mime text not null,
  data text not null,         -- audio en base64
  test boolean not null default false,
  keep boolean not null default false
);
create index if not exists saga_voices_created_idx on public.saga_voices (created_at desc);
alter table public.saga_voices enable row level security;
revoke all on public.saga_voices from anon, authenticated;

create or replace function public.saga_profe_ok(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_token is not null and encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
         = (select v from saga_config where k = 'teacher_token_sha256')
$$;
revoke all on function public.saga_profe_ok(text) from public, anon, authenticated;

create or replace function public.saga_voice_put(p_room text, p_game text, p_player int, p_run text, p_wi int, p_world text,
                                                 p_secs int, p_mime text, p_data text, p_test boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  if p_player not in (0, 1) then raise exception 'saga_voice_put: bad player'; end if;
  if p_mime is null or p_mime not like 'audio/%' then raise exception 'saga_voice_put: bad type'; end if;
  if p_data is null or length(p_data) < 100 or length(p_data) > 6000000 then raise exception 'saga_voice_put: bad size'; end if;
  delete from saga_voices where created_at < now() - interval '90 days' and not keep;
  insert into saga_voices (room, game, player, run_id, wi, world, secs, mime, data, test)
  values (left(p_room, 12), left(p_game, 20), p_player, left(p_run, 60), p_wi, left(p_world, 60),
          least(greatest(coalesce(p_secs, 0), 0), 900), left(p_mime, 60), p_data, coalesce(p_test, false))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.saga_voices(p_token text)
returns table (id bigint, created_at timestamptz, room text, game text, player smallint, world text, secs int, kb int, test boolean, keep boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_voices: not allowed'; end if;
  return query select v.id, v.created_at, v.room, v.game, v.player, v.world, v.secs, (length(v.data) * 3 / 4 / 1024)::int, v.test, v.keep
    from saga_voices v order by v.created_at desc limit 500;
end $$;

create or replace function public.saga_voice_get(p_token text, p_id bigint)
returns table (mime text, data text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_voice_get: not allowed'; end if;
  return query select v.mime, v.data from saga_voices v where v.id = p_id;
end $$;

create or replace function public.saga_voice_set(p_token text, p_id bigint, p_keep boolean default null, p_delete boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_voice_set: not allowed'; end if;
  if p_delete then delete from saga_voices where id = p_id;
  elsif p_keep is not null then update saga_voices set keep = p_keep where id = p_id;
  end if;
end $$;

revoke all on function public.saga_voice_put(text, text, int, text, int, text, int, text, text, boolean) from public;
revoke all on function public.saga_voices(text) from public;
revoke all on function public.saga_voice_get(text, bigint) from public;
revoke all on function public.saga_voice_set(text, bigint, boolean, boolean) from public;
grant execute on function public.saga_voice_put(text, text, int, text, int, text, int, text, text, boolean) to anon, authenticated;
grant execute on function public.saga_voices(text) to anon, authenticated;
grant execute on function public.saga_voice_get(text, bigint) to anon, authenticated;
grant execute on function public.saga_voice_set(text, bigint, boolean, boolean) to anon, authenticated;

-- ---------- Mensajes escritos (igual que supabase/mensajes.sql) ----------
create table if not exists public.saga_msgs (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  room text,
  game text not null,
  player smallint not null,
  wi int,
  world text,
  body text not null,
  test boolean not null default false,
  note text
);
create index if not exists saga_msgs_created_idx on public.saga_msgs (created_at desc);
alter table public.saga_msgs enable row level security;
revoke all on public.saga_msgs from anon, authenticated;

create or replace function public.saga_profe_ok(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_token is not null and encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
         = (select v from saga_config where k = 'teacher_token_sha256')
$$;
revoke all on function public.saga_profe_ok(text) from public, anon, authenticated;

create or replace function public.saga_msg_put(p_room text, p_game text, p_player int, p_wi int, p_world text, p_body text, p_test boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint;
begin
  if p_player not in (0, 1) then raise exception 'saga_msg_put: bad player'; end if;
  if coalesce(length(trim(p_body)), 0) = 0 or length(p_body) > 200 then raise exception 'saga_msg_put: bad text'; end if;
  insert into saga_msgs (room, game, player, wi, world, body, test)
  values (left(p_room, 12), left(p_game, 20), p_player, p_wi, left(p_world, 60), trim(p_body), coalesce(p_test, false))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.saga_msgs(p_token text, p_days int default 365)
returns table (id bigint, created_at timestamptz, room text, game text, player smallint, world text, body text, test boolean, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_msgs: not allowed'; end if;
  return query select m.id, m.created_at, m.room, m.game, m.player, m.world, m.body, m.test, m.note
    from saga_msgs m where m.created_at > now() - make_interval(days => greatest(1, least(p_days, 3650)))
    order by m.created_at desc limit 2000;
end $$;

create or replace function public.saga_msg_set(p_token text, p_id bigint, p_note text default null, p_delete boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_msg_set: not allowed'; end if;
  if p_delete then delete from saga_msgs where id = p_id;
  else update saga_msgs set note = nullif(left(trim(coalesce(p_note, '')), 500), '') where id = p_id;
  end if;
end $$;

revoke all on function public.saga_msg_put(text, text, int, int, text, text, boolean) from public;
revoke all on function public.saga_msgs(text, int) from public;
revoke all on function public.saga_msg_set(text, bigint, text, boolean) from public;
grant execute on function public.saga_msg_put(text, text, int, int, text, text, boolean) to anon, authenticated;
grant execute on function public.saga_msgs(text, int) to anon, authenticated;
grant execute on function public.saga_msg_set(text, bigint, text, boolean) to anon, authenticated;
