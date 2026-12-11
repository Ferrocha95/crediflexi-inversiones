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
import { leerParametrosPlan, leerParametrosProyeccion } from "../../../servidor/parametros";
import { leerVersiones, listarProspectosElegibles } from "../../../servidor/planSemanal/proyeccion";
import { leerVersionesPlan } from "../../../servidor/planSemanal/plan";
import {
  bloquesParaVersionNueva,
  copiarSemanaAnterior as moverBloquesUnaSemana,
  debeConfirmarCopia,
  elegirVersionParaCopiar,
  MENSAJES_PLAN,
  mensajeDeErrorPlan,
  validarBloque,
  type CampoBloque,
  type ContextoPlan,
} from "../../../aplicacion/planSemanal/plan";
import { sumarDias } from "../../../aplicacion/pipeline/semana";
import { mensajeDeErrorEnvio, MENSAJES_ENVIO_PLAN } from "../../../aplicacion/envio/planYProyeccion";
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

/*
 * Acciones del plan semanal guardado (rebanada 2). Mismo patrón que las de la
 * proyección: guardia de host, usuarioActual(), validación antes de la base y
 * escritura con la sesión del usuario (RLS con segundo factor, triggers y checks
 * tienen la última palabra). Siempre sobre la semana del plan; nunca se manda
 * ejecutivo_id.
 */

export type RespuestaPlan =
  | { readonly ok: true; readonly omitidos?: number }
  | {
      readonly ok: false;
      readonly mensaje: string;
      readonly errores: Partial<Record<CampoBloque, string>>;
      /** Copiar la semana anterior: el borrador ya tiene bloques y hay que confirmar. */
      readonly confirmar?: true;
    };

const falloPlan = (mensaje: string, errores: Partial<Record<CampoBloque, string>> = {}): RespuestaPlan => ({ ok: false, mensaje, errores });

/** Contexto de validación: semana del plan y listas de la semilla. */
async function contextoPlan(): Promise<ContextoPlan | null> {
  const parametros = await leerParametrosPlan();
  if (!parametros.ok) return null;
  return { semana: semanaDelPlan(new Date()), ...parametros.valor };
}

/**
 * El borrador de la semana del plan: el último si es borrador; si no hay
 * ninguna versión, lo crea. Si la última ya se envió, no se escribe en ella.
 */
async function borradorPlan(
  cliente: Cliente,
  usuarioId: string,
  lunes: string,
): Promise<{ readonly id: string; readonly bloques: readonly { id: string; fecha: string; hora: string }[] } | { readonly error: RespuestaPlan }> {
  const ultima = (await leerVersionesPlan(cliente, usuarioId, lunes)).at(-1);
  if (ultima?.estado === "enviada") return { error: falloPlan(MENSAJES_PLAN.versionEnviada) };
  if (ultima) return { id: ultima.id, bloques: ultima.bloques };
  const { data, error } = await cliente.from("plan_versiones").insert({ semana: lunes }).select("id").single();
  if (error) return { error: falloPlan(mensajeDeErrorPlan(error)) };
  return { id: (data as { id: string }).id, bloques: [] };
}

/**
 * Guarda una celda de la rejilla. Con ¿DÓNDE? y QUÉ, crea o cambia el bloque de
 * esa fecha y hora; con los dos vacíos, la celda queda libre (si había bloque,
 * se borra; un bloque vacío no se guarda).
 */
export async function guardarBloque(entrada: unknown): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);
  const ctx = await contextoPlan();
  if (!ctx) return falloPlan(MENSAJES_PLAN.parametros);
  const r = validarBloque(entrada, ctx);
  if (!r.ok) return falloPlan(r.mensaje, r.errores);
  const { bloque } = r;

  try {
    const cliente = await crearClienteServidor();
    const borrador = await borradorPlan(cliente, usuario.id, ctx.semana.lunes);
    if ("error" in borrador) return borrador.error;
    const existente = borrador.bloques.find((b) => b.fecha === bloque.fecha && b.hora === bloque.hora);

    if (bloque.donde === null || bloque.que === null) {
      if (existente) {
        const { error } = await cliente.from("plan_bloques").delete().eq("id", existente.id);
        if (error) return falloPlan(mensajeDeErrorPlan(error));
      }
    } else if (existente) {
      const { data, error } = await cliente
        .from("plan_bloques")
        .update({ donde: bloque.donde, que: bloque.que })
        .eq("id", existente.id)
        .select("id");
      if (error) return falloPlan(mensajeDeErrorPlan(error));
      if ((data ?? []).length === 0) return falloPlan(MENSAJES_PLAN.bloqueNoEncontrado);
    } else {
      const { error } = await cliente
        .from("plan_bloques")
        .insert({ version_id: borrador.id, fecha: bloque.fecha, hora: bloque.hora, donde: bloque.donde, que: bloque.que });
      if (error) return falloPlan(mensajeDeErrorPlan(error));
    }
  } catch {
    return falloPlan(MENSAJES_PLAN.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}

export async function borrarBloque(id: unknown): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);
  if (!esUuid(id)) return falloPlan(MENSAJES_PLAN.formaInvalida);

  try {
    const cliente = await crearClienteServidor();
    const { data, error } = await cliente.from("plan_bloques").delete().eq("id", id).select("id");
    if (error) return falloPlan(mensajeDeErrorPlan(error));
    if ((data ?? []).length === 0) return falloPlan(MENSAJES_PLAN.bloqueNoEncontrado);
  } catch {
    return falloPlan(MENSAJES_PLAN.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}

/**
 * «Copiar la semana anterior» (decisión de Fernando): toma la última versión
 * enviada de la semana anterior o, si no hay, la última que exista, y mueve sus
 * bloques 7 días. Si el borrador ya tiene bloques, primero responde `confirmar`
 * y no toca nada; con `confirmado === true` los reemplaza. Los bloques que ya no
 * caben (valor fuera de la lista, hora que ya no existe) se omiten y se cuentan.
 */
export async function copiarSemanaAnterior(confirmado: unknown): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);
  if (typeof confirmado !== "boolean") return falloPlan(MENSAJES_PLAN.formaInvalida);
  const ctx = await contextoPlan();
  if (!ctx) return falloPlan(MENSAJES_PLAN.parametros);

  let omitidos = 0;
  try {
    const cliente = await crearClienteServidor();
    const anteriores = await leerVersionesPlan(cliente, usuario.id, sumarDias(ctx.semana.lunes, -7));
    const origen = elegirVersionParaCopiar(anteriores);
    if (!origen || origen.bloques.length === 0) return falloPlan(MENSAJES_PLAN.sinSemanaAnterior);

    const borrador = await borradorPlan(cliente, usuario.id, ctx.semana.lunes);
    if ("error" in borrador) return borrador.error;
    if (debeConfirmarCopia(borrador.bloques) && !confirmado) {
      return { ok: false, mensaje: MENSAJES_PLAN.confirmarReemplazo, errores: {}, confirmar: true };
    }

    const copia = moverBloquesUnaSemana(origen.bloques, ctx);
    omitidos = copia.omitidos;
    if (borrador.bloques.length > 0) {
      const { error } = await cliente.from("plan_bloques").delete().eq("version_id", borrador.id);
      if (error) return falloPlan(mensajeDeErrorPlan(error));
    }
    if (copia.bloques.length > 0) {
      const { error } = await cliente.from("plan_bloques").insert(copia.bloques.map((b) => ({ version_id: borrador.id, ...b })));
      if (error) return falloPlan(mensajeDeErrorPlan(error));
    }
  } catch {
    return falloPlan(MENSAJES_PLAN.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true, omitidos };
}

/** Versión nueva del plan, cuando la última ya se envió: copia sus bloques. */
export async function crearVersionNuevaPlan(): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);

  try {
    const cliente = await crearClienteServidor();
    const lunes = semanaDelPlan(new Date()).lunes;
    const ultima = (await leerVersionesPlan(cliente, usuario.id, lunes)).at(-1);
    if (!ultima || ultima.estado !== "enviada") return falloPlan(MENSAJES_PLAN.sinVersionEnviada);

    const { data, error } = await cliente.from("plan_versiones").insert({ semana: lunes }).select("id").single();
    if (error) return falloPlan(mensajeDeErrorPlan(error));
    const versionId = (data as { id: string }).id;
    const copia = bloquesParaVersionNueva(ultima.bloques).map((b) => ({ version_id: versionId, ...b }));
    if (copia.length > 0) {
      const r = await cliente.from("plan_bloques").insert(copia);
      if (r.error) return falloPlan(mensajeDeErrorPlan(r.error));
    }
  } catch {
    return falloPlan(MENSAJES_PLAN.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true };
}

/*
 * Envío del viernes (rebanada 3). Un solo botón (pregunta 1): envía lo que siga
 * en borrador, primero la proyección y luego el plan, con las funciones de base
 * que ya existen (enviar_proyeccion, enviar_plan), que revisan segundo factor,
 * dueño, borrador y semana del plan. Si la proyección falla, el plan no se
 * intenta; si falla el plan, la proyección queda enviada y se dice cuál faltó.
 * La regla «el plan necesita al menos un bloque» (pregunta 4) vive en la
 * pantalla: la base no la exige y esta acción solo recibe los ids.
 */

export type EnvioParte = "proyeccion" | "plan";

export type RespuestaEnvio =
  | { readonly ok: true; readonly enviados: readonly EnvioParte[] }
  | { readonly ok: false; readonly mensaje: string; readonly enviados: readonly EnvioParte[]; readonly fallo?: EnvioParte };

const falloEnvio = (mensaje: string): RespuestaEnvio => ({ ok: false, mensaje, enviados: [] });

/** { plan, proyeccion }: cada uno, un UUID o null; al menos uno; sin campos de más. */
function esEntradaEnvio(entrada: unknown): entrada is { plan: string | null; proyeccion: string | null } {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) return false;
  const claves = Object.keys(entrada).sort();
  if (claves.length !== 2 || claves[0] !== "plan" || claves[1] !== "proyeccion") return false;
  const { plan, proyeccion } = entrada as Record<string, unknown>;
  const valido = (v: unknown) => v === null || esUuid(v);
  return valido(plan) && valido(proyeccion) && (plan !== null || proyeccion !== null);
}

export async function enviarPlanYProyeccion(entrada: unknown): Promise<RespuestaEnvio> {
  if (!hostAutorizado((await headers()).get("host"))) return falloEnvio(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloEnvio(MENSAJE_SESION_EXPIRADA);
  if (!esEntradaEnvio(entrada)) return falloEnvio(MENSAJES_PLAN.formaInvalida);

  const pasos: { parte: EnvioParte; funcion: "enviar_proyeccion" | "enviar_plan"; version: string | null }[] = [
    { parte: "proyeccion", funcion: "enviar_proyeccion", version: entrada.proyeccion },
    { parte: "plan", funcion: "enviar_plan", version: entrada.plan },
  ];
  const enviados: EnvioParte[] = [];
  try {
    const cliente = await crearClienteServidor();
    for (const paso of pasos) {
      if (paso.version === null) continue;
      const { error } = await cliente.rpc(paso.funcion, { p_version: paso.version });
      if (error) {
        if (enviados.length > 0) revalidar();
        return { ok: false, enviados, fallo: paso.parte, mensaje: mensajeDeErrorEnvio(paso.parte, error) };
      }
      enviados.push(paso.parte);
    }
  } catch {
    if (enviados.length > 0) revalidar();
    return { ok: false, enviados, mensaje: MENSAJES_ENVIO_PLAN.errorBase };
  }
  revalidar();
  return { ok: true, enviados };
}

function revalidar() {
  revalidatePath("/pipeline/envio");
  revalidatePath(RUTA);
  revalidatePath("/");
}
