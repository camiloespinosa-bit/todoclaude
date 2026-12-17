-- El Gimnasio del Cerebro: administración entra a las reservas desde el Panel administrativo.
--
-- El panel de reservas (reservas/panel.html) ahora también vive dentro del Panel administrativo
-- (mi-gimnasio/panel.html, pestaña "Reservas y horarios") y entra con la cuenta de Google.
-- La función del servidor `reservar` deja pasar a quien `es_docente` diga que sí. Antes solo
-- miraba la tabla `docentes` (cuentas con contraseña). Ahora también deja pasar a las cuentas
-- de administración activas (tabla `cuentas`, migración 023). Los docentes de siempre siguen igual.
--
-- Cómo correrlo: Supabase > SQL Editor > pegar todo > Run. Se puede correr varias veces. Requiere 023.

create or replace function public.es_docente(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from docentes where user_id = p_user)
      or exists (select 1 from cuentas where user_id = p_user and rol = 'admin' and activa);
$$;

revoke execute on function public.es_docente(uuid) from public, anon, authenticated;
grant execute on function public.es_docente(uuid) to service_role;
