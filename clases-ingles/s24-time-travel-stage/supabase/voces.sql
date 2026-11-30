-- Voces del escenario: lo que cada niño dice en "On Stage", para que el profe lo escuche.
-- Pegar en Supabase > SQL Editor > Run. Se puede correr varias veces sin problema.
-- La tabla está cerrada: los juegos solo pueden AGREGAR una grabación (saga_voice_put);
-- escucharlas, listarlas, guardarlas o borrarlas pide el token del profe.
-- Se borran solas a los 90 días, salvo las marcadas para guardar (keep).
-- Autorización: los padres aceptaron que se graben las voces de sus hijos.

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
