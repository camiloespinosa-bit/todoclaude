-- Informes para familias: la página gimnasiodelcerebro.co/informe/ muestra el informe final
-- solo a quien tenga el código familiar. Pegar en Supabase > SQL Editor > Run. Se puede correr varias veces.
-- La tabla está cerrada. En la base solo queda la huella (sha256) del código, nunca el código.
-- Leer un informe pide el código; guardarlo o borrarlo pide el token del profe.
-- El contenido del informe (nombres, frases, cifras) se carga aparte, nunca desde el repositorio público.

create table if not exists public.saga_reports (
  code_sha256 text primary key,
  label text,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  opened_at timestamptz,
  opens int not null default 0
);
alter table public.saga_reports enable row level security;
revoke all on public.saga_reports from anon, authenticated;

create or replace function public.saga_profe_ok(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_token is not null and encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
         = (select v from saga_config where k = 'teacher_token_sha256')
$$;
revoke all on function public.saga_profe_ok(text) from public, anon, authenticated;

-- la familia: devuelve el informe si el código es correcto; si no, null (con una pausa corta para frenar adivinanzas)
create or replace function public.saga_report_get(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare r jsonb; h text;
begin
  if p_code is null or length(trim(p_code)) < 12 or length(p_code) > 80 then perform pg_sleep(0.5); return null; end if;
  h := encode(sha256(convert_to(upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
  update saga_reports set opened_at = now(), opens = opens + 1 where code_sha256 = h returning data into r;
  if r is null then perform pg_sleep(0.5); end if;
  return r;
end $$;

-- el profe: guarda o reemplaza un informe (p_code_sha256 = huella del código ya normalizado) o lo borra
create or replace function public.saga_report_set(p_token text, p_code_sha256 text, p_label text, p_data jsonb, p_delete boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_report_set: not allowed'; end if;
  if p_code_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'saga_report_set: bad code'; end if;
  if p_delete then delete from saga_reports where code_sha256 = p_code_sha256; return; end if;
  insert into saga_reports (code_sha256, label, data) values (p_code_sha256, left(p_label, 60), p_data)
  on conflict (code_sha256) do update set label = excluded.label, data = excluded.data, updated_at = now();
end $$;

-- el profe: lista de informes guardados (sin el contenido)
create or replace function public.saga_reports_list(p_token text)
returns table (label text, updated_at timestamptz, opened_at timestamptz, opens int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not saga_profe_ok(p_token) then raise exception 'saga_reports_list: not allowed'; end if;
  return query select r.label, r.updated_at, r.opened_at, r.opens from saga_reports r order by r.updated_at desc;
end $$;

revoke all on function public.saga_report_get(text) from public;
revoke all on function public.saga_report_set(text, text, text, jsonb, boolean) from public;
revoke all on function public.saga_reports_list(text) from public;
grant execute on function public.saga_report_get(text) to anon, authenticated;
grant execute on function public.saga_report_set(text, text, text, jsonb, boolean) to anon, authenticated;
grant execute on function public.saga_reports_list(text) to anon, authenticated;
