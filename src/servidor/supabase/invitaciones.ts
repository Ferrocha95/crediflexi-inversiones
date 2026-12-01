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

/** El amarre guardado en app_metadata, si lo hay. */
function amarreDe(usuario: User): Partial<Alta> | undefined {
  return (usuario.app_metadata as { alta?: Partial<Alta> } | null)?.alta ?? undefined;
}

/** Dos amarres son el mismo si coinciden invitador, organización y sucursal. */
function mismoAmarre(a: Partial<Alta>, b: Alta): boolean {
  return a.invitado_por === b.invitado_por && a.organizacion_id === b.organizacion_id && a.sucursal_id === b.sucursal_id;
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
 * que la cuenta devuelta puede no ser nueva. Hay tres casos:
 *  - Cuenta activa (correo confirmado o inicio de sesión): se rechaza sin tocar.
 *  - Cuenta ya atada a OTRA alta (otro invitador, organización o sucursal): es
 *    de alguien más, se rechaza sin pisarla.
 *  - Cuenta ya atada a ESTA misma alta: es un reenvío legítimo (el correo ya se
 *    reenvió); se acepta sin reescribir nada.
 *  - Cuenta nueva, sin amarre: se escribe el amarre.
 *
 * Devuelve, en el caso bueno, un cierre `deshacer` acotado a esa cuenta, para
 * que la orquestación del alta (R5d) la borre si registrar_cuenta falla.
 */
export async function invitar(correo: string, alta: Alta, redirectTo?: string): Promise<Invitacion> {
  const admin = crearClienteAdministrador();

  const invitacion = await admin.auth.admin.inviteUserByEmail(correo, redirectTo ? { redirectTo } : undefined);
  if (invitacion.error || !invitacion.data.user) return { ok: false, mensaje: MENSAJE_FALLA_INVITACION };
  const usuario = invitacion.data.user;

  if (cuentaActiva(usuario)) return { ok: false, mensaje: MENSAJE_CORREO_YA_INVITADO };

  const previo = amarreDe(usuario);
  if (previo !== undefined) {
    // Reenvío: solo legítimo si es la misma alta; si no, es una invitación ajena.
    if (!mismoAmarre(previo, alta)) return { ok: false, mensaje: MENSAJE_CORREO_YA_INVITADO };
    return { ok: true, authId: usuario.id, deshacer: () => borrarSiSigueInvitada(admin, usuario.id) };
  }

  const amarre = await admin.auth.admin.updateUserById(usuario.id, { app_metadata: { alta } });
  if (amarre.error) {
    await borrarSiSigueInvitada(admin, usuario.id);
    return { ok: false, mensaje: MENSAJE_FALLA_INVITACION };
  }

  return { ok: true, authId: usuario.id, deshacer: () => borrarSiSigueInvitada(admin, usuario.id) };
}

/**
 * Lee el amarre y el correo de una invitación pendiente, para autorizar su
 * cancelación (R5d-2) o su reenvío (R5f). Solo devuelve datos si la cuenta sigue
 * invitada (no activa), trae los tres campos del amarre y tiene correo (lo
 * necesita el reenvío para volver a invitar). No muta nada.
 */
export async function revisarInvitacionPendiente(
  authId: string,
): Promise<{ ok: true; alta: Alta; correo: string } | { ok: false }> {
  const admin = crearClienteAdministrador();
  const { data } = await admin.auth.admin.getUserById(authId);
  const usuario = data?.user;
  if (!usuario || cuentaActiva(usuario)) return { ok: false };
  const alta = amarreDe(usuario);
  if (alta?.invitado_por == null || alta.organizacion_id == null || alta.sucursal_id == null) return { ok: false };
  if (usuario.email == null || usuario.email === "") return { ok: false };
  return {
    ok: true,
    alta: { invitado_por: alta.invitado_por, organizacion_id: alta.organizacion_id, sucursal_id: alta.sucursal_id },
    correo: usuario.email,
  };
}

/**
 * Borra una invitación pendiente, con la misma guardia que el cierre deshacer:
 * solo borra si la cuenta sigue invitada y sin usar. La llama la cancelación
 * (R5d-2) DESPUÉS de autorizarla contra la base; es un borrado guardado, así que
 * nunca toca una cuenta activa, pero no es un permiso: la autorización va antes.
 */
export async function borrarInvitacion(authId: string): Promise<void> {
  await borrarSiSigueInvitada(crearClienteAdministrador(), authId);
}

/** Una invitación pendiente, en crudo: lo que Auth sabe de ella. */
export interface InvitacionCruda {
  readonly authId: string;
  readonly correo: string;
  readonly alta: Alta;
  /** Cuándo se invitó (invited_at; si no, created_at). */
  readonly invitadoEn: string | null;
}

/**
 * Lista las invitaciones pendientes en crudo (R6b): con la llave de
 * administrador, recorre las cuentas de Auth y se queda con las INVITADAS y SIN
 * CONFIRMAR que llevan amarre completo y correo. Solo toca Auth; el alcance por
 * organización y el nombre/rol (de public.usuarios) los pone consultas.ts.
 */
export async function listarInvitacionesCrudas(): Promise<InvitacionCruda[]> {
  const admin = crearClienteAdministrador();
  const porPagina = 1000;
  const crudas: InvitacionCruda[] = [];
  for (let pagina = 1; ; pagina++) {
    const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: porPagina });
    if (error) break;
    const usuarios = data?.users ?? [];
    for (const usuario of usuarios) {
      if (cuentaActiva(usuario)) continue;
      const alta = amarreDe(usuario);
      if (alta?.invitado_por == null || alta.organizacion_id == null || alta.sucursal_id == null) continue;
      if (usuario.email == null || usuario.email === "") continue;
      crudas.push({
        authId: usuario.id,
        correo: usuario.email,
        alta: { invitado_por: alta.invitado_por, organizacion_id: alta.organizacion_id, sucursal_id: alta.sucursal_id },
        invitadoEn: (usuario as { invited_at?: string | null }).invited_at ?? usuario.created_at ?? null,
      });
    }
    if (usuarios.length < porPagina) break;
  }
  return crudas;
}
