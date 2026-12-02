import "server-only";
import { listarInvitacionesCrudas } from "../supabase/invitaciones";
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

export const MENSAJE_ERROR_CANDIDATOS =
  "No se pudo leer la lista de posibles jefes o patrocinadores. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

export const MENSAJE_ERROR_SUCURSALES =
  "No se pudo leer la lista de sucursales. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

export const MENSAJE_ERROR_INVITACIONES =
  "No se pudo leer la lista de invitaciones pendientes. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.";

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

/** Una sucursal para el selector del alta (R6b). */
export interface SucursalParaAlta {
  readonly id: string;
  readonly nombre: string;
  readonly organizacionId: string;
}

/**
 * Sucursales que quien administra puede usar en el alta (R6b): envoltura fina
 * sobre la RPC security definer `sucursales_para_alta`, que ya aplica el alcance
 * (Sistemas todas; Director su organización) y rechaza a quien no administra.
 * Cada opción lleva `organizacionId` para filtrar los candidatos por la
 * organización de la sucursal elegida.
 */
export async function listarSucursalesParaAlta(
  cliente: Cliente,
): Promise<{ ok: true; sucursales: SucursalParaAlta[] } | { ok: false; mensaje: string }> {
  const { data, error } = await cliente.rpc("sucursales_para_alta");
  if (error) return { ok: false, mensaje: MENSAJE_ERROR_SUCURSALES };
  const filas = (data ?? []) as unknown as { id: string; nombre: string; organizacion_id: string }[];
  return {
    ok: true,
    sucursales: filas.map((f) => ({ id: f.id, nombre: f.nombre, organizacionId: f.organizacion_id })),
  };
}

/** Un posible jefe o patrocinador para el formulario de alta (R6b). */
export interface CandidatoAlta {
  readonly id: string;
  readonly nombre: string;
  readonly rol: string;
  readonly organizacionId: string;
  readonly puedeSerJefe: boolean;
  readonly puedeSerPatrocinador: boolean;
}

/**
 * Arma la lista de posibles jefes y patrocinadores para el alta (R6b), sobre el
 * conjunto que la RLS de usuarios ya dejó ver a quien administra. No agrega
 * reglas de producto: aplica EXACTAMENTE lo que exige la base, por candidato:
 *   - puedeSerJefe (de un interno): cuenta activa que no sea externo.
 *   - puedeSerPatrocinador (de un externo, N4): cuenta activa que sea interno, o
 *     externo patrocinado por un interno (red de UN nivel). Se EXCLUYE al externo
 *     patrocinado por otro externo.
 * El formulario filtra por la organización del nuevo usuario con organizacionId.
 */
export async function listarCandidatosAlta(
  cliente: Cliente,
): Promise<{ ok: true; candidatos: CandidatoAlta[] } | { ok: false; mensaje: string }> {
  const { data, error } = await cliente
    .from("usuarios")
    .select("id, nombre, rol, activo, jefe_id, sucursal:sucursales!usuarios_sucursal_id_fkey(organizacion_id)")
    .order("nombre");
  if (error) return { ok: false, mensaje: MENSAJE_ERROR_CANDIDATOS };
  const filas = (data ?? []) as unknown as {
    id: string;
    nombre: string;
    rol: string;
    activo: boolean;
    jefe_id: string | null;
    sucursal: { organizacion_id: string } | null;
  }[];
  const rolPorId = new Map(filas.map((f) => [f.id, f.rol]));
  const candidatos = filas.map((f) => {
    const noExterno = f.rol !== "EXTERNO";
    const rolDelJefe = f.jefe_id != null ? rolPorId.get(f.jefe_id) : undefined;
    const jefeEsInterno = rolDelJefe !== undefined && rolDelJefe !== "EXTERNO";
    return {
      id: f.id,
      nombre: f.nombre,
      rol: f.rol,
      organizacionId: f.sucursal?.organizacion_id ?? "",
      puedeSerJefe: f.activo && noExterno,
      puedeSerPatrocinador: f.activo && (noExterno || jefeEsInterno),
    };
  });
  return { ok: true, candidatos };
}

/** El alcance de quien mira las invitaciones (Director su organización; Sistemas todas). */
export interface Alcance {
  readonly sistemas: boolean;
  readonly organizacionId: string | null;
}

/** Una invitación pendiente para la lista de /cuentas (R6b). */
export interface InvitacionPendiente {
  readonly authId: string;
  /** id de la fila de public.usuarios (para casar el distintivo de la tabla); null si RLS no la deja ver. */
  readonly usuarioId: string | null;
  readonly correo: string;
  readonly nombre: string | null;
  readonly rol: string | null;
  readonly sucursalId: string;
  /** Nombre de la sucursal de la fila de usuarios, para la columna; null si no hay fila visible. */
  readonly sucursal: string | null;
  readonly organizacionId: string;
  readonly invitadoEn: string | null;
}

/**
 * Lista las invitaciones pendientes (R6b): junta las crudas de Auth con el
 * alcance de quien mira (un Director solo su organización; Sistemas todas) y el
 * id, nombre, rol y nombre de sucursal de la fila de public.usuarios, leída con
 * la sesión de quien administra (RLS). No muestra pendientes de otra organización.
 * El id (usuarioId) sirve para poner el distintivo «Invitación pendiente» en la
 * fila de la tabla de cuentas.
 */
export async function listarInvitacionesPendientes(
  cliente: Cliente,
  alcance: Alcance,
): Promise<{ ok: true; invitaciones: InvitacionPendiente[] } | { ok: false; mensaje: string }> {
  const crudas = await listarInvitacionesCrudas();
  const enAlcance = alcance.sistemas ? crudas : crudas.filter((c) => c.alta.organizacion_id === alcance.organizacionId);
  if (enAlcance.length === 0) return { ok: true, invitaciones: [] };

  const { data, error } = await cliente
    .from("usuarios")
    .select("id, auth_id, nombre, rol, sucursal:sucursales!usuarios_sucursal_id_fkey(nombre)")
    .in(
      "auth_id",
      enAlcance.map((c) => c.authId),
    );
  if (error) return { ok: false, mensaje: MENSAJE_ERROR_INVITACIONES };
  const filas = (data ?? []) as unknown as {
    id?: string;
    auth_id: string;
    nombre: string;
    rol: string;
    sucursal?: { nombre: string } | null;
  }[];
  const porAuth = new Map(filas.map((f) => [f.auth_id, f]));

  return {
    ok: true,
    invitaciones: enAlcance.map((c) => {
      const fila = porAuth.get(c.authId);
      return {
        authId: c.authId,
        usuarioId: fila?.id ?? null,
        correo: c.correo,
        nombre: fila?.nombre ?? null,
        rol: fila?.rol ?? null,
        sucursalId: c.alta.sucursal_id,
        sucursal: fila?.sucursal?.nombre ?? null,
        organizacionId: c.alta.organizacion_id,
        invitadoEn: c.invitadoEn,
      };
    }),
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
