-- Motor de repaso (repetición espaciada) de los juegos de inglés.
-- Pegar completo en Supabase > SQL Editor > Run. Se puede correr varias veces sin problema.
-- Necesita saga.sql (usa saga_config y saga_profe_ok). También está al final de saga.sql.
--
-- Qué guarda: por cada niño y cada frase de los retos Stones y Zones, su caja de repaso (0 a 5),
-- cuántas veces la vio, cuántas veces falló la primera respuesta, cuándo la vio y cuándo vuelve.
-- No se guardan nombres: el jugador es un número (0 = Jerónimo, 1 = Luciana).
--
-- Funciones:
--   saga_review_put   -> el juego manda las primeras respuestas (en lotes)
--   saga_review_get   -> el juego trae la copia de un niño (para jugar en otro dispositivo)
--   saga_review_items -> el panel del profe lee todas las frases (solo con el token del profe)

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
