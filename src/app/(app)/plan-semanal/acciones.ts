"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  esUuid,
  filasParaVersionNueva,
  MENSAJES_PROYECCION,
  mensajeDeErrorProyeccion,
  semanaDelPlan,
  validarFilaProyeccion,
  type CampoProyeccion,
  type FilaValida,
} from "../../../aplicacion/planSemanal/proyeccion";
import { MENSAJE_SESION_EXPIRADA } from "../../../componentes/acceso/textos";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../servidor/guardiaHost";
import { leerParametrosProyeccion } from "../../../servidor/parametros";
import { leerVersiones, listarProspectosElegibles } from "../../../servidor/planSemanal/proyeccion";
import { usuarioActual } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

/*
 * Acciones de la proyección guardada (rebanada 1). Una acción del servidor es
 * un endpoint público, así que cada una, por su cuenta:
 *   1. repite el guardia de host del proxy (no es seguridad real, ver guardiaHost.ts);
 *   2. exige un usuario activo con usuarioActual();
 *   3. valida lo recibido (`unknown`) antes de tocar la base;
 *   4. escribe con la sesión del usuario, así que RLS y los triggers tienen la
 *      última palabra (solo el dueño escribe; una versión enviada no cambia).
 * Siempre sobre la semana del plan (la siguiente). Nunca se manda ejecutivo_id:
 * lo pone la base.
 */

export type RespuestaProyeccion =
  | { readonly ok: true }
  | { readonly ok: false; readonly mensaje: string; readonly errores: Partial<Record<CampoProyeccion, string>> };

const RUTA = "/plan-semanal";

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

const fallo = (mensaje: string, errores: Partial<Record<CampoProyeccion, string>> = {}): RespuestaProyeccion => ({ ok: false, mensaje, errores });

/** Valida la fila sin tocar la base. */
async function validarSinBase(entrada: unknown): Promise<{ readonly fila: FilaValida } | { readonly error: RespuestaProyeccion }> {
  const parametros = await leerParametrosProyeccion();
  if (!parametros.ok) return { error: fallo(MENSAJES_PROYECCION.parametros) };
  const r = validarFilaProyeccion(entrada, { semana: semanaDelPlan(new Date()), opcionesCierre: parametros.valor.opcionesCierre });
  return r.ok ? { fila: r.fila } : { error: fallo(r.mensaje, r.errores) };
}

/** El prospecto debe ser uno activo del usuario (la base lo vuelve a revisar). */
async function prospectoElegible(cliente: Cliente, usuarioId: string, prospectoId: string): Promise<boolean> {
  const elegibles = await listarProspectosElegibles(cliente, usuarioId);
  return elegibles.some((p) => p.id === prospectoId);
}

const columnas = (f: FilaValida) => ({
  prospecto_id: f.prospectoId,
  fecha: f.fecha,
  cantidad: f.cantidad.toFixed(2),
  cierre: f.cierre.toNumber(),
});

export async function crearFilaProyeccion(entrada: unknown): Promise<RespuestaProyeccion> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return fallo(MENSAJE_SESION_EXPIRADA);
  const v = await validarSinBase(entrada);
  if ("error" in v) return v.error;

  try {
    const cliente = await crearClienteServidor();
    if (!(await prospectoElegible(cliente, usuario.id, v.fila.prospectoId))) {
      return fallo(MENSAJES_PROYECCION.revisaCampos, { prospectoId: MENSAJES_PROYECCION.prospectoNoElegible });
    }
    const lunes = semanaDelPlan(new Date()).lunes;
    const versiones = await leerVersiones(cliente, usuario.id, lunes);
    const ultima = versiones.at(-1);
    let versionId: string;
    if (!ultima) {
      const { data, error } = await cliente.from("proyeccion_versiones").insert({ semana: lunes, numero: 1 }).select("id").single();
      if (error) return fallo(mensajeDeErrorProyeccion(error));
      versionId = (data as { id: string }).id;
    } else if (ultima.estado === "enviada") {
      return fallo(MENSAJES_PROYECCION.versionEnviada);
    } else {
      versionId = ultima.id;
    }
    const { error } = await cliente.from("proyeccion_filas").insert({ version_id: versionId, ...columnas(v.fila) });
    if (error) return fallo(mensajeDeErrorProyeccion(error));
  } catch {
    return fallo(MENSAJES_PROYECCION.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}

export async function editarFilaProyeccion(id: unknown, entrada: unknown): Promise<RespuestaProyeccion> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return fallo(MENSAJE_SESION_EXPIRADA);
  if (!esUuid(id)) return fallo(MENSAJES_PROYECCION.formaInvalida);
  const v = await validarSinBase(entrada);
  if ("error" in v) return v.error;

  try {
    const cliente = await crearClienteServidor();
    if (!(await prospectoElegible(cliente, usuario.id, v.fila.prospectoId))) {
      return fallo(MENSAJES_PROYECCION.revisaCampos, { prospectoId: MENSAJES_PROYECCION.prospectoNoElegible });
    }
    const { data, error } = await cliente.from("proyeccion_filas").update(columnas(v.fila)).eq("id", id).select("id");
    if (error) return fallo(mensajeDeErrorProyeccion(error));
    if ((data ?? []).length === 0) return fallo(MENSAJES_PROYECCION.filaNoEncontrada);
  } catch {
    return fallo(MENSAJES_PROYECCION.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}

export async function borrarFilaProyeccion(id: unknown): Promise<RespuestaProyeccion> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return fallo(MENSAJE_SESION_EXPIRADA);
  if (!esUuid(id)) return fallo(MENSAJES_PROYECCION.formaInvalida);

  try {
    const cliente = await crearClienteServidor();
    const { data, error } = await cliente.from("proyeccion_filas").delete().eq("id", id).select("id");
    if (error) return fallo(mensajeDeErrorProyeccion(error));
    if ((data ?? []).length === 0) return fallo(MENSAJES_PROYECCION.filaNoEncontrada);
  } catch {
    return fallo(MENSAJES_PROYECCION.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}

/**
 * Versión nueva de la semana del plan, cuando la última ya se envió: copia sus
 * filas (decisión de Fernando). Las de un prospecto archivado desde entonces no
 * se copian, porque la base ya no lo acepta como inversionista; en la versión
 * enviada se quedan.
 */
export async function crearVersionNueva(): Promise<RespuestaProyeccion> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return fallo(MENSAJE_SESION_EXPIRADA);

  try {
    const cliente = await crearClienteServidor();
    const lunes = semanaDelPlan(new Date()).lunes;
    const ultima = (await leerVersiones(cliente, usuario.id, lunes)).at(-1);
    if (!ultima || ultima.estado !== "enviada") return fallo(MENSAJES_PROYECCION.sinVersionEnviada);

    const { data, error } = await cliente
      .from("proyeccion_versiones")
      .insert({ semana: lunes, numero: ultima.numero + 1 })
      .select("id")
      .single();
    if (error) return fallo(mensajeDeErrorProyeccion(error));
    const versionId = (data as { id: string }).id;

    const copia = filasParaVersionNueva(ultima.filas.filter((f) => !f.prospectoArchivado)).map((f) => ({
      version_id: versionId,
      prospecto_id: f.prospectoId,
      fecha: f.fecha,
      cantidad: f.cantidad,
      cierre: Number(f.cierre),
    }));
    if (copia.length > 0) {
      const r = await cliente.from("proyeccion_filas").insert(copia);
      if (r.error) return fallo(mensajeDeErrorProyeccion(r.error));
    }
  } catch {
    return fallo(MENSAJES_PROYECCION.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}
