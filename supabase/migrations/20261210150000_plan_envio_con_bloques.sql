-- =============================================================================
-- Rebanada 3: la base exige al menos un bloque para enviar el plan.
--
-- Aprobado por Fernando el 10/12/2026. Antes, «el plan necesita al menos un
-- bloque» solo lo revisaba la pantalla del Envío del viernes; una llamada
-- directa a public.enviar_plan podía enviar (y congelar) un plan vacío.
--
-- Cambia solo public.enviar_plan: mismas revisiones y en el mismo orden
-- (segundo factor, dueño, borrador, semana del plan) y, al final, que la
-- versión tenga al menos un bloque. Si no tiene, responde check_violation con
-- el prefijo plan_sin_bloques, para que la app muestre su propio mensaje.
-- La migración 20261210140000_plan_semanal.sql no se toca.
-- =============================================================================

create or replace function public.enviar_plan(p_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_yo uuid := privado.usuario_actual_id();
  v_version public.plan_versiones%rowtype;
begin
  if coalesce((select auth.jwt()->>'aal'), '') <> 'aal2' or v_yo is null then
    raise exception 'Para enviar el plan hace falta una sesión con segundo factor.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_version
  from public.plan_versiones
  where id = p_version
  for update;

  -- No distingue «no existe» de «no es tuya»: no revela versiones ajenas.
  if not found or v_version.ejecutivo_id <> v_yo then
    raise exception 'Solo el dueño puede enviar su plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_version.estado <> 'borrador' then
    raise exception 'plan_version_enviada: esta versión ya se envió y no se puede cambiar.'
      using errcode = 'check_violation',
            hint = 'Crea la versión siguiente de la misma semana.';
  end if;

  if v_version.semana <> privado.semana_del_plan() then
    raise exception 'plan_semana_fuera_del_plan: solo se envía el plan de la semana del plan.'
      using errcode = 'check_violation';
  end if;

  -- Al menos un bloque (lo pide la regla de la pregunta 4 del plan de la rebanada 3).
  if not exists (select 1 from public.plan_bloques b where b.version_id = p_version) then
    raise exception 'plan_sin_bloques: el plan no tiene ningún bloque; llena al menos un bloque antes de enviarlo.'
      using errcode = 'check_violation';
  end if;

  update public.plan_versiones
  set estado = 'enviada'
  where id = p_version;
end;
$$;

revoke execute on function public.enviar_plan(uuid) from public, anon;
grant  execute on function public.enviar_plan(uuid) to authenticated;
