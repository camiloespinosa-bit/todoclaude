-- El Gimnasio del Cerebro: índice de las 5 tareas de DC de la Fase Crítica, calculado en el servidor.
--
-- Qué cambia:
-- - Solo quedan activas las 5 tareas de DC (las que ya existen como páginas en observacion/). Las de
--   HL e IE se activan cuando estén construidas.
-- - obs_guardar calcula el índice de 0 a 100 de cada tarea al guardarla, con la fórmula corregida de
--   la plataforma anterior (src/lib/scoring/criticalTaskScoring.ts de la rama
--   claude/friendly-hypatia-9rb4en de centrocognitivo). El servidor vuelve a calificar cada ensayo
--   desde los datos crudos: no confía en los totales que manda el navegador.
-- - obs_resultados_ver devuelve también el semáforo.
-- - obs_autorizado acepta también la firma única de la familia en Mi Gimnasio (app_autorizaciones,
--   migración 023), si esa versión del texto está en obs_versiones_autorizacion. Así una sola firma
--   cubre la app y las observaciones. Las dos tablas de versiones siguen vacías hasta que el abogado
--   apruebe el texto.
--
-- Es tamizaje con umbrales de diseño (75 / 50 / 25), no diagnóstico ni normas por edad.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces.
-- Requiere 022_observaciones.sql y 023_cuentas_familias.sql.

update public.obs_tareas set activa = (area = 'DC') where fase = 'critica';

-- ---------- Autorización ----------

create or replace function public.obs_autorizado(p_estudiante uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.es_prueba
        or exists (                                   -- programas individualizados (018/019)
          select 1 from (
            select a.version, a.participacion from pi_autorizaciones a
             where a.estudiante_id = e.pi_estudiante_id
             order by a.aceptado_en desc limit 1
          ) ultima
          where ultima.participacion
            and ultima.version in (select version from obs_versiones_autorizacion))
        or exists (                                   -- firma de la familia en Mi Gimnasio (023)
          select 1 from (
            select a.version, a.acepta from app_autorizaciones a
             where a.estudiante_id = e.id
             order by a.aceptado_en desc limit 1
          ) ultima
          where ultima.acepta
            and ultima.version in (select version from obs_versiones_autorizacion))
    from estudiantes e where e.id = p_estudiante
  ), false);
$$;

revoke all on function public.obs_autorizado(uuid) from public, anon, authenticated;

-- ---------- Índice por tarea ----------

-- Tareas adaptativas por niveles: promedio de aciertos en cada nivel del rango de tamizaje. Los
-- niveles por encima del último alcanzado cuentan 0 y los niveles por debajo del de entrada cuentan
-- como superados. p_ensayos: [{"nivel": 1, "valor": 0..1}, ...]
create or replace function public.obs_indice_escalera(p_ensayos jsonb, p_max_niveles int)
returns numeric language plpgsql immutable set search_path = public as $$
declare
  v_entrada int;
  v_suma numeric := 0;
  v_nivel int;
  v_prom numeric;
begin
  if p_ensayos is null or jsonb_array_length(p_ensayos) = 0 then return null; end if;
  select min((e->>'nivel')::int) into v_entrada from jsonb_array_elements(p_ensayos) e;
  if v_entrada is null then return null; end if;
  for v_nivel in 1..p_max_niveles loop
    if v_nivel < v_entrada then v_suma := v_suma + 1; continue; end if;
    select avg(least(1, greatest(0, (e->>'valor')::numeric))) into v_prom
      from jsonb_array_elements(p_ensayos) e where (e->>'nivel')::int = v_nivel;
    v_suma := v_suma + coalesce(v_prom, 0);
  end loop;
  return v_suma / p_max_niveles * 100;
end $$;

-- Índice de 0 a 100 de una tarea a partir de sus datos crudos. Null si no se puede calcular.
create or replace function public.obs_indice(p_tarea text, m jsonb)
returns smallint language plpgsql immutable set search_path = public as $$
declare
  v numeric;
  v_ensayos jsonb;
  hits int := 0; misses int := 0; fa int := 0; cr int := 0;
  t jsonb; n jsonb;
  v_ok int; v_total int;
  v_regla int := 0;                      -- 0 color, 1 forma, 2 cantidad
  v_seguidos int := 0; v_categorias int := 0;
  v_ref jsonb := '[{"color":"#E53935","shape":"star","quantity":1},
                   {"color":"#43A047","shape":"triangle","quantity":2},
                   {"color":"#1E88E5","shape":"square","quantity":3},
                   {"color":"#FDD835","shape":"circle","quantity":4}]';
  v_campo text;
  v_simbolos text[] := array['★','▲','●','■','♦','♥','♫','☂','♠'];
  v_duracion numeric;
  v_i int := 0;
begin
  if m is null or jsonb_typeof(m) <> 'object' then return null; end if;

  case p_tarea
  -- Secuencias Complejas: un ensayo es correcto si la respuesta es igual a la secuencia. 4 niveles.
  when 'critica.dc_working_memory' then
    if jsonb_typeof(m->'trials') <> 'array' then return null; end if;
    select coalesce(jsonb_agg(jsonb_build_object(
             'nivel', (e->>'level')::int,
             'valor', case when jsonb_typeof(e->'sequence') = 'array'
                            and jsonb_array_length(e->'sequence') > 0
                            and e->'response' = e->'sequence' then 1 else 0 end)), '[]'::jsonb)
      into v_ensayos
      from jsonb_array_elements(m->'trials') e
     where jsonb_typeof(e->'level') = 'number' and (e->>'level')::numeric between 1 and 4;
    v := obs_indice_escalera(v_ensayos, 4);

  -- Freno de Emergencia: tasa de aciertos menos tasa de falsas alarmas (mínimo 0). El servidor decide
  -- qué letra era objetivo: nivel 1, la X; nivel 2, la X justo después de una A.
  when 'critica.dc_inhibitory_control' then
    if jsonb_typeof(m->'levels') <> 'array' then return null; end if;
    for n in select * from jsonb_array_elements(m->'levels') loop
      if jsonb_typeof(n->'trials') <> 'array' or (n->>'level') not in ('1', '2') then continue; end if;
      for t in select * from jsonb_array_elements(n->'trials') loop
        if (t->>'stimulus') = 'X' and ((n->>'level') = '1' or (t->>'prevStimulus') = 'A') then
          if (t->>'responded')::boolean is true then hits := hits + 1; else misses := misses + 1; end if;
        else
          if (t->>'responded')::boolean is true then fa := fa + 1; else cr := cr + 1; end if;
        end if;
      end loop;
    end loop;
    if hits + misses = 0 or fa + cr = 0 then return null; end if;
    v := greatest(0, least(1, hits::numeric / (hits + misses) - fa::numeric / (fa + cr))) * 100;

  -- Cambio de Reglas (Stroop): precisión en la fase de tinta. Correcto = tocó el color de la tinta.
  when 'critica.dc_cognitive_flexibility' then
    if jsonb_typeof(m->'phases') <> 'array' then return null; end if;
    select count(*) filter (where (e->>'response') = case upper(e->'stimulus'->>'inkColor')
               when '#E53935' then 'red' when '#1E88E5' then 'blue'
               when '#43A047' then 'green' when '#FDD835' then 'yellow' end),
           count(*)
      into v_ok, v_total
      from jsonb_array_elements(m->'phases') p, jsonb_array_elements(p->'trials') e
     where (p->>'phase') = 'phase2' and jsonb_typeof(p->'trials') = 'array';
    if v_total = 0 then return null; end if;
    v := round(v_ok::numeric / v_total * 100);         -- la plataforma anterior redondeaba la precisión

  -- Camaleón Mental (cartas): el servidor repite la partida. La regla empieza en color y cambia
  -- (color, forma, cantidad) tras 3 aciertos seguidos; cada cambio es una categoría. Máximo 3.
  when 'critica.dc_planning' then
    if jsonb_typeof(m->'trials') <> 'array' then return null; end if;
    for t in select * from jsonb_array_elements(m->'trials') loop
      v_i := v_i + 1;
      exit when v_categorias >= 3 or v_i > 24;          -- máximo 24 cartas, como en la tarea
      if jsonb_typeof(t->'chosen') <> 'number' or (t->>'chosen')::numeric not in (0, 1, 2, 3) then continue; end if;
      v_campo := (array['color', 'shape', 'quantity'])[v_regla + 1];
      if (t->'card'->v_campo) = (v_ref->((t->>'chosen')::int)->v_campo) then
        v_seguidos := v_seguidos + 1;
        if v_seguidos >= 3 then
          v_categorias := v_categorias + 1;
          v_regla := (v_regla + 1) % 3;
          v_seguidos := 0;
        end if;
      else
        v_seguidos := 0;
      end if;
    end loop;
    v := v_categorias::numeric / 3 * 100;

  -- Código Veloz: correctos por minuto contra una referencia provisional de 40 por minuto. La
  -- duración nunca cuenta menos que el tiempo de la tarea (54 s). Sin ensayos no hay dato (no es 0).
  when 'critica.dc_sustained_attention' then
    if jsonb_typeof(m->'trials') <> 'array' or jsonb_array_length(m->'trials') = 0 then return null; end if;
    select count(*) filter (where (e->>'response') = (array_position(v_simbolos, e->>'symbol'))::text)
      into v_ok
      from jsonb_array_elements(m->'trials') e;
    v_duracion := greatest(54000, coalesce((m->>'duration_ms')::numeric, 0));
    v := least(1, round(v_ok / (v_duracion / 1000) * 60) / 40.0) * 100;

  else
    return null;
  end case;

  return case when v is null then null else round(v)::smallint end;
exception when others then
  return null;                                          -- datos mal formados: sin índice
end $$;

create or replace function public.obs_semaforo(p_indice int)
returns text language sql immutable as $$
  select case when p_indice is null then null
              when p_indice >= 75 then 'avanzado'
              when p_indice >= 50 then 'esperado'
              when p_indice >= 25 then 'en_desarrollo'
              else 'necesita_atencion' end;
$$;

revoke all on function public.obs_indice_escalera(jsonb, int) from public, anon, authenticated;
revoke all on function public.obs_indice(text, jsonb) from public, anon, authenticated;

-- ---------- Guardar con índice ----------

create or replace function public.obs_guardar(p_token text, p_tarea text, p_metricas jsonb, p_version_app text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare
  s obs_sesiones;
begin
  select * into s from obs_sesiones
   where token_sha256 = obs_huella(p_token) and cerrada_en is null and vence_en > now();
  if s.id is null then perform pg_sleep(0.5); raise exception 'ENLACE_INVALIDO'; end if;
  if not exists (select 1 from obs_tareas where id = p_tarea and fase = s.fase and activa) then
    raise exception 'TAREA_INVALIDA';
  end if;
  if p_metricas is null or jsonb_typeof(p_metricas) <> 'object' or octet_length(p_metricas::text) > 200000 then
    raise exception 'DATOS_INVALIDOS';
  end if;
  insert into obs_resultados (sesion_id, tarea_id, metricas, version_app, indice, version_formula)
  values (s.id, p_tarea, p_metricas, left(coalesce(p_version_app, ''), 40),
          obs_indice(p_tarea, p_metricas), 'critica-dc-v1')
  on conflict (sesion_id, tarea_id) do update set
    metricas = excluded.metricas, version_app = excluded.version_app,
    indice = excluded.indice, version_formula = excluded.version_formula, guardado_en = now();
  return json_build_object('tarea', p_tarea, 'guardado', true);       -- el estudiante no ve el índice
end $$;

create or replace function public.obs_resultados_ver(p_sesion uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not pi_docente_ok() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'tarea', t.id, 'area', t.area, 'nombre', t.nombre, 'metricas', r.metricas,
      'indice', r.indice, 'semaforo', obs_semaforo(r.indice),
      'version_formula', r.version_formula, 'guardado_en', r.guardado_en
    ) order by t.area, t.orden)
    from obs_resultados r join obs_tareas t on t.id = r.tarea_id
    where r.sesion_id = p_sesion
  ), '[]'::json);
end $$;

revoke all on function public.obs_guardar(text, text, jsonb, text) from public;
revoke all on function public.obs_resultados_ver(uuid) from public, anon;
grant execute on function public.obs_guardar(text, text, jsonb, text) to anon, authenticated;
grant execute on function public.obs_resultados_ver(uuid) to authenticated;
