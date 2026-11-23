-- =============================================================================
-- Migración: cancelar_invitacion
-- Plan de la Red de externos (paso 71), R5d-2: autorización para cancelar una
-- invitación pendiente.
-- Decisión de Fernando (23/11/2026), regla A∪B (unión): una invitación pendiente
-- de la organización X la puede cancelar quien tenga la bandera Sistemas, o sea
-- Director Regional de X, o sea quien la envió (app_metadata.alta.invitado_por).
--
-- Esta función es solo el predicado de autorización, que el servidor consulta
-- con la sesión de quien llama antes de borrar la cuenta de Auth con la llave
-- secreta (el borrado no vive en la base). No muta nada.
-- =============================================================================

create function public.puede_cancelar_invitacion(p_organizacion uuid, p_invitado_por uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  yo public.usuarios := privado.exigir_sesion_aal2();
begin
  -- A: la bandera Sistemas puede cualquiera.
  if yo.sistemas then
    return true;
  end if;
  -- B: quien la envió.
  if yo.id = p_invitado_por then
    return true;
  end if;
  -- A: Director Regional de la organización del amarre.
  if yo.rol = 'DIRECTOR_REGIONAL'
     and (select s.organizacion_id from public.sucursales s where s.id = yo.sucursal_id) = p_organizacion then
    return true;
  end if;
  return false;
end;
$$;

revoke execute on function public.puede_cancelar_invitacion(uuid, uuid) from public, anon;
grant execute on function public.puede_cancelar_invitacion(uuid, uuid) to authenticated;
