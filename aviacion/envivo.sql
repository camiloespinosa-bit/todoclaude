-- Aviation English · "Ver en vivo" en el panel del profe.
-- Si ya ejecutaste aviacion.sql antes de este cambio, pega SOLO este archivo en Supabase → SQL Editor → Run.
-- (Ejecutar aviacion.sql completo otra vez también sirve: no borra nada.)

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
