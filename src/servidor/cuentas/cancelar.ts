import "server-only";
import { headers } from "next/headers";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../guardiaHost";
import { usuarioActual } from "../sesion";
import { borrarInvitacion, revisarInvitacionPendiente } from "../supabase/invitaciones";
import { crearClienteServidor } from "../supabase/servidor";
import { MENSAJE_SIN_SESION } from "./alta";

/**
 * Cancelar una invitación pendiente (R5d-2), para reinvitar cuando los datos del
 * alta cambiaron entre la invitación y el reenvío (ese reenvío con datos nuevos
 * lo rechaza `invitar`). Cancelar borra la cuenta de Auth invitada.
 *
 * Orden: guardia de host y usuario activo -> leer el amarre de la invitación con
 * el cliente de administrador (solo si sigue pendiente) -> preguntar a la base,
 * con la sesión de quien llama, si puede cancelarla por su AUTORIDAD VIGENTE
 * (puede_cancelar_invitacion: Sistemas, o Director de esa organización ahora;
 * R5f, 24/11/2026) -> si sí, borrado guardado. La autorización va SIEMPRE antes
 * del borrado.
 */

export const MENSAJE_NO_PENDIENTE =
  "No hay una invitación pendiente para cancelar, o la persona ya la aceptó. Actualiza la lista de invitaciones.";

export const MENSAJE_SIN_PERMISO_CANCELAR =
  "No puedes cancelar esta invitación: solo un Director de esa organización o alguien con la bandera Sistemas.";

export type CancelacionResultado = { readonly ok: true } | { readonly ok: false; readonly mensaje: string };

export async function cancelarInvitacion(authId: string): Promise<CancelacionResultado> {
  if (!hostAutorizado((await headers()).get("host"))) return { ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO };

  const yo = await usuarioActual();
  if (!yo) return { ok: false, mensaje: MENSAJE_SIN_SESION };

  const invitacion = await revisarInvitacionPendiente(authId);
  if (!invitacion.ok) return { ok: false, mensaje: MENSAJE_NO_PENDIENTE };

  const cliente = await crearClienteServidor();
  const permiso = await cliente.rpc("puede_cancelar_invitacion", {
    p_organizacion: invitacion.alta.organizacion_id,
  });
  if (permiso.error) return { ok: false, mensaje: permiso.error.message };
  if (permiso.data !== true) return { ok: false, mensaje: MENSAJE_SIN_PERMISO_CANCELAR };

  await borrarInvitacion(authId);
  return { ok: true };
}
