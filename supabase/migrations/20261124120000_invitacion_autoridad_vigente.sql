-- =============================================================================
-- Migración: invitacion_autoridad_vigente
-- Plan de la Red de externos (paso 71), R5f: la autorización para cancelar y
-- reenviar una invitación pendiente se decide por el estado VIGENTE de quien
-- llama, no por identidad histórica.
--
-- Decisión de Fernando (24/11/2026): quien invitó pero ya no tiene autoridad
-- vigente (dejó de ser Director de esa organización, o perdió la bandera
-- Sistemas) NO debe poder cancelar ni reenviar solo por haber sido el invitador.
-- Antes, puede_cancelar_invitacion tenía una rama "yo.id = invitado_por" (R5d-2)
-- que concedía autoridad por haber enviado la invitación: se elimina.
--
-- Un solo helper PRIVADO con la regla vigente; dos envolturas PÚBLICAS de una
-- línea (dos nombres claros en el catálogo, la regla escrita una sola vez).
-- Las funciones son solo el predicado de autorización, que el servidor consulta
-- con la sesión de quien llama antes de borrar (cancelar) o volver a invitar
-- (reenviar) con la llave secreta. No mutan nada.
-- =============================================================================

-- La vieja, con la rama por invitado_por, se reemplaza por completo (firma nueva).
drop function public.puede_cancelar_invitacion(uuid, uuid);

-- Helper PRIVADO: autoridad VIGENTE sobre una invitación de la organización dada.
-- Lee la fila actual de quien llama (exigir_sesion_aal2, que ya exige aal2 y
-- cuenta activa) y decide por su estado de hoy: la bandera Sistemas, o ser
-- Director Regional de esa organización ahora.
create function privado.tiene_autoridad_sobre_invitacion(p_organizacion uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  yo public.usuarios := privado.exigir_sesion_aal2();
begin
  -- A: la bandera Sistemas, en cualquier organización.
  if yo.sistemas then
    return true;
  end if;
  -- A: Director Regional de esa organización, ahora mismo.
  if yo.rol = 'DIRECTOR_REGIONAL'
     and (select s.organizacion_id from public.sucursales s where s.id = yo.sucursal_id) = p_organizacion then
    return true;
  end if;
  return false;
end;
$$;

-- Privado: nadie lo ejecuta directo; solo las envolturas, que corren como su dueño.
revoke execute on function privado.tiene_autoridad_sobre_invitacion(uuid) from public, anon, authenticated;

-- Envolturas PÚBLICAS de una línea: dos nombres claros, la misma regla vigente.
create function public.puede_cancelar_invitacion(p_organizacion uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select privado.tiene_autoridad_sobre_invitacion(p_organizacion);
$$;

create function public.puede_reenviar_invitacion(p_organizacion uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select privado.tiene_autoridad_sobre_invitacion(p_organizacion);
$$;

revoke execute on function public.puede_cancelar_invitacion(uuid) from public, anon;
revoke execute on function public.puede_reenviar_invitacion(uuid) from public, anon;
grant execute on function public.puede_cancelar_invitacion(uuid) to authenticated;
grant execute on function public.puede_reenviar_invitacion(uuid) to authenticated;
