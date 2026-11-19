import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { crearClienteAdministrador } from "./administrador";

/**
 * Invitación por correo con la llave secreta (R5). SOLO en el servidor. Se usa
 * para dar de alta a una persona: nace su cuenta de Auth invitada y sin
 * confirmar, con el amarre en app_metadata.alta. Después, con la sesión de
 * quien administra, registrar_cuenta escribe la fila (R5d); si eso falla, se
 * deshace la invitación. Este módulo nunca lee ni escribe tablas de negocio.
 */

/** El amarre que viaja en app_metadata (solo lo escribe el administrador). */
export interface Alta {
  /** usuarios.id de quien invita. */
  readonly invitado_por: string;
  readonly organizacion_id: string;
  readonly sucursal_id: string;
}

export type Invitacion =
  | { readonly ok: true; readonly authId: string }
  | { readonly ok: false; readonly mensaje: string };

export const MENSAJE_FALLA_INVITACION =
  "No se pudo enviar la invitación por correo. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

/**
 * Invita por correo (auth.admin.inviteUserByEmail) y escribe el amarre en
 * app_metadata.alta. Si no se pudo escribir el amarre, borra la cuenta de Auth
 * recién creada y devuelve error: no deja una cuenta a medias que luego no
 * pasaría el amarre de registrar_cuenta.
 *
 * inviteUserByEmail no escribe app_metadata (su `data` es user_metadata), por
 * eso el amarre va en un updateUserById aparte, que solo el administrador puede
 * hacer.
 */
export async function invitar(correo: string, alta: Alta, redirectTo?: string): Promise<Invitacion> {
  const admin = crearClienteAdministrador();

  const invitacion = await admin.auth.admin.inviteUserByEmail(correo, redirectTo ? { redirectTo } : undefined);
  if (invitacion.error || !invitacion.data.user) return { ok: false, mensaje: MENSAJE_FALLA_INVITACION };
  const authId = invitacion.data.user.id;

  const amarre = await admin.auth.admin.updateUserById(authId, { app_metadata: { alta } });
  if (amarre.error) {
    await deshacerInvitacion(authId, admin);
    return { ok: false, mensaje: MENSAJE_FALLA_INVITACION };
  }

  return { ok: true, authId };
}

/**
 * Borra una cuenta de Auth recién invitada: la usa invitar si falla el amarre,
 * y la orquestación del alta (R5d) si registrar_cuenta falla después de una
 * invitación exitosa. Solo se llama con una cuenta que esta app acaba de
 * invitar y que todavía no tiene fila en usuarios.
 */
export async function deshacerInvitacion(authId: string, admin?: SupabaseClient): Promise<void> {
  const cliente = admin ?? crearClienteAdministrador();
  await cliente.auth.admin.deleteUser(authId);
}
