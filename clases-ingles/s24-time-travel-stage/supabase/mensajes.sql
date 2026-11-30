-- Mensajes escritos: lo que cada niño escribe en el juego (💬), para ver su avance gramatical.
-- Pegar en Supabase > SQL Editor > Run. Se puede correr varias veces sin problema.
-- La tabla está cerrada: los juegos solo AGREGAN mensajes (saga_msg_put); verlos, corregirlos
-- (nota del profe) o borrarlos pide el token del profe. Las correcciones son solo para el profe y el informe.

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
