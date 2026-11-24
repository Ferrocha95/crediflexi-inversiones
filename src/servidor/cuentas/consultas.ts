import "server-only";
import type { crearClienteServidor } from "../supabase/servidor";

/**
 * Acceso a la base para la orquestación del alta (R5d), con la sesión de quien
 * administra (RLS). Cada función es un envoltorio fino sobre una RPC o una
 * lectura; los mensajes de las funciones de la base ya vienen en español y se
 * muestran tal cual.
 */

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

export const MENSAJE_SUCURSAL_DESCONOCIDA =
  "No se encontró la sucursal del alta. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

export const MENSAJE_ERROR_LISTA_CUENTAS =
  "No se pudo leer la lista de cuentas. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

/** Una cuenta para la lista de /cuentas (R6). La sucursal como nombre; sin correo (vive en Auth). */
export interface CuentaResumen {
  readonly id: string;
  readonly nombre: string;
  readonly rol: string;
  readonly sucursal: string;
  readonly activo: boolean;
  readonly sistemas: boolean;
  readonly nivel: string | null;
}

/**
 * Lista las cuentas que la sesión de quien llama puede ver (RLS: un Director las de
 * su organización, Sistemas todas), ordenadas por nombre. Solo lectura, sin reglas
 * nuevas: la autorización de escritura vive en las funciones de la base.
 */
export async function listarCuentas(cliente: Cliente): Promise<{ ok: true; cuentas: CuentaResumen[] } | { ok: false; mensaje: string }> {
  const { data, error } = await cliente
    .from("usuarios")
    .select("id, nombre, rol, activo, sistemas, nivel_comision, sucursal:sucursales!usuarios_sucursal_id_fkey(nombre)")
    .order("nombre");
  if (error) return { ok: false, mensaje: MENSAJE_ERROR_LISTA_CUENTAS };
  const filas = (data ?? []) as unknown as {
    id: string;
    nombre: string;
    rol: string;
    activo: boolean;
    sistemas: boolean;
    nivel_comision: string | null;
    sucursal: { nombre: string } | null;
  }[];
  return {
    ok: true,
    cuentas: filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      rol: f.rol,
      sucursal: f.sucursal?.nombre ?? "",
      activo: f.activo,
      sistemas: f.sistemas,
      nivel: f.nivel_comision,
    })),
  };
}

export interface ArgsValidar {
  readonly correo: string;
  readonly rol: string;
  readonly sucursalId: string;
  readonly jefeId: string | null;
  readonly solicitudId: string | null;
}

/** Prueba en seco (permiso, alcance, dominio y reglas), sin escribir. */
export async function validarAlta(cliente: Cliente, a: ArgsValidar): Promise<{ ok: true } | { ok: false; mensaje: string }> {
  const { error } = await cliente.rpc("validar_alta_cuenta", {
    p_correo: a.correo,
    p_rol: a.rol,
    p_sucursal: a.sucursalId,
    p_jefe: a.jefeId,
    p_solicitud: a.solicitudId,
  });
  return error ? { ok: false, mensaje: error.message } : { ok: true };
}

/** La organización de una sucursal, para armar el amarre. */
export async function organizacionDeSucursal(
  cliente: Cliente,
  sucursalId: string,
): Promise<{ ok: true; organizacionId: string } | { ok: false; mensaje: string }> {
  const { data, error } = await cliente.from("sucursales").select("organizacion_id").eq("id", sucursalId).maybeSingle();
  if (error || !data) return { ok: false, mensaje: MENSAJE_SUCURSAL_DESCONOCIDA };
  return { ok: true, organizacionId: (data as { organizacion_id: string }).organizacion_id };
}

export interface ArgsRegistrar {
  readonly authId: string;
  readonly nombre: string;
  readonly rol: string;
  readonly sucursalId: string;
  readonly jefeId: string | null;
  readonly nivel: string | null;
  readonly solicitudId: string | null;
}

/** Escribe la fila de la cuenta recién invitada (el amarre lo revisa la base). */
export async function registrarCuenta(
  cliente: Cliente,
  a: ArgsRegistrar,
): Promise<{ ok: true; usuarioId: string } | { ok: false; mensaje: string }> {
  const { data, error } = await cliente.rpc("registrar_cuenta", {
    p_auth_id: a.authId,
    p_nombre: a.nombre,
    p_rol: a.rol,
    p_sucursal: a.sucursalId,
    p_jefe: a.jefeId,
    p_nivel: a.nivel,
    p_solicitud: a.solicitudId,
  });
  return error ? { ok: false, mensaje: error.message } : { ok: true, usuarioId: data as string };
}
