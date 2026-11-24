import type { ErrorAuth } from "./mensajes";

/**
 * Alta por invitación: lógica pura de la pantalla /acceso/invitacion (R5e). La
 * persona invitada abre el enlace del correo (token_hash + type=invite), pone su
 * contraseña y activa su cuenta. Aquí va solo lo que no toca Supabase: validar la
 * contraseña y su confirmación, validar la FORMA del token (sin consumirlo) y
 * traducir los errores de verifyOtp/updateUser a mensajes claros en español.
 *
 * Las reglas de la contraseña son las mismas de config.toml
 * (minimum_password_length = 12, password_requirements = lower_upper_letters_digits):
 * se revisan aquí para dar un mensaje claro antes de llamar a Auth, y si aun así
 * Auth la rechaza (weak_password), también se traduce.
 */

/** El type de verifyOtp para una invitación. */
export const TIPO_INVITACION = "invite" as const;

export const MENSAJES_INVITACION = {
  faltaContrasena: "Escribe una contraseña para activar tu cuenta.",
  contrasenaCorta: "La contraseña debe tener al menos 12 caracteres.",
  contrasenaDebil: "La contraseña debe tener al menos una minúscula, una mayúscula y un número.",
  noCoinciden: "Las dos contraseñas no coinciden. Escríbelas igual en los dos campos.",
  enlaceInvalido: "Este enlace de invitación no es válido. Pide que te reenvíen la invitación.",
  enlaceVencido: "Este enlace de invitación ya venció o ya se usó. Pide que te reenvíen la invitación.",
  noSePudo: "No se pudo activar tu cuenta. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.",
  sinServicio: "No se pudo conectar con el servicio de acceso. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.",
} as const;

const LARGO_MINIMO = 12;

export type ContrasenaValida = { readonly ok: true; readonly contrasena: string } | { readonly ok: false; readonly mensaje: string };

/** Valida una sola contraseña contra las reglas de config.toml. No compara la confirmación. */
export function validarContrasena(valor: unknown): ContrasenaValida {
  if (typeof valor !== "string" || valor.length === 0) return { ok: false, mensaje: MENSAJES_INVITACION.faltaContrasena };
  if (valor.length < LARGO_MINIMO) return { ok: false, mensaje: MENSAJES_INVITACION.contrasenaCorta };
  if (!/[a-z]/.test(valor) || !/[A-Z]/.test(valor) || !/[0-9]/.test(valor)) return { ok: false, mensaje: MENSAJES_INVITACION.contrasenaDebil };
  return { ok: true, contrasena: valor };
}

/**
 * Valida la contraseña y su confirmación juntas. La confirmación se compara solo
 * si la contraseña ya es válida, así el primer mensaje es el de la regla que falta.
 * Que no coincidan se detecta aquí, ANTES de verifyOtp: no se crea sesión ni se
 * consume el token.
 */
export function validarContrasenaConfirmada(contrasena: unknown, confirmacion: unknown): ContrasenaValida {
  const base = validarContrasena(contrasena);
  if (!base.ok) return base;
  if (confirmacion !== base.contrasena) return { ok: false, mensaje: MENSAJES_INVITACION.noCoinciden };
  return base;
}

/** Valida la FORMA del token_hash (sin consumirlo): texto sin espacios y de largo razonable. */
export function tokenHashValido(valor: unknown): valor is string {
  return typeof valor === "string" && /^[A-Za-z0-9._-]{16,}$/.test(valor);
}

const LIMITE = new Set(["over_request_rate_limit", "over_email_send_rate_limit", "over_sms_send_rate_limit"]);
const DEBIL = new Set(["weak_password"]);

/**
 * Traduce un error de verifyOtp (fase "enlace") o de updateUser (fase
 * "contrasena") a un mensaje en español, sin detalles internos:
 *  - 429 o límite de envío, o sin respuesta/≥500 del servicio: sinServicio.
 *  - fase "contrasena": weak_password -> contrasenaDebil; cualquier otro -> noSePudo.
 *  - fase "enlace": cualquier otro (token malo, vencido o ya usado) -> enlaceVencido.
 */
export function mensajeDeErrorInvitacion(error: ErrorAuth, fase: "enlace" | "contrasena"): string {
  if (error.status === 429 || (error.code !== undefined && LIMITE.has(error.code))) return MENSAJES_INVITACION.sinServicio;
  if (error.status === undefined || error.status === 0 || error.status >= 500) return MENSAJES_INVITACION.sinServicio;
  if (fase === "contrasena") {
    return error.code !== undefined && DEBIL.has(error.code) ? MENSAJES_INVITACION.contrasenaDebil : MENSAJES_INVITACION.noSePudo;
  }
  return MENSAJES_INVITACION.enlaceVencido;
}
