"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { MENSAJES_SEGUNDO_FACTOR, mensajeDeErrorMfa, validarCodigo } from "../../../aplicacion/acceso/segundoFactor";
import { siguienteSeguro } from "../../../aplicacion/acceso/siguiente";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../servidor/guardiaHost";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

/*
 * Acciones del segundo factor (TOTP). Cada una repite el guardia de host y
 * exige sesión (getClaims). No leen public.usuarios: con sesión aal1 la
 * política de aal2 no lo permitiría. Nunca registran el código, la clave ni
 * el QR. Al verificar, el cliente del servidor guarda la sesión nueva (aal2)
 * en las cookies y la acción redirige a un `siguiente` relativo y local.
 */

export interface EstadoCodigo {
  readonly error: string | null;
}

export type Registro =
  | { readonly ok: true; readonly factorId: string; readonly qr: string; readonly secreto: string }
  | { readonly ok: false; readonly mensaje: string };

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function texto(datos: FormData, campo: string): string {
  const valor = datos.get(campo);
  return typeof valor === "string" ? valor : "";
}

async function clienteConSesion() {
  const cliente = await crearClienteServidor();
  const { data } = await cliente.auth.getClaims();
  return data?.claims?.sub ? cliente : null;
}

/**
 * Genera el QR y la clave de un factor TOTP nuevo. Antes borra los factores
 * TOTP sin verificar que hayan quedado de intentos anteriores (Auth permite
 * borrarlos con aal1; los verificados no). Si ya hay uno verificado, no crea
 * otro: esa persona debe verificar, no registrar.
 */
export async function prepararRegistro(): Promise<Registro> {
  if (!hostAutorizado((await headers()).get("host"))) return { ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO };
  const cliente = await clienteConSesion();
  if (cliente === null) return { ok: false, mensaje: MENSAJES_SEGUNDO_FACTOR.sesion };

  const lista = await cliente.auth.mfa.listFactors();
  if (lista.error) return { ok: false, mensaje: mensajeDeErrorMfa(lista.error) };
  if (lista.data.all.some((f) => f.factor_type === "totp" && f.status === "verified")) {
    return { ok: false, mensaje: MENSAJES_SEGUNDO_FACTOR.noSePudo };
  }
  for (const f of lista.data.all) {
    if (f.factor_type === "totp" && f.status !== "verified") await cliente.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await cliente.auth.mfa.enroll({ factorType: "totp", issuer: "Crediflexi", friendlyName: "App de autenticación" });
  if (error) return { ok: false, mensaje: mensajeDeErrorMfa(error) };
  return { ok: true, factorId: data.id, qr: data.totp.qr_code, secreto: data.totp.secret };
}

/** Confirma el registro con el primer código: verifica el factor y deja la sesión en aal2. */
export async function confirmarRegistro(_previo: EstadoCodigo, datos: FormData): Promise<EstadoCodigo> {
  if (!hostAutorizado((await headers()).get("host"))) return { error: MENSAJE_HOST_NO_AUTORIZADO };
  const codigo = validarCodigo(datos.get("codigo"));
  if (!codigo.ok) return { error: codigo.mensaje };
  const factorId = texto(datos, "factorId");
  if (!RE_UUID.test(factorId)) return { error: MENSAJES_SEGUNDO_FACTOR.sinRegistro };

  const cliente = await clienteConSesion();
  if (cliente === null) return { error: MENSAJES_SEGUNDO_FACTOR.sesion };
  const lista = await cliente.auth.mfa.listFactors();
  if (lista.error) return { error: mensajeDeErrorMfa(lista.error) };
  // Solo un factor TOTP propio y todavía sin verificar.
  if (!lista.data.all.some((f) => f.id === factorId && f.factor_type === "totp" && f.status !== "verified")) {
    return { error: MENSAJES_SEGUNDO_FACTOR.sinRegistro };
  }

  const { error } = await cliente.auth.mfa.challengeAndVerify({ factorId, code: codigo.codigo });
  if (error) return { error: mensajeDeErrorMfa(error) };
  redirect(siguienteSeguro(texto(datos, "siguiente")));
}

/** Verifica el código de quien ya tiene su factor registrado. */
export async function verificarCodigo(_previo: EstadoCodigo, datos: FormData): Promise<EstadoCodigo> {
  if (!hostAutorizado((await headers()).get("host"))) return { error: MENSAJE_HOST_NO_AUTORIZADO };
  const codigo = validarCodigo(datos.get("codigo"));
  if (!codigo.ok) return { error: codigo.mensaje };

  const cliente = await clienteConSesion();
  if (cliente === null) return { error: MENSAJES_SEGUNDO_FACTOR.sesion };
  const lista = await cliente.auth.mfa.listFactors();
  if (lista.error) return { error: mensajeDeErrorMfa(lista.error) };
  const factor = lista.data.totp[0];
  if (factor === undefined) return { error: MENSAJES_SEGUNDO_FACTOR.sinRegistro };

  const { error } = await cliente.auth.mfa.challengeAndVerify({ factorId: factor.id, code: codigo.codigo });
  if (error) return { error: mensajeDeErrorMfa(error) };
  redirect(siguienteSeguro(texto(datos, "siguiente")));
}
