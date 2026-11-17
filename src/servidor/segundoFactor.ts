import "server-only";
import { modoSegundoFactor } from "../aplicacion/acceso/segundoFactor";
import type { crearClienteServidor } from "./supabase/servidor";

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

export interface EstadoSegundoFactor {
  readonly authId: string;
  /** Del token firmado (claims.email): es lo único que se muestra con sesión aal1. */
  readonly correo: string;
  /** "aal2" solo si ya verificó su segundo factor en esta sesión. */
  readonly aal2: boolean;
  readonly modo: "registrar" | "verificar";
}

/**
 * Estado del segundo factor SIN tocar public.usuarios (con sesión aal1 la
 * política de aal2 no le dejaría ver su fila):
 *   - quién es y su nivel: getClaims() (token firmado: sub, email, aal);
 *   - si ya tiene factor: mfa.listFactors(), que pide el usuario al servicio
 *     de Auth (getUser) y lee user.factors (auth.mfa_factors).
 * null si no hay sesión. Lanza si el servicio de Auth no responde al listar.
 */
export async function leerSegundoFactor(cliente: Cliente): Promise<EstadoSegundoFactor | null> {
  const { data } = await cliente.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const aal2 = claims.aal === "aal2";
  const correo = typeof claims.email === "string" ? claims.email : "";
  if (aal2) return { authId: claims.sub, correo, aal2, modo: "verificar" };
  const { data: factores, error } = await cliente.auth.mfa.listFactors();
  if (error) throw new Error("No se pudieron leer los factores de la cuenta.");
  return { authId: claims.sub, correo, aal2, modo: modoSegundoFactor(factores.all) };
}
