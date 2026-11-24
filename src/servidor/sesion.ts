import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { RUTA_ACCESO, RUTA_SEGUNDO_FACTOR } from "../aplicacion/acceso/rutas";
import { leerSegundoFactor } from "./segundoFactor";
import { crearClienteServidor } from "./supabase/servidor";

export type Rol = "DIRECTOR_REGIONAL" | "GERENTE" | "EJECUTIVO";

export interface UsuarioSesion {
  readonly id: string;
  readonly authId: string;
  readonly nombre: string;
  readonly rol: Rol;
  readonly sucursal: { readonly id: string; readonly nombre: string };
  /** La bandera Sistemas (administra cuentas de toda la empresa). Decide, junto con el rol, quién ve /cuentas (R6). */
  readonly sistemas: boolean;
}

export type Sesion =
  | { readonly tipo: "sin_sesion" }
  /**
   * Sesión con correo y contraseña (aal1), sin el segundo factor todavía. No
   * se lee public.usuarios: solo el correo del token y si ya tiene factor.
   */
  | { readonly tipo: "requiere_factor"; readonly correo: string; readonly modo: "registrar" | "verificar" }
  /** Sesión aal2 válida en Auth, pero sin fila en usuarios: inactivo (RLS no la devuelve). */
  | { readonly tipo: "inactivo" }
  | { readonly tipo: "activo"; readonly usuario: UsuarioSesion };

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

/** Ruta que cierra la sesión de un usuario inactivo. Está fuera del proxy, así que no hay bucle. */
export const RUTA_SALIR = `${RUTA_ACCESO}/salir`;

export const MENSAJE_ERROR_LECTURA =
  "No se pudo leer tu usuario en la base de datos. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

/**
 * Fila del usuario con la sesión del propio usuario, así que pasa por RLS:
 * un usuario inactivo no obtiene fila (privado.usuario_actual() lo excluye).
 */
export async function leerUsuario(cliente: Cliente, authId: string): Promise<UsuarioSesion | null> {
  const { data, error } = await cliente
    .from("usuarios")
    // Con la llave explícita: sucursales también se relaciona con usuarios por creado_por.
    .select("id, nombre, rol, sistemas, sucursal:sucursales!usuarios_sucursal_id_fkey(id, nombre)")
    .eq("auth_id", authId)
    .maybeSingle();
  if (error) throw new Error(MENSAJE_ERROR_LECTURA);
  if (!data) return null;
  const fila = data as unknown as Omit<UsuarioSesion, "authId">;
  return { id: fila.id, authId, nombre: fila.nombre, rol: fila.rol, sucursal: fila.sucursal, sistemas: fila.sistemas };
}

/**
 * Estado de la sesión de esta petición (se calcula una vez por render).
 *   1. getClaims() (token firmado): sin `sub`, no hay sesión.
 *   2. Si el token no es aal2 (o no trae `aal`), NO se lee public.usuarios: con
 *      la política de aal2 la fila no se vería y se confundiría con inactivo.
 *      Se responde requiere_factor con el correo del token y, con
 *      mfa.listFactors() (servicio de Auth), si toca registrar o verificar.
 *   3. Solo con aal2 se lee la fila: sin fila, inactivo.
 * Ver src/servidor/segundoFactor.ts.
 */
export const resolverSesion = cache(async (): Promise<Sesion> => {
  const cliente = await crearClienteServidor();
  const factor = await leerSegundoFactor(cliente);
  if (factor === null) return { tipo: "sin_sesion" };
  if (!factor.aal2) return { tipo: "requiere_factor", correo: factor.correo, modo: factor.modo };
  const usuario = await leerUsuario(cliente, factor.authId);
  return usuario === null ? { tipo: "inactivo" } : { tipo: "activo", usuario };
});

/** Usuario con sesión aal2 y activo; null si no hay sesión, si falta el segundo factor o si está inactivo. */
export const usuarioActual = cache(async (): Promise<UsuarioSesion | null> => {
  const sesion = await resolverSesion();
  return sesion.tipo === "activo" ? sesion.usuario : null;
});

/**
 * Usuario activo o redirección. Sin sesión, a /acceso. Sin el segundo factor
 * (aal1), a /acceso/segundo-factor: registrarlo es obligatorio y no se puede
 * posponer. Con sesión de un usuario inactivo, a /acceso/salir, que cierra la
 * sesión y muestra el aviso: un componente de servidor no puede borrar
 * cookies, y mandarlo directo a /acceso dejaría la sesión viva.
 */
export async function exigirUsuario(): Promise<UsuarioSesion> {
  const sesion = await resolverSesion();
  if (sesion.tipo === "activo") return sesion.usuario;
  if (sesion.tipo === "requiere_factor") redirect(RUTA_SEGUNDO_FACTOR);
  redirect(sesion.tipo === "inactivo" ? RUTA_SALIR : RUTA_ACCESO);
}
