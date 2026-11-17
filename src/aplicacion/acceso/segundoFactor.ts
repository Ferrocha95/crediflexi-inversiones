import type { ErrorAuth } from "./mensajes";

/**
 * Segundo factor (MFA con TOTP): lógica pura de la pantalla /acceso/segundo-factor.
 * La app solo maneja TOTP (código de 6 dígitos de una app de autenticación).
 * Decisión de Fernando (17/11/2026): obligatorio para los tres roles desde el
 * día uno; sin factor, el registro es obligatorio en ese momento y no se puede
 * posponer (la única otra salida es cerrar sesión).
 */

export const MENSAJES_SEGUNDO_FACTOR = {
  formato: "Escribe los 6 dígitos que muestra tu app de autenticación, sin letras.",
  incorrecto: "El código no es correcto o ya venció. Escribe el código que muestra ahora tu app de autenticación.",
  demasiadosIntentos: "Demasiados intentos; espera unos minutos.",
  sinServicio: "No se pudo conectar con el servicio de acceso. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.",
  apagado: "El segundo factor no está activado en el servicio de acceso. Avisa a quien administra el sistema.",
  noSePudo: "No se pudo completar el segundo factor. Vuelve a intentar; si sigue igual, avisa a quien administra el sistema.",
  sinRegistro: "Primero genera tu código QR con el botón de esta pantalla.",
  sesion: "Tu sesión terminó. Vuelve a entrar con tu correo y tu contraseña.",
} as const;

/** El código con espacios o guiones quitados; solo 6 dígitos ASCII. */
export function validarCodigo(valor: unknown): { readonly ok: true; readonly codigo: string } | { readonly ok: false; readonly mensaje: string } {
  if (typeof valor !== "string") return { ok: false, mensaje: MENSAJES_SEGUNDO_FACTOR.formato };
  const limpio = valor.trim().replace(/^(\d{3})[ -](\d{3})$/, "$1$2");
  return /^[0-9]{6}$/.test(limpio) ? { ok: true, codigo: limpio } : { ok: false, mensaje: MENSAJES_SEGUNDO_FACTOR.formato };
}

export interface FactorResumen {
  readonly factor_type: string;
  readonly status: string;
}

/** "verificar" si ya tiene un TOTP verificado; si no, "registrar". */
export function modoSegundoFactor(factores: readonly FactorResumen[]): "registrar" | "verificar" {
  return factores.some((f) => f.factor_type === "totp" && f.status === "verified") ? "verificar" : "registrar";
}

const CODIGO_INCORRECTO = new Set(["mfa_verification_failed", "mfa_verification_rejected", "mfa_challenge_expired"]);
const LIMITE = new Set(["over_request_rate_limit"]);
const APAGADO = new Set(["mfa_totp_enroll_not_enabled", "mfa_totp_verify_not_enabled"]);

/** Traduce un error de enroll, challenge o verify a un mensaje en español, sin detalles internos. */
export function mensajeDeErrorMfa(error: ErrorAuth): string {
  if (error.status === 429 || (error.code !== undefined && LIMITE.has(error.code))) return MENSAJES_SEGUNDO_FACTOR.demasiadosIntentos;
  if (error.code !== undefined && CODIGO_INCORRECTO.has(error.code)) return MENSAJES_SEGUNDO_FACTOR.incorrecto;
  if (error.code !== undefined && APAGADO.has(error.code)) return MENSAJES_SEGUNDO_FACTOR.apagado;
  if (error.status === undefined || error.status === 0 || error.status >= 500) return MENSAJES_SEGUNDO_FACTOR.sinServicio;
  return MENSAJES_SEGUNDO_FACTOR.noSePudo;
}
