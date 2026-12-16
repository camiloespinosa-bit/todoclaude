-- El Gimnasio del Cerebro: cada 15 minutos, el panel del docente revisa el Drive.
-- Copia al panel las clases nuevas que preparó la tarea programada y reintenta las fotos
-- que no alcanzaron a llegar al buzón.
-- Ejecutar UNA SOLA VEZ en el SQL Editor, después de 027 y de desplegar la función `clases`.
-- Antes: pg_net y pg_cron activas (Database > Extensions), como para limpieza_calendario.sql.

-- 1. Dirección del proyecto y clave de tareas en la bóveda (si ya existen, no se crean otra vez).
select vault.create_secret('https://xpqjejiezbxaxsdodkyb.supabase.co', 'project_url')
where not exists (select 1 from vault.secrets where name = 'project_url');
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'clave_tareas')
where not exists (select 1 from vault.secrets where name = 'clave_tareas');

-- 2. Cada 15 minutos.
select cron.schedule(
  'panel-docente-drive',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/clases',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-clave-tareas', (select decrypted_secret from vault.decrypted_secrets where name = 'clave_tareas')
    ),
    body := '{"accion": "sincronizar_todo"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- 3. La misma clave va en el secreto TAREAS_CLAVE de Edge Functions (si ya lo pusiste para
--    la limpieza del calendario, es la misma y no hay que hacer nada).
select decrypted_secret as copia_esto_en_TAREAS_CLAVE
from vault.decrypted_secrets where name = 'clave_tareas';

-- Para ver si está funcionando:
--   select status_code, content from net._http_response order by created desc limit 5;
-- Para pausarla:
--   select cron.unschedule('panel-docente-drive');
