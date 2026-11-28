-- Notas de prueba del profe (modo prueba de los juegos).
-- Pegar en Supabase > SQL Editor > Run. Se puede correr varias veces sin problema.
-- También está incluido al final de saga.sql.
-- Necesita saga_config (de saga.sql): solo quien tenga el token del profe puede escribir notas.
-- Las notas abiertas se pueden leer con la llave pública (saga_notes_open) para que Claude
-- las revise: no escribas datos personales en ellas.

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
