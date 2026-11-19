import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { crearClienteAdministrador } from "./administrador";

/**
 * Invitación por correo con la llave secreta (R5). SOLO en el servidor. Se usa
 * para dar de alta a una persona: nace su cuenta de Auth invitada y sin
 * confirmar, con el amarre en app_metadata.alta. Después, con la sesión de
 * quien administra, registrar_cuenta escribe la fila (R5d); si eso falla, se
 * deshace con el cierre que devuelve invitar. Este módulo nunca lee ni escribe
 * tablas de negocio.
 */

/** El amarre que viaja en app_metadata (solo lo escribe el administrador). */
export interface Alta {
  /** usuarios.id de quien invita. */
  readonly invitado_por: string;
  readonly organizacion_id: string;
  readonly sucursal_id: string;
}

export type Invitacion =
  | { readonly ok: true; readonly authId: string; readonly deshacer: () => Promise<void> }
  | { readonly ok: false; readonly mensaje: string };

export const MENSAJE_FALLA_INVITACION =
  "No se pudo enviar la invitación por correo. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

export const MENSAJE_CORREO_YA_INVITADO =
  "Ese correo ya tiene una cuenta o una invitación pendiente. Revisa con quien administra el sistema antes de volver a invitarlo.";

/** Una cuenta que ya se usa (confirmó el correo o inició sesión) no se toca. */
function cuentaActiva(usuario: User): boolean {
  return usuario.email_confirmed_at != null || usuario.last_sign_in_at != null;
}

/**
 * Borra una cuenta de Auth, pero solo si sigue invitada y sin usar. Se consulta
 * de nuevo con getUserById por si la persona aceptó la invitación en la ventana
 * entre invitar y deshacer: en ese caso no se borra. Solo se llama con el id de
 * la cuenta que esta invitación creó.
 */
async function borrarSiSigueInvitada(admin: SupabaseClient, authId: string): Promise<void> {
  const { data } = await admin.auth.admin.getUserById(authId);
  const usuario = data?.user;
  if (!usuario || cuentaActiva(usuario)) return;
  await admin.auth.admin.deleteUser(authId);
}

/**
 * Invita por correo (auth.admin.inviteUserByEmail) y escribe el amarre en
 * app_metadata.alta. inviteUserByEmail no escribe app_metadata (su `data` es
 * user_metadata), por eso el amarre va en un updateUserById aparte.
 *
 * inviteUserByEmail REENVÍA a una cuenta invitada que no haya confirmado, así
 * que la cuenta devuelta puede no ser nueva. Para no secuestrar una invitación
 * ajena ni pisar una cuenta existente, solo se ata (y, si hace falta, se borra)
 * una cuenta recién creada por esta llamada: sin amarre previo y sin usar. Si
 * la cuenta ya trae un amarre o ya está activa, se rechaza sin tocarla.
 *
 * Devuelve, en el caso bueno, un cierre `deshacer` acotado a esa cuenta, para
 * que la orquestación del alta (R5d) la borre si registrar_cuenta falla.
 */
export async function invitar(correo: string, alta: Alta, redirectTo?: string): Promise<Invitacion> {
  const admin = crearClienteAdministrador();

  const invitacion = await admin.auth.admin.inviteUserByEmail(correo, redirectTo ? { redirectTo } : undefined);
  if (invitacion.error || !invitacion.data.user) return { ok: false, mensaje: MENSAJE_FALLA_INVITACION };
  const usuario = invitacion.data.user;

  const yaAtada = usuario.app_metadata != null && "alta" in usuario.app_metadata;
  if (yaAtada || cuentaActiva(usuario)) return { ok: false, mensaje: MENSAJE_CORREO_YA_INVITADO };

  const amarre = await admin.auth.admin.updateUserById(usuario.id, { app_metadata: { alta } });
  if (amarre.error) {
    await borrarSiSigueInvitada(admin, usuario.id);
    return { ok: false, mensaje: MENSAJE_FALLA_INVITACION };
  }

  return { ok: true, authId: usuario.id, deshacer: () => borrarSiSigueInvitada(admin, usuario.id) };
}
