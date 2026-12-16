"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { puedeEditarCarteraDe, puedeTenerCartera } from "../../../aplicacion/carteraPropia/acceso";
import { validarCliente, validarInversion } from "../../../aplicacion/carteraPropia/modelo";
import { MENSAJES_ACCIONES, mensajeDeErrorCartera } from "../../../aplicacion/carteraPropia/textos";
import { MENSAJE_FORMA_INVALIDA, validarId } from "../../../aplicacion/pipeline/entrada";
import { MENSAJE_SESION_EXPIRADA } from "../../../componentes/acceso/textos";
import { leerDuenoCliente } from "../../../servidor/carteraPropia/lecturas";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../servidor/guardiaHost";
import { usuarioActual, type UsuarioSesion } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

/*
 * Acciones de la cartera propia (Clientes). Una acción del servidor es un
 * endpoint público, así que cada una, por su cuenta:
 *   1. repite el guardia de host del proxy;
 *   2. exige un usuario activo con usuarioActual();
 *   3. revisa el rol en el servidor: solo EJECUTIVO y EXTERNO escriben
 *      (decisión e); gerente y director solo leen su cadena;
 *   4. valida lo recibido (`unknown`) con Zod y con las funciones puras;
 *   5. escribe con la sesión del usuario, así que RLS tiene la última palabra.
 * Nunca se manda ejecutivo_id ni folio: los pone la base. Nadie borra: se
 * archiva, y solo el dueño. El monto viaja como texto, nunca como number.
 *
 * El alta de un cliente con su primera inversión es atómica (todo o nada):
 * crearClienteConInversion llama a public.crear_cliente_con_inversion.
 */

export type ErroresCartera = Partial<Record<string, string>>;

export type RespuestaCartera =
  | { readonly ok: true; readonly id: string; readonly mensaje?: undefined; readonly errores?: undefined }
  | { readonly ok: false; readonly mensaje: string; readonly errores: ErroresCartera };

const RUTA = "/clientes";

const ESQUEMA_CLIENTE = z.strictObject({ nombre: z.string(), telefono: z.string(), notas: z.string() });
const ESQUEMA_INVERSION = z.strictObject({
  monto: z.string(),
  fechaVencimiento: z.string(),
  fechaDeposito: z.string().nullable(),
});

const fallo = (mensaje: string, errores: ErroresCartera = {}): RespuestaCartera => ({ ok: false, mensaje, errores });

/**
 * Host, sesión y rol, antes de tocar la base. El host y la sesión se revisan
 * en el cuerpo de cada acción (tests/unit/acceso/guardias.test.ts lo exige);
 * aquí solo el rol: sin cartera propia, se niega.
 */
function revisarRol(usuario: UsuarioSesion | null): RespuestaCartera | null {
  if (usuario === null) return fallo(MENSAJE_SESION_EXPIRADA);
  return puedeTenerCartera(usuario) ? null : fallo(MENSAJES_ACCIONES.sinCartera);
}

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

/** El cliente existe para el usuario y es suyo. null si puede seguir. */
async function revisarDueno(
  base: Cliente,
  usuario: UsuarioSesion,
  id: string,
  soloDueno: string,
): Promise<{ readonly error: RespuestaCartera } | { readonly error: null; readonly archivado: boolean }> {
  let dueno;
  try {
    dueno = await leerDuenoCliente(base, id);
  } catch {
    return { error: fallo(MENSAJES_ACCIONES.errorDesconocido) };
  }
  if (dueno === null) return { error: fallo(MENSAJES_ACCIONES.clienteNoEncontrado) };
  if (!puedeEditarCarteraDe(usuario, dueno.ejecutivoId)) return { error: fallo(soloDueno) };
  return { error: null, archivado: dueno.archivadoEn !== null };
}

export async function crearCliente(entrada: unknown): Promise<RespuestaCartera> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  const sinAcceso = revisarRol(usuario);
  if (sinAcceso !== null || usuario === null) return sinAcceso ?? fallo(MENSAJE_SESION_EXPIRADA);
  const forma = ESQUEMA_CLIENTE.safeParse(entrada);
  if (!forma.success) return fallo(MENSAJE_FORMA_INVALIDA);
  const v = validarCliente(forma.data);
  if (!v.ok) return fallo(MENSAJES_ACCIONES.revisaCampos, v.errores);

  const base = await crearClienteServidor();
  const { data, error } = await base.from("cartera_clientes").insert(v.valor).select("id").single();
  if (error) return fallo(mensajeDeErrorCartera(error));
  revalidatePath(RUTA);
  return { ok: true, id: data.id as string };
}

export async function editarCliente(id: unknown, entrada: unknown): Promise<RespuestaCartera> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  const sinAcceso = revisarRol(usuario);
  if (sinAcceso !== null || usuario === null) return sinAcceso ?? fallo(MENSAJE_SESION_EXPIRADA);
  const clienteId = validarId(id);
  if (clienteId === null) return fallo(MENSAJE_FORMA_INVALIDA);
  const forma = ESQUEMA_CLIENTE.safeParse(entrada);
  if (!forma.success) return fallo(MENSAJE_FORMA_INVALIDA);
  const v = validarCliente(forma.data);
  if (!v.ok) return fallo(MENSAJES_ACCIONES.revisaCampos, v.errores);

  const base = await crearClienteServidor();
  const revision = await revisarDueno(base, usuario, clienteId, MENSAJES_ACCIONES.soloDuenoEditar);
  if (revision.error !== null) return revision.error;
  if (revision.archivado) return fallo(MENSAJES_ACCIONES.clienteArchivado);

  const { data, error } = await base.from("cartera_clientes").update(v.valor).eq("id", clienteId).is("archivado_en", null).select("id");
  if (error) return fallo(mensajeDeErrorCartera(error));
  if (data.length === 0) return fallo(MENSAJES_ACCIONES.clienteNoEncontrado);
  revalidatePath(RUTA);
  return { ok: true, id: clienteId };
}

export async function archivarCliente(id: unknown): Promise<RespuestaCartera> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  const sinAcceso = revisarRol(usuario);
  if (sinAcceso !== null || usuario === null) return sinAcceso ?? fallo(MENSAJE_SESION_EXPIRADA);
  const clienteId = validarId(id);
  if (clienteId === null) return fallo(MENSAJE_FORMA_INVALIDA);

  const base = await crearClienteServidor();
  const revision = await revisarDueno(base, usuario, clienteId, MENSAJES_ACCIONES.soloDuenoArchivar);
  if (revision.error !== null) return revision.error;
  if (revision.archivado) return { ok: true, id: clienteId };

  // La hora la pone la base (fijar_archivado_en).
  const { data, error } = await base.from("cartera_clientes").update({ archivado_en: new Date().toISOString() }).eq("id", clienteId).select("id");
  if (error) return fallo(mensajeDeErrorCartera(error));
  if (data.length === 0) return fallo(MENSAJES_ACCIONES.clienteNoEncontrado);
  revalidatePath(RUTA);
  return { ok: true, id: clienteId };
}

export async function crearInversion(clienteId: unknown, entrada: unknown): Promise<RespuestaCartera> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  const sinAcceso = revisarRol(usuario);
  if (sinAcceso !== null || usuario === null) return sinAcceso ?? fallo(MENSAJE_SESION_EXPIRADA);
  const id = validarId(clienteId);
  if (id === null) return fallo(MENSAJE_FORMA_INVALIDA);
  const forma = ESQUEMA_INVERSION.safeParse(entrada);
  if (!forma.success) return fallo(MENSAJE_FORMA_INVALIDA);
  const v = validarInversion(forma.data);
  if (!v.ok) return fallo(MENSAJES_ACCIONES.revisaCampos, v.errores);

  // El cliente ajeno o archivado lo rechaza la base (RLS, 42501).
  const base = await crearClienteServidor();
  const { data, error } = await base
    .from("cartera_inversiones")
    .insert({
      cliente_id: id,
      monto: v.valor.monto.toFixed(2),
      fecha_vencimiento: v.valor.fechaVencimiento,
      fecha_deposito: v.valor.fechaDeposito,
    })
    .select("id")
    .single();
  if (error) return fallo(mensajeDeErrorCartera(error, MENSAJES_ACCIONES.sinPermisoInversion));
  revalidatePath(RUTA);
  return { ok: true, id: data.id as string };
}

export async function archivarInversion(id: unknown): Promise<RespuestaCartera> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  const sinAcceso = revisarRol(usuario);
  if (sinAcceso !== null || usuario === null) return sinAcceso ?? fallo(MENSAJE_SESION_EXPIRADA);
  const inversionId = validarId(id);
  if (inversionId === null) return fallo(MENSAJE_FORMA_INVALIDA);

  // Solo el dueño de un cliente activo la toca: lo decide la base (RLS); 0 filas
  // es «no se encontró».
  const base = await crearClienteServidor();
  const { data, error } = await base.from("cartera_inversiones").update({ archivado_en: new Date().toISOString() }).eq("id", inversionId).select("id");
  if (error) return fallo(mensajeDeErrorCartera(error));
  if (data.length === 0) return fallo(MENSAJES_ACCIONES.inversionNoEncontrada);
  revalidatePath(RUTA);
  return { ok: true, id: inversionId };
}

const ESQUEMA_ALTA = z.strictObject({ cliente: ESQUEMA_CLIENTE, inversion: ESQUEMA_INVERSION });

/**
 * Alta atómica del cliente con su primera inversión (decisión de Fernando del
 * 16/12/2026): todo o nada. Valida los dos antes de la base y los guarda con
 * una sola llamada a public.crear_cliente_con_inversion (migración
 * 20261216130000), que corre con los permisos del usuario y en una sola
 * transacción.
 */
export async function crearClienteConInversion(entrada: unknown): Promise<RespuestaCartera> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  const sinAcceso = revisarRol(usuario);
  if (sinAcceso !== null || usuario === null) return sinAcceso ?? fallo(MENSAJE_SESION_EXPIRADA);
  const forma = ESQUEMA_ALTA.safeParse(entrada);
  if (!forma.success) return fallo(MENSAJE_FORMA_INVALIDA);
  const cliente = validarCliente(forma.data.cliente);
  const inversion = validarInversion(forma.data.inversion);
  if (!cliente.ok || !inversion.ok) {
    return fallo(MENSAJES_ACCIONES.revisaCampos, { ...(cliente.ok ? {} : cliente.errores), ...(inversion.ok ? {} : inversion.errores) });
  }

  const base = await crearClienteServidor();
  const { data, error } = await base.rpc("crear_cliente_con_inversion", {
    p_nombre: cliente.valor.nombre,
    p_telefono: cliente.valor.telefono,
    p_notas: cliente.valor.notas,
    p_monto: inversion.valor.monto.toFixed(2),
    p_fecha_vencimiento: inversion.valor.fechaVencimiento,
    p_fecha_deposito: inversion.valor.fechaDeposito,
  });
  if (error) return fallo(mensajeDeErrorCartera(error));
  revalidatePath(RUTA);
  return { ok: true, id: data as string };
}
