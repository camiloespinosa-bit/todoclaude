-- 040: El mismo enlace de Drive no puede quedar en dos casillas.
--
-- Pedido por Camilo el 22 dic 2026, después de dos confusiones reales: la carpeta Línea base de un
-- niño quedó en la ficha de otro, y el Buzón de un niño quedó también en su casilla Línea base.
-- Cada carpeta (Buzón, Clases, Línea base) debe ser de un solo niño y de una sola casilla.
--
-- /admin/ > Carpetas y profes ya avisa antes de guardar en qué niño y casilla está el enlace. Esto es
-- el respaldo en la base de datos: rechaza con CARPETA_REPETIDA. Solo revisa las casillas que
-- cambian, para que se pueda corregir una ficha que ya tenga un enlace repetido.
--
-- Ningún nombre ni dato de estudiantes vive en este repositorio.
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Al final muestra los enlaces que hoy ya están repetidos (si sale vacío, no hay ninguno).

create or replace function public.pd_drive_sin_repetir()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v text;
  nuevos text[] := array[]::text[];
begin
  if tg_op = 'INSERT' or new.carpeta_buzon is distinct from old.carpeta_buzon then nuevos := nuevos || new.carpeta_buzon; end if;
  if tg_op = 'INSERT' or new.carpeta_clases is distinct from old.carpeta_clases then nuevos := nuevos || new.carpeta_clases; end if;
  if tg_op = 'INSERT' or new.carpeta_linea_base is distinct from old.carpeta_linea_base then nuevos := nuevos || new.carpeta_linea_base; end if;
  foreach v in array nuevos loop
    continue when v is null;
    -- En la misma ficha, en otra casilla.
    if (case when v = new.carpeta_buzon then 1 else 0 end)
     + (case when v = new.carpeta_clases then 1 else 0 end)
     + (case when v = new.carpeta_linea_base then 1 else 0 end) > 1 then
      raise exception 'CARPETA_REPETIDA';
    end if;
    -- En la ficha de otro niño.
    if exists (select 1 from pd_drive d
                where d.estudiante_id <> new.estudiante_id
                  and v in (d.carpeta_buzon, d.carpeta_clases, d.carpeta_linea_base)) then
      raise exception 'CARPETA_REPETIDA';
    end if;
  end loop;
  return new;
end $$;

revoke all on function public.pd_drive_sin_repetir() from public, anon, authenticated;

drop trigger if exists pd_drive_sin_repetir on public.pd_drive;
create trigger pd_drive_sin_repetir
  before insert or update on public.pd_drive
  for each row execute function public.pd_drive_sin_repetir();

-- Revisión: enlaces que hoy ya están en más de una casilla (corríjalos en /admin/).
with casillas as (
  select estudiante_id, 'Buzón' as casilla, carpeta_buzon as carpeta from public.pd_drive
  union all select estudiante_id, 'Clases', carpeta_clases from public.pd_drive
  union all select estudiante_id, 'Línea base', carpeta_linea_base from public.pd_drive
)
select e.nombre_pila as nino, c.casilla, c.carpeta
  from casillas c join public.estudiantes e on e.id = c.estudiante_id
 where c.carpeta is not null
   and c.carpeta in (select carpeta from casillas where carpeta is not null group by carpeta having count(*) > 1)
 order by c.carpeta, 1;
