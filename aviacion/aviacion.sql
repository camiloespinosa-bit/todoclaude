-- Aviation English (gimnasiodelcerebro.co/aviacion/): códigos de estudiante y resultados de los exámenes.
-- Pegar completo en Supabase > SQL Editor > Run. Se puede correr varias veces sin problema.
-- Va en el mismo proyecto que los juegos (saga.sql) y usa el mismo token del profe (tabla saga_config).
-- Si saga.sql todavía no se ha corrido, este archivo crea saga_config con el mismo hash.
--
-- Seguridad:
--  * Las tablas quedan cerradas (RLS sin políticas): la llave pública no puede leerlas ni escribirlas.
--  * El estudiante solo puede llamar funciones con SU código (8 caracteres al azar que crea el profe).
--    Con un código inventado no se guarda ni se lee nada.
--  * El panel del profe necesita el token que sale de la clave del profe.
--  * No se guardan nombres: el estudiante es un código. El nombre que el profe le pone al código
--    queda solo en el dispositivo del profe.

create table if not exists public.saga_config (k text primary key, v text not null);
alter table public.saga_config enable row level security;
insert into public.saga_config (k, v) values ('teacher_token_sha256', 'db30301db1112927662d89b0b82de60cf44bd8d613057cb7640f050b8c4ea34c')
  on conflict (k) do nothing;
revoke all on public.saga_config from anon, authenticated;

create table if not exists public.avi_students (
  code        text primary key,                       -- 8 caracteres, A-Z sin I/O y 2-9
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.avi_students enable row level security;
revoke all on public.avi_students from anon, authenticated;

-- avance de cada unidad (para seguir desde otro celular)
create table if not exists public.avi_state (
  code        text not null references public.avi_students(code) on delete cascade,
  unit        smallint not null,
  state       jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (code, unit)
);
alter table public.avi_state enable row level security;
revoke all on public.avi_state from anon, authenticated;

-- cada vez que el estudiante revisa una sección queda una fila (historial de intentos)
create table if not exists public.avi_results (
  id          text primary key,                       -- lo genera la página (permite reintentar sin duplicar)
  code        text not null references public.avi_students(code) on delete cascade,
  unit        smallint not null,
  section     text not null,
  got         smallint not null,
  total       smallint not null,
  detail      jsonb not null,                         -- [{q, got, want, ok}] por punto
  created_at  timestamptz not null default now()
);
create index if not exists avi_results_code_idx on public.avi_results (code, unit, created_at);
alter table public.avi_results enable row level security;
revoke all on public.avi_results from anon, authenticated;

create or replace function public.avi_profe_ok(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_token is not null and encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
         = (select v from saga_config where k = 'teacher_token_sha256')
$$;
revoke all on function public.avi_profe_ok(text) from public, anon, authenticated;

create or replace function public.avi_code_ok(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from avi_students s where s.code = upper(p_code) and s.active)
$$;
revoke all on function public.avi_code_ok(text) from public, anon, authenticated;

-- ---------- estudiante ----------
create or replace function public.avi_join(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select avi_code_ok(p_code)
$$;

create or replace function public.avi_put_state(p_code text, p_unit int, p_state jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not avi_code_ok(p_code) then raise exception 'avi_put_state: not allowed'; end if;
  if p_unit not between 1 and 30 or p_state is null or pg_column_size(p_state) > 200000 then
    raise exception 'avi_put_state: bad input';
  end if;
  insert into avi_state (code, unit, state) values (upper(p_code), p_unit, p_state)
  on conflict (code, unit) do update set state = excluded.state, updated_at = now();
end $$;

create or replace function public.avi_get_state(p_code text, p_unit int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not avi_code_ok(p_code) then raise exception 'avi_get_state: not allowed'; end if;
  return (select state from avi_state where code = upper(p_code) and unit = p_unit);
end $$;

create or replace function public.avi_check(
  p_id text, p_code text, p_unit int, p_section text, p_got int, p_total int, p_detail jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not avi_code_ok(p_code) then raise exception 'avi_check: not allowed'; end if;
  if p_id is null or length(p_id) > 60 or p_unit not between 1 and 30 or p_section !~ '^[a-z]{1,2}$'
     or p_total not between 1 and 200 or p_got not between 0 and p_total
     or p_detail is null or pg_column_size(p_detail) > 60000 then
    raise exception 'avi_check: bad input';
  end if;
  insert into avi_results (id, code, unit, section, got, total, detail)
  values (p_id, upper(p_code), p_unit, p_section, p_got, p_total, p_detail)
  on conflict (id) do nothing;
end $$;

-- ---------- profe ----------
create or replace function public.avi_new_student(p_token text, p_code text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not avi_profe_ok(p_token) then raise exception 'avi_new_student: not allowed'; end if;
  if p_code !~ '^[A-HJ-NP-Z2-9]{8}$' then raise exception 'avi_new_student: bad code'; end if;
  insert into avi_students (code) values (p_code) on conflict (code) do nothing;
end $$;

create or replace function public.avi_set_student(p_token text, p_code text, p_op text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not avi_profe_ok(p_token) then raise exception 'avi_set_student: not allowed'; end if;
  if p_op = 'pause' then update avi_students set active = false where code = p_code;
  elsif p_op = 'resume' then update avi_students set active = true where code = p_code;
  elsif p_op = 'delete' then delete from avi_students where code = p_code;   -- borra también su avance y resultados
  else raise exception 'avi_set_student: bad op'; end if;
end $$;

create or replace function public.avi_list(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not avi_profe_ok(p_token) then raise exception 'avi_list: not allowed'; end if;
  return jsonb_build_object(
    'students', coalesce((select jsonb_agg(jsonb_build_object('code', s.code, 'active', s.active, 'created_at', s.created_at) order by s.created_at desc) from avi_students s), '[]'::jsonb),
    'results',  coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'code', r.code, 'unit', r.unit, 'section', r.section, 'got', r.got, 'total', r.total, 'detail', r.detail, 'at', r.created_at) order by r.created_at)
                          from (select * from avi_results order by created_at desc limit 5000) r), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(jsonb_build_object('code', a.code, 'unit', a.unit, 'at', a.updated_at)) from avi_state a), '[]'::jsonb)
  );
end $$;

-- ---------- profe: ver en vivo (avance sin revisar de un estudiante) ----------
create or replace function public.avi_watch(p_token text, p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not avi_profe_ok(p_token) then raise exception 'avi_watch: not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('unit', a.unit, 'state', a.state, 'at', a.updated_at) order by a.unit)
                   from avi_state a where a.code = upper(p_code)), '[]'::jsonb);
end $$;
revoke all on function public.avi_watch(text, text) from public;
grant execute on function public.avi_watch(text, text) to anon, authenticated;

revoke all on function public.avi_join(text) from public;
revoke all on function public.avi_put_state(text, int, jsonb) from public;
revoke all on function public.avi_get_state(text, int) from public;
revoke all on function public.avi_check(text, text, int, text, int, int, jsonb) from public;
revoke all on function public.avi_new_student(text, text) from public;
revoke all on function public.avi_set_student(text, text, text) from public;
revoke all on function public.avi_list(text) from public;
grant execute on function public.avi_join(text) to anon, authenticated;
grant execute on function public.avi_put_state(text, int, jsonb) to anon, authenticated;
grant execute on function public.avi_get_state(text, int) to anon, authenticated;
grant execute on function public.avi_check(text, text, int, text, int, int, jsonb) to anon, authenticated;
grant execute on function public.avi_new_student(text, text) to anon, authenticated;
grant execute on function public.avi_set_student(text, text, text) to anon, authenticated;
grant execute on function public.avi_list(text) to anon, authenticated;
