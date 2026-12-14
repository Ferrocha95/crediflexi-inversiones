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
import { listarEquipoEditable } from "../../../servidor/planSemanal/equipo";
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
import { usuarioActual, type UsuarioSesion } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

/*
 * Acciones de la proyección guardada (rebanada 1). Una acción del servidor es
 * un endpoint público, así que cada una, por su cuenta:
 *   1. repite el guardia de host del proxy (no es seguridad real, ver guardiaHost.ts);
 *   2. exige un usuario activo con usuarioActual();
 *   3. valida lo recibido (`unknown`) antes de tocar la base;
 *   4. escribe con la sesión del usuario, así que RLS y los triggers tienen la
 *      última palabra (una versión enviada no cambia).
 * Siempre sobre la semana del plan (la siguiente).
 *
 * Rebanada 4 (tramo 2): el gerente (cadena de mando) y el Director Regional (su
 * organización) también escriben la semana de un ejecutivo de su equipo. Las
 * acciones que crean o eligen la versión reciben `ejecutivoId` como argumento
 * aparte (nunca dentro de la fila o del bloque): si no viene, es la semana
 * propia, igual que antes. Si viene, se revisa con listarEquipoEditable antes de
 * escribir, y ejecutivo_id se manda SOLO al crear la versión de esa persona; la
 * base vuelve a revisar el ámbito (privado.puede_editar_semana_de). Editar o
 * borrar una fila o un bloque solo manda el id: RLS decide. El envío no cambia:
 * solo el dueño envía.
 */

export type RespuestaProyeccion =
  | { readonly ok: true }
  | { readonly ok: false; readonly mensaje: string; readonly errores: Partial<Record<CampoProyeccion, string>> };

const RUTA = "/plan-semanal";

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

const fallo = (mensaje: string, errores: Partial<Record<CampoProyeccion, string>> = {}): RespuestaProyeccion => ({ ok: false, mensaje, errores });

/** De quién es la semana que se escribe: la propia o la de alguien del equipo. */
interface Dueno {
  readonly id: string;
  readonly propio: boolean;
}

/** `ejecutivoId` ausente = la semana propia; si viene, tiene que ser un UUID (se revisa antes de la base). */
function formaDelEjecutivo(usuario: UsuarioSesion, ejecutivoId: unknown): Dueno | null {
  if (ejecutivoId === undefined || ejecutivoId === usuario.id) return { id: usuario.id, propio: true };
  return esUuid(ejecutivoId) ? { id: ejecutivoId, propio: false } : null;
}

/** La semana de otra persona solo si está en el equipo de quien escribe (la base lo vuelve a revisar). */
async function enMiEquipo(cliente: Cliente, usuario: UsuarioSesion, dueno: Dueno): Promise<boolean> {
  if (dueno.propio) return true;
  return (await listarEquipoEditable(cliente, usuario)).some((p) => p.id === dueno.id);
}

/** Columnas de una versión nueva: ejecutivo_id solo cuando es de otra persona (si es propia, lo pone la base). */
const deQuien = (dueno: Dueno) => (dueno.propio ? {} : { ejecutivo_id: dueno.id });

/** P2: un 42501 al escribir para otra persona se dice como «fuera del equipo». */
const errorProyeccion = (error: { readonly code?: string; readonly message?: string }, dueno: Dueno): RespuestaProyeccion =>
  fallo(!dueno.propio && error.code === "42501" ? MENSAJES_PROYECCION.fueraDelEquipo : mensajeDeErrorProyeccion(error));

/** P1: si el prospecto no es del dueño, el mensaje dice de quién es el pipeline. */
const prospectoNoElegible = (dueno: Dueno): RespuestaProyeccion =>
  fallo(MENSAJES_PROYECCION.revisaCampos, {
    prospectoId: dueno.propio ? MENSAJES_PROYECCION.prospectoNoElegible : MENSAJES_PROYECCION.prospectoNoElegibleEquipo,
  });

/** Valida la fila sin tocar la base. */
async function validarSinBase(entrada: unknown): Promise<{ readonly fila: FilaValida } | { readonly error: RespuestaProyeccion }> {
  const parametros = await leerParametrosProyeccion();
  if (!parametros.ok) return { error: fallo(MENSAJES_PROYECCION.parametros) };
  const r = validarFilaProyeccion(entrada, { semana: semanaDelPlan(new Date()), opcionesCierre: parametros.valor.opcionesCierre });
  return r.ok ? { fila: r.fila } : { error: fallo(r.mensaje, r.errores) };
}

/** El prospecto debe ser uno activo del dueño de la semana (la base lo vuelve a revisar). */
async function prospectoElegible(cliente: Cliente, duenoId: string, prospectoId: string): Promise<boolean> {
  const elegibles = await listarProspectosElegibles(cliente, duenoId);
  return elegibles.some((p) => p.id === prospectoId);
}

const columnas = (f: FilaValida) => ({
  prospecto_id: f.prospectoId,
  fecha: f.fecha,
  cantidad: f.cantidad.toFixed(2),
  cierre: f.cierre.toNumber(),
});

export async function crearFilaProyeccion(entrada: unknown, ejecutivoId?: unknown): Promise<RespuestaProyeccion> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return fallo(MENSAJE_SESION_EXPIRADA);
  const dueno = formaDelEjecutivo(usuario, ejecutivoId);
  if (!dueno) return fallo(MENSAJES_PROYECCION.formaInvalida);
  const v = await validarSinBase(entrada);
  if ("error" in v) return v.error;

  try {
    const cliente = await crearClienteServidor();
    if (!(await enMiEquipo(cliente, usuario, dueno))) return fallo(MENSAJES_PROYECCION.fueraDelEquipo);
    if (!(await prospectoElegible(cliente, dueno.id, v.fila.prospectoId))) return prospectoNoElegible(dueno);
    const lunes = semanaDelPlan(new Date()).lunes;
    const versiones = await leerVersiones(cliente, dueno.id, lunes);
    const ultima = versiones.at(-1);
    let versionId: string;
    if (!ultima) {
      const { data, error } = await cliente
        .from("proyeccion_versiones")
        .insert({ semana: lunes, numero: 1, ...deQuien(dueno) })
        .select("id")
        .single();
      if (error) return errorProyeccion(error, dueno);
      versionId = (data as { id: string }).id;
    } else if (ultima.estado === "enviada") {
      return fallo(MENSAJES_PROYECCION.versionEnviada);
    } else {
      versionId = ultima.id;
    }
    const { error } = await cliente.from("proyeccion_filas").insert({ version_id: versionId, ...columnas(v.fila) });
    if (error) return errorProyeccion(error, dueno);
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
    // El inversionista se revisa contra el dueño de la VERSIÓN de la fila, no
    // contra quien edita (defecto 1): el superior edita filas de su ejecutivo.
    const leida = await cliente.from("proyeccion_filas").select("id, version:proyeccion_versiones(ejecutivo_id)").eq("id", id).maybeSingle();
    if (leida.error) return fallo(mensajeDeErrorProyeccion(leida.error));
    const duenoId = (leida.data as { version: { ejecutivo_id: string } | null } | null)?.version?.ejecutivo_id;
    if (!duenoId) return fallo(MENSAJES_PROYECCION.filaNoEncontrada);
    const dueno: Dueno = { id: duenoId, propio: duenoId === usuario.id };
    if (!(await prospectoElegible(cliente, dueno.id, v.fila.prospectoId))) return prospectoNoElegible(dueno);
    const { data, error } = await cliente.from("proyeccion_filas").update(columnas(v.fila)).eq("id", id).select("id");
    if (error) return errorProyeccion(error, dueno);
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
export async function crearVersionNueva(ejecutivoId?: unknown): Promise<RespuestaProyeccion> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return fallo(MENSAJE_SESION_EXPIRADA);
  const dueno = formaDelEjecutivo(usuario, ejecutivoId);
  if (!dueno) return fallo(MENSAJES_PROYECCION.formaInvalida);

  try {
    const cliente = await crearClienteServidor();
    if (!(await enMiEquipo(cliente, usuario, dueno))) return fallo(MENSAJES_PROYECCION.fueraDelEquipo);
    const lunes = semanaDelPlan(new Date()).lunes;
    const ultima = (await leerVersiones(cliente, dueno.id, lunes)).at(-1);
    if (!ultima || ultima.estado !== "enviada") return fallo(MENSAJES_PROYECCION.sinVersionEnviada);

    const { data, error } = await cliente
      .from("proyeccion_versiones")
      .insert({ semana: lunes, numero: ultima.numero + 1, ...deQuien(dueno) })
      .select("id")
      .single();
    if (error) return errorProyeccion(error, dueno);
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
      if (r.error) return errorProyeccion(r.error, dueno);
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
 * tienen la última palabra). Siempre sobre la semana del plan. Rebanada 4: el
 * superior escribe la semana de su equipo con `ejecutivoId` aparte, igual que
 * en la proyección (ver arriba).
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

/** P2: un 42501 al escribir para otra persona se dice como «fuera del equipo». */
const errorPlan = (error: { readonly code?: string; readonly message?: string }, dueno: Dueno): RespuestaPlan =>
  falloPlan(!dueno.propio && error.code === "42501" ? MENSAJES_PLAN.fueraDelEquipo : mensajeDeErrorPlan(error));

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
  dueno: Dueno,
  lunes: string,
): Promise<{ readonly id: string; readonly bloques: readonly { id: string; fecha: string; hora: string }[] } | { readonly error: RespuestaPlan }> {
  const ultima = (await leerVersionesPlan(cliente, dueno.id, lunes)).at(-1);
  if (ultima?.estado === "enviada") return { error: falloPlan(MENSAJES_PLAN.versionEnviada) };
  if (ultima) return { id: ultima.id, bloques: ultima.bloques };
  const { data, error } = await cliente.from("plan_versiones").insert({ semana: lunes, ...deQuien(dueno) }).select("id").single();
  if (error) return { error: errorPlan(error, dueno) };
  return { id: (data as { id: string }).id, bloques: [] };
}

/**
 * Guarda una celda de la rejilla. Con ¿DÓNDE? y QUÉ, crea o cambia el bloque de
 * esa fecha y hora; con los dos vacíos, la celda queda libre (si había bloque,
 * se borra; un bloque vacío no se guarda).
 */
export async function guardarBloque(entrada: unknown, ejecutivoId?: unknown): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);
  const dueno = formaDelEjecutivo(usuario, ejecutivoId);
  if (!dueno) return falloPlan(MENSAJES_PLAN.formaInvalida);
  const ctx = await contextoPlan();
  if (!ctx) return falloPlan(MENSAJES_PLAN.parametros);
  const r = validarBloque(entrada, ctx);
  if (!r.ok) return falloPlan(r.mensaje, r.errores);
  const { bloque } = r;

  try {
    const cliente = await crearClienteServidor();
    if (!(await enMiEquipo(cliente, usuario, dueno))) return falloPlan(MENSAJES_PLAN.fueraDelEquipo);
    const borrador = await borradorPlan(cliente, dueno, ctx.semana.lunes);
    if ("error" in borrador) return borrador.error;
    const existente = borrador.bloques.find((b) => b.fecha === bloque.fecha && b.hora === bloque.hora);

    if (bloque.donde === null || bloque.que === null) {
      if (existente) {
        const { error } = await cliente.from("plan_bloques").delete().eq("id", existente.id);
        if (error) return errorPlan(error, dueno);
      }
    } else if (existente) {
      const { data, error } = await cliente
        .from("plan_bloques")
        .update({ donde: bloque.donde, que: bloque.que })
        .eq("id", existente.id)
        .select("id");
      if (error) return errorPlan(error, dueno);
      if ((data ?? []).length === 0) return falloPlan(MENSAJES_PLAN.bloqueNoEncontrado);
    } else {
      const { error } = await cliente
        .from("plan_bloques")
        .insert({ version_id: borrador.id, fecha: bloque.fecha, hora: bloque.hora, donde: bloque.donde, que: bloque.que });
      if (error) return errorPlan(error, dueno);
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
export async function copiarSemanaAnterior(confirmado: unknown, ejecutivoId?: unknown): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);
  if (typeof confirmado !== "boolean") return falloPlan(MENSAJES_PLAN.formaInvalida);
  const dueno = formaDelEjecutivo(usuario, ejecutivoId);
  if (!dueno) return falloPlan(MENSAJES_PLAN.formaInvalida);
  const ctx = await contextoPlan();
  if (!ctx) return falloPlan(MENSAJES_PLAN.parametros);

  let omitidos = 0;
  try {
    const cliente = await crearClienteServidor();
    if (!(await enMiEquipo(cliente, usuario, dueno))) return falloPlan(MENSAJES_PLAN.fueraDelEquipo);
    const anteriores = await leerVersionesPlan(cliente, dueno.id, sumarDias(ctx.semana.lunes, -7));
    const origen = elegirVersionParaCopiar(anteriores);
    if (!origen || origen.bloques.length === 0) return falloPlan(MENSAJES_PLAN.sinSemanaAnterior);

    const borrador = await borradorPlan(cliente, dueno, ctx.semana.lunes);
    if ("error" in borrador) return borrador.error;
    if (debeConfirmarCopia(borrador.bloques) && !confirmado) {
      return { ok: false, mensaje: MENSAJES_PLAN.confirmarReemplazo, errores: {}, confirmar: true };
    }

    const copia = moverBloquesUnaSemana(origen.bloques, ctx);
    omitidos = copia.omitidos;
    if (borrador.bloques.length > 0) {
      const { error } = await cliente.from("plan_bloques").delete().eq("version_id", borrador.id);
      if (error) return errorPlan(error, dueno);
    }
    if (copia.bloques.length > 0) {
      const { error } = await cliente.from("plan_bloques").insert(copia.bloques.map((b) => ({ version_id: borrador.id, ...b })));
      if (error) return errorPlan(error, dueno);
    }
  } catch {
    return falloPlan(MENSAJES_PLAN.errorBase);
  }
  revalidatePath(RUTA);
  return { ok: true, omitidos };
}

/** Versión nueva del plan, cuando la última ya se envió: copia sus bloques. */
export async function crearVersionNuevaPlan(ejecutivoId?: unknown): Promise<RespuestaPlan> {
  if (!hostAutorizado((await headers()).get("host"))) return falloPlan(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (!usuario) return falloPlan(MENSAJE_SESION_EXPIRADA);
  const dueno = formaDelEjecutivo(usuario, ejecutivoId);
  if (!dueno) return falloPlan(MENSAJES_PLAN.formaInvalida);

  try {
    const cliente = await crearClienteServidor();
    if (!(await enMiEquipo(cliente, usuario, dueno))) return falloPlan(MENSAJES_PLAN.fueraDelEquipo);
    const lunes = semanaDelPlan(new Date()).lunes;
    const ultima = (await leerVersionesPlan(cliente, dueno.id, lunes)).at(-1);
    if (!ultima || ultima.estado !== "enviada") return falloPlan(MENSAJES_PLAN.sinVersionEnviada);

    const { data, error } = await cliente.from("plan_versiones").insert({ semana: lunes, ...deQuien(dueno) }).select("id").single();
    if (error) return errorPlan(error, dueno);
    const versionId = (data as { id: string }).id;
    const copia = bloquesParaVersionNueva(ultima.bloques).map((b) => ({ version_id: versionId, ...b }));
    if (copia.length > 0) {
      const r = await cliente.from("plan_bloques").insert(copia);
      if (r.error) return errorPlan(r.error, dueno);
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
 * La regla «el plan necesita al menos un bloque» (pregunta 4) la exige la
 * pantalla y, desde la migración 20261210150000_plan_envio_con_bloques, también
 * la base; esta acción solo recibe los ids. Rebanada 4: no cambia; si la llama
 * un superior, la base la rechaza (solo el dueño envía).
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
