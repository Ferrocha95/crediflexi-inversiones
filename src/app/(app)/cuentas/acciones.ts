"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { puedeAdministrarCuentas } from "../../../componentes/estructura/navegacion";
import { reenviarInvitacion } from "../../../servidor/cuentas/reenviar";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../servidor/guardiaHost";
import { usuarioActual } from "../../../servidor/sesion";

/**
 * Acciones de la sección «Invitaciones pendientes» de /cuentas (R6b, sub-paso 3).
 * Solo REENVIAR: cancelar va en su propio sub-paso (D12, 1/12/2026), porque
 * cancelarInvitacion hoy reporta éxito falso con una pendiente registrada
 * (PENDIENTES_TECNICOS.md (ooooooo)). No agregar aquí ninguna acción que la llame.
 *
 * Repite por su cuenta el guardia de host y el usuario activo (cada punto de
 * entrada se revisa, B2) y reutiliza puedeAdministrarCuentas —la misma función
 * que gobierna el menú y la página—, no una copia. Después delega en
 * reenviarInvitacion (R5), que autoriza contra la base por autoridad vigente.
 */

const MENSAJE_SIN_PERMISO_REENVIAR =
  "Solo un Director Regional o alguien con la bandera Sistemas puede reenviar invitaciones.";

const MENSAJE_SIN_INVITACION =
  "No se indicó qué invitación reenviar. Actualiza la página y vuelve a intentar.";

export type EstadoReenvio =
  | { readonly estado: "inicial" }
  | { readonly estado: "error"; readonly mensaje: string }
  | { readonly estado: "ok" };

export async function reenviar(_previo: EstadoReenvio, datos: FormData): Promise<EstadoReenvio> {
  if (!hostAutorizado((await headers()).get("host"))) return { estado: "error", mensaje: MENSAJE_HOST_NO_AUTORIZADO };

  const yo = await usuarioActual();
  if (!yo || !puedeAdministrarCuentas(yo)) return { estado: "error", mensaje: MENSAJE_SIN_PERMISO_REENVIAR };

  const authId = datos.get("authId");
  if (typeof authId !== "string" || authId.trim() === "") return { estado: "error", mensaje: MENSAJE_SIN_INVITACION };

  const resultado = await reenviarInvitacion(authId.trim());
  if (!resultado.ok) return { estado: "error", mensaje: resultado.mensaje };

  revalidatePath("/cuentas");
  return { estado: "ok" };
}
