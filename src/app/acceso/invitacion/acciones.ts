"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  MENSAJES_INVITACION,
  mensajeDeErrorInvitacion,
  TIPO_INVITACION,
  tokenHashValido,
  validarContrasenaConfirmada,
} from "../../../aplicacion/acceso/invitacion";
import { RUTA_SEGUNDO_FACTOR } from "../../../aplicacion/acceso/rutas";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../servidor/guardiaHost";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

/**
 * Acción de /acceso/invitacion (R5e). Repite el guardia de host. NADA se verifica
 * al cargar la página: el token se consume solo aquí, al activar la cuenta, para
 * que un escáner de correo que abra el enlace no lo gaste.
 *
 * Orden: guardia de host -> validar la forma del enlace (type y token_hash) y la
 * contraseña con su confirmación, TODO antes de tocar Auth (si no coinciden, no se
 * crea sesión ni se consume el token) -> verifyOtp crea la sesión (aal1) ->
 * updateUser fija la contraseña -> redirige al segundo factor, que entra solo en
 * modo registrar porque la cuenta nueva no tiene factor.
 *
 * Nunca deja una sesión a medias: si verifyOtp falla no hubo sesión; si updateUser
 * falla (ya con sesión, pero sin contraseña puesta), se cierra con signOut.
 */

export interface EstadoInvitacion {
  readonly error: string | null;
  /**
   * true cuando el enlace no sirve (inválido, vencido o ya usado): reintentar con
   * la misma contraseña no ayuda, así que la pantalla muestra los dos caminos
   * (entrar si ya se activó, o pedir que reenvíen) en vez del formulario. Los
   * errores corregibles (contraseña, servicio) lo dejan en falso.
   */
  readonly terminal?: boolean;
}

function texto(datos: FormData, campo: string): string {
  const valor = datos.get(campo);
  return typeof valor === "string" ? valor : "";
}

export async function activarCuenta(_previo: EstadoInvitacion, datos: FormData): Promise<EstadoInvitacion> {
  if (!hostAutorizado((await headers()).get("host"))) return { error: MENSAJE_HOST_NO_AUTORIZADO };

  const tokenHash = texto(datos, "token_hash");
  if (texto(datos, "type") !== TIPO_INVITACION || !tokenHashValido(tokenHash)) {
    return { error: MENSAJES_INVITACION.enlaceInvalido, terminal: true };
  }

  const contrasena = validarContrasenaConfirmada(datos.get("contrasena"), datos.get("confirmacion"));
  if (!contrasena.ok) return { error: contrasena.mensaje };

  const cliente = await crearClienteServidor();

  const verificacion = await cliente.auth.verifyOtp({ token_hash: tokenHash, type: TIPO_INVITACION });
  if (verificacion.error) {
    const mensaje = mensajeDeErrorInvitacion(verificacion.error, "enlace");
    // Terminal solo si el enlace de verdad no sirve (vencido o usado). sinServicio
    // es transitorio: se deja NO terminal para reintentar con el mismo enlace.
    return { error: mensaje, terminal: mensaje !== MENSAJES_INVITACION.sinServicio };
  }

  const actualizacion = await cliente.auth.updateUser({ password: contrasena.contrasena });
  if (actualizacion.error) {
    // La sesión ya existe pero sin contraseña puesta: se cierra para no dejarla a medias.
    await cliente.auth.signOut();
    return { error: mensajeDeErrorInvitacion(actualizacion.error, "contrasena") };
  }

  redirect(RUTA_SEGUNDO_FACTOR);
}
