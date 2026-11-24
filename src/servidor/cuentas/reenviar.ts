import "server-only";
import { headers } from "next/headers";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../guardiaHost";
import { usuarioActual } from "../sesion";
import { invitar, revisarInvitacionPendiente } from "../supabase/invitaciones";
import { crearClienteServidor } from "../supabase/servidor";
import { MENSAJE_NO_PENDIENTE } from "./cancelar";
import { MENSAJE_SIN_SESION } from "./alta";

/**
 * Reenviar una invitación pendiente (R5f): vuelve a mandar el correo con un token
 * nuevo cuando el enlace venció sin usarse, conservando el mismo amarre. El
 * reenvío lo hace `invitar` (inviteUserByEmail reenvía a una cuenta invitada sin
 * confirmar); aquí solo se autoriza.
 *
 * Orden: guardia de host y usuario activo -> leer el amarre y el correo de la
 * invitación con el cliente de administrador (solo si sigue pendiente) ->
 * preguntar a la base, con la sesión de quien llama, si puede reenviarla por su
 * AUTORIDAD VIGENTE (puede_reenviar_invitacion: Sistemas, o Director de esa
 * organización ahora; no basta haber sido quien invitó) -> si sí, volver a
 * invitar. La autorización va SIEMPRE antes del reenvío.
 */

export const MENSAJE_SIN_PERMISO_REENVIAR =
  "No puedes reenviar esta invitación: solo un Director de esa organización o alguien con la bandera Sistemas.";

export type ReenvioResultado = { readonly ok: true } | { readonly ok: false; readonly mensaje: string };

export async function reenviarInvitacion(authId: string): Promise<ReenvioResultado> {
  if (!hostAutorizado((await headers()).get("host"))) return { ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO };

  const yo = await usuarioActual();
  if (!yo) return { ok: false, mensaje: MENSAJE_SIN_SESION };

  const invitacion = await revisarInvitacionPendiente(authId);
  if (!invitacion.ok) return { ok: false, mensaje: MENSAJE_NO_PENDIENTE };

  const cliente = await crearClienteServidor();
  const permiso = await cliente.rpc("puede_reenviar_invitacion", {
    p_organizacion: invitacion.alta.organizacion_id,
  });
  if (permiso.error) return { ok: false, mensaje: permiso.error.message };
  if (permiso.data !== true) return { ok: false, mensaje: MENSAJE_SIN_PERMISO_REENVIAR };

  const reenvio = await invitar(invitacion.correo, invitacion.alta);
  if (!reenvio.ok) return { ok: false, mensaje: reenvio.mensaje };
  return { ok: true };
}
