-- 044: Dos ajustes después de activar 043 (22 dic 2026, pedidos por administración).
--
-- 1. Recordar el contacto al unir a mano. Si alguien reserva con un correo o un celular que no son
--    los de la cuenta de la familia, 043 no puede saber de quién es. Cuando administración une esa
--    reserva a mano ("Unir con ficha…" o "Es de …"), la base recuerda ese correo y ese celular para
--    esa ficha (tabla reserva_contactos) y une sola las demás reservas pendientes con el mismo
--    contacto. Las próximas reservas con ese contacto se unen solas. Si se suelta la reserva (sin
--    ficha), se olvida ese contacto para esa ficha. Al correr este archivo se recuerdan también los
--    contactos de las reservas que ya están unidas a una ficha.
--
-- 2. La clase toma sola al profe del niño. Cuando una clase (sesión) sin docente tiene niños con
--    ficha, y entre todos tienen un solo profe asignado (pd_docente_estudiantes, cuenta activa), la
--    clase queda con ese profe. Si hay duda (un niño con dos profes, o niños con profes distintos en
--    la misma clase) o nadie tiene ficha (adultos), sigue "Sin docente" y se elige a mano.
--    Nunca se cambia un docente ya puesto, ni una clase en la que administración eligió a mano
--    (también si eligió "Sin docente"): adm_sesion_docente marca sesiones.docente_manual.
--    Se revisa al unir una reserva con su ficha y al asignarle profe a un niño. Al correr este
--    archivo se llenan las clases de hoy en adelante.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 043. No hay funciones que desplegar.

-- ---------- 1. Contactos recordados ----------

create table if not exists public.reserva_contactos (
  estudiante_id uuid not null references public.estudiantes (id) on delete cascade,
  tipo text not null check (tipo in ('correo', 'celular')),
  valor text not null check (length(valor) between 5 and 200),     -- correo en minúsculas o 10 dígitos
  creado_por uuid references auth.users (id) on delete set null,
  creado_en timestamptz not null default now(),
  primary key (estudiante_id, tipo, valor)
);
create index if not exists reserva_contactos_valor on public.reserva_contactos (tipo, valor);
alter table public.reserva_contactos enable row level security;
revoke all on public.reserva_contactos from public, anon, authenticated;

-- Las reservas que ya están unidas a una ficha (a mano o por 043) dejan su correo y su celular
-- recordados, para que las próximas con ese contacto se unan solas. Las de la app de familias no
-- hacen falta: ya traen el correo de la cuenta.
insert into reserva_contactos (estudiante_id, tipo, valor)
select distinct r.estudiante_id, 'correo', lower(btrim(r.correo))
  from reservas r join estudiantes e on e.id = r.estudiante_id
 where r.estado = 'activa' and coalesce(r.politica_version, '') <> 'app-familias' and length(btrim(r.correo)) >= 5
on conflict do nothing;
insert into reserva_contactos (estudiante_id, tipo, valor)
select distinct r.estudiante_id, 'celular', solo_10_digitos(r.telefono)
  from reservas r join estudiantes e on e.id = r.estudiante_id
 where r.estado = 'activa' and coalesce(r.politica_version, '') <> 'app-familias'
   and length(coalesce(solo_10_digitos(r.telefono), '')) = 10
on conflict do nothing;

-- Misma idea que en 043, sumando los contactos recordados. Fichas activas que pueden ser de la reserva.
create or replace function public.reserva_candidatas(p_correo text, p_telefono text)
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare
  v uuid[];
  v_correo text := lower(btrim(coalesce(p_correo, '')));
  v_cel text := solo_10_digitos(p_telefono);
begin
  if v_cel is not null and length(v_cel) < 10 then v_cel := null; end if;

  -- Correo de la cuenta de la familia, o correo / celular recordados al unir a mano.
  select coalesce(array_agg(distinct x.id), '{}') into v from (
    select e.id
      from auth.users u
      join cuentas c on c.user_id = u.id and c.activa and c.rol = 'familia'
      join cuenta_estudiantes ce on ce.user_id = c.user_id
      join estudiantes e on e.id = ce.estudiante_id and e.activo and not e.es_prueba
     where v_correo <> '' and lower(btrim(u.email)) = v_correo
    union
    select e.id
      from reserva_contactos rc join estudiantes e on e.id = rc.estudiante_id and e.activo and not e.es_prueba
     where (rc.tipo = 'correo' and rc.valor = v_correo) or (rc.tipo = 'celular' and rc.valor = v_cel)
  ) x;
  if cardinality(v) > 0 then return v; end if;

  -- Si no, el celular que la familia dejó en su registro.
  if v_cel is null then return '{}'; end if;
  select coalesce(array_agg(distinct e.id), '{}') into v
    from familia_datos f
    join cuentas c on c.user_id = f.user_id and c.activa and c.rol = 'familia'
    join cuenta_estudiantes ce on ce.user_id = c.user_id
    join estudiantes e on e.id = ce.estudiante_id and e.activo and not e.es_prueba
   where solo_10_digitos(f.celular) = v_cel;
  return v;
end $$;

-- Igual que en 024, y además recuerda (o olvida) el contacto y une las demás pendientes.
create or replace function public.adm_reserva_estudiante(p_reserva uuid, p_estudiante uuid, p_iguales boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_r reservas; v_n integer; v_mas integer := 0; v_cel text;
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into v_r from reservas where id = p_reserva;
  if v_r.id is null then raise exception 'RESERVA_NO_EXISTE'; end if;
  if p_estudiante is not null and not exists (select 1 from estudiantes where id = p_estudiante) then
    raise exception 'ESTUDIANTE_NO_EXISTE';
  end if;
  update reservas set estudiante_id = p_estudiante
   where id = p_reserva
      or (p_iguales and p_estudiante is not null and estado = 'activa' and estudiante_id is null
          and telefono = v_r.telefono and lower(btrim(nombre)) = lower(btrim(v_r.nombre)));
  get diagnostics v_n = row_count;

  v_cel := solo_10_digitos(v_r.telefono);
  if p_estudiante is not null then
    insert into reserva_contactos (estudiante_id, tipo, valor, creado_por)
    values (p_estudiante, 'correo', lower(btrim(v_r.correo)), auth.uid()) on conflict do nothing;
    if v_cel is not null and length(v_cel) = 10 then
      insert into reserva_contactos (estudiante_id, tipo, valor, creado_por)
      values (p_estudiante, 'celular', v_cel, auth.uid()) on conflict do nothing;
    end if;
    v_mas := reservas_unir_pendientes();
  elsif v_r.estudiante_id is not null then
    delete from reserva_contactos
     where estudiante_id = v_r.estudiante_id
       and ((tipo = 'correo' and valor = lower(btrim(v_r.correo))) or (tipo = 'celular' and valor = v_cel));
  end if;
  return json_build_object('unidas', v_n + v_mas);
end $$;

-- ---------- 2. El profe del niño en su clase ----------

alter table public.sesiones add column if not exists docente_manual boolean not null default false;

-- Igual que en 024, y marca que administración eligió a mano (aunque sea "Sin docente").
create or replace function public.adm_sesion_docente(p_sesion uuid, p_docente uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if p_docente is not null and not exists (
       select 1 from cuentas where user_id = p_docente and rol in ('admin', 'docente') and activa) then
    raise exception 'DOCENTE_NO_EXISTE';
  end if;
  update sesiones set docente_id = p_docente, docente_manual = true where id = p_sesion;
  if not found then raise exception 'SESION_NO_EXISTE'; end if;
end $$;

-- El único profe posible de una sesión según las fichas de sus reservas activas; null si hay duda.
create or replace function public.sesion_profe_seguro(p_sesion uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select case when count(distinct d.user_id) = 1 then (array_agg(d.user_id))[1] end
    from reservas r
    join pd_docente_estudiantes d on d.estudiante_id = r.estudiante_id
    join cuentas c on c.user_id = d.user_id and c.activa and c.rol in ('admin', 'docente')
   where r.sesion_id = p_sesion and r.estado = 'activa';
$$;

-- Pone el profe en las sesiones sin docente y sin elección a mano. Devuelve cuántas llenó.
create or replace function public.sesiones_profe_solo(p_sesiones uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  update sesiones s set docente_id = x.profe
    from (select id, sesion_profe_seguro(id) as profe from sesiones where id = any(p_sesiones)) x
   where s.id = x.id and x.profe is not null and s.docente_id is null and not s.docente_manual;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Al guardar o unir una reserva con su ficha.
create or replace function public.reservas_profe_solo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estudiante_id is not null and new.estado = 'activa' then
    perform sesiones_profe_solo(array[new.sesion_id]);
  end if;
  return null;
end $$;

drop trigger if exists reservas_profe_solo on public.reservas;
create trigger reservas_profe_solo after insert or update of estudiante_id on public.reservas
  for each row execute function public.reservas_profe_solo();

-- Al asignarle profe a un niño: sus clases de hoy en adelante.
create or replace function public.pd_docente_profe_solo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sesiones_profe_solo(coalesce((
    select array_agg(distinct r.sesion_id)
      from reservas r join sesiones s on s.id = r.sesion_id
     where r.estudiante_id = new.estudiante_id and r.estado = 'activa' and s.fecha >= ahora_bogota()::date), '{}'));
  return null;
end $$;

drop trigger if exists pd_docente_profe_solo on public.pd_docente_estudiantes;
create trigger pd_docente_profe_solo after insert on public.pd_docente_estudiantes
  for each row execute function public.pd_docente_profe_solo();

revoke all on function public.sesion_profe_seguro(uuid) from public, anon, authenticated;
revoke all on function public.sesiones_profe_solo(uuid[]) from public, anon, authenticated;
revoke all on function public.reservas_profe_solo() from public, anon, authenticated;
revoke all on function public.pd_docente_profe_solo() from public, anon, authenticated;
revoke all on function public.reserva_candidatas(text, text) from public, anon, authenticated;
revoke all on function public.adm_reserva_estudiante(uuid, uuid, boolean) from public, anon;
revoke all on function public.adm_sesion_docente(uuid, uuid) from public, anon;
grant execute on function public.adm_reserva_estudiante(uuid, uuid, boolean) to authenticated;
grant execute on function public.adm_sesion_docente(uuid, uuid) to authenticated;

-- Llena una vez las clases de hoy en adelante. El resultado dice cuántas clases quedaron con profe.
select sesiones_profe_solo(coalesce((select array_agg(id) from sesiones where fecha >= ahora_bogota()::date), '{}'))
  as clases_con_profe;
