import { sumarDias, type Semana } from "../pipeline/semana";

/**
 * Rebanada 2, «Plan semanal guardado» (plan: C:\dev\informes\rebanada2_plan_guardado.md;
 * decisiones de Fernando del 10/12/2026). Funciones PURAS de la rejilla del plan:
 *  - lunes a viernes de la semana del plan (la siguiente) × las horas de la semilla;
 *  - cada bloque va vacío (libre, no se guarda) o con ¿DÓNDE? y QUÉ, ambos de
 *    listas cerradas que llegan de la semilla (no viven aquí: regla 4);
 *  - «Copiar la semana anterior»: la última versión enviada o, si no hay, la
 *    última que exista; si el borrador ya tiene bloques, se pide confirmación;
 *  - una versión nueva copia los bloques de la enviada.
 * La base exige las mismas reglas (migración plan_semanal); esto da el mensaje en
 * español antes de llegar a ella.
 */

export const MENSAJES_PLAN = {
  formaInvalida: "La solicitud no tiene la forma esperada; recarga la página e inténtalo de nuevo.",
  revisaCampos: "Hay datos por corregir; revisa los campos marcados.",
  fechaFalta: "Falta la fecha del bloque.",
  fechaInvalida: "La fecha del bloque no es válida; recarga la página e inténtalo de nuevo.",
  fechaFueraDeSemana: "El bloque debe caer de lunes a viernes de la semana del plan.",
  horaNoPermitida: "La hora debe ser una de las horas del plan (de hora en hora, sin medias horas).",
  dondeFalta: "Elige ¿dónde?, o deja el bloque vacío.",
  queFalta: "Elige qué vas a hacer, o deja el bloque vacío.",
  dondeNoPermitido: "Elige ¿dónde? de la lista de opciones.",
  queNoPermitido: "Elige qué vas a hacer de la lista de opciones.",
  versionEnviada: "Este plan ya se envió y no se puede cambiar; crea una versión nueva para corregirlo.",
  sinVersionEnviada: "No hay una versión enviada de esta semana que copiar; sigue editando la que tienes.",
  sinSemanaAnterior: "No hay un plan de la semana anterior que copiar.",
  confirmarReemplazo: "Tu borrador ya tiene bloques: copiar la semana anterior los reemplaza. Confirma para seguir.",
  bloqueNoEncontrado: "No se encontró ese bloque. Puede que ya se haya borrado o que no sea tuyo; recarga la página.",
  parametros: "No se pudieron leer las listas del plan. Avisa a Sistemas.",
  errorBase: "No se pudo guardar el plan. Inténtalo de nuevo; si sigue pasando, avisa a Sistemas.",
  /** Rebanada 4: el ejecutivo elegido no está en el equipo de quien escribe (P2: también un 42501 al escribir para otro). */
  fueraDelEquipo: "Ese ejecutivo no está en tu equipo. Elige a alguien de la lista.",
  /** Rebanada 4: el ejecutivo y su superior crearon el borrador al mismo tiempo (índice plan_versiones_un_borrador). */
  borradorEnCurso: "Alguien más acaba de empezar este plan. Recarga la página para ver el borrador.",
} as const;

export type CampoBloque = "fecha" | "hora" | "donde" | "que";

/** Lo que manda la rejilla: todo como texto; ¿DÓNDE? y QUÉ vacíos = bloque libre. */
export interface EntradaBloque {
  readonly fecha: string;
  readonly hora: string;
  readonly donde: string;
  readonly que: string;
}

export interface BloqueValido {
  readonly fecha: string;
  readonly hora: string;
  /** null en los dos = bloque vacío (no se guarda; si existía, se borra). */
  readonly donde: string | null;
  readonly que: string | null;
}

export interface ContextoPlan {
  readonly semana: Semana;
  /** De la semilla (plan_semanal). */
  readonly lugares: readonly string[];
  readonly tareas: readonly string[];
  readonly horas: readonly string[];
}

export type ResultadoBloque =
  | { readonly ok: true; readonly bloque: BloqueValido }
  | { readonly ok: false; readonly mensaje: string; readonly errores: Partial<Record<CampoBloque, string>> };

/** Un bloque guardado, como lo lee la app (hora "HH:MM"). */
export interface BloqueGuardado {
  readonly id: string;
  readonly fecha: string;
  readonly hora: string;
  readonly donde: string;
  readonly que: string;
}

const CLAVES_BLOQUE: readonly CampoBloque[] = ["fecha", "hora", "donde", "que"];
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ETIQUETAS_DIAS = ["LUN", "MAR", "MIÉ", "JUE", "VIE"] as const;

function fechaExiste(iso: string): boolean {
  const [a, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

/** ¿Tiene exactamente los cuatro campos, todos texto? */
export function esEntradaBloque(entrada: unknown): entrada is EntradaBloque {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) return false;
  const claves = Object.keys(entrada);
  if (claves.length !== CLAVES_BLOQUE.length || !CLAVES_BLOQUE.every((c) => claves.includes(c))) return false;
  return CLAVES_BLOQUE.every((c) => typeof (entrada as Record<string, unknown>)[c] === "string");
}

/** Valida un bloque. Es pura. */
export function validarBloque(entrada: unknown, ctx: ContextoPlan): ResultadoBloque {
  if (!esEntradaBloque(entrada)) return { ok: false, mensaje: MENSAJES_PLAN.formaInvalida, errores: {} };
  const errores: Partial<Record<CampoBloque, string>> = {};

  const fecha = entrada.fecha.trim();
  if (fecha === "") errores.fecha = MENSAJES_PLAN.fechaFalta;
  else if (!RE_FECHA.test(fecha) || !fechaExiste(fecha)) errores.fecha = MENSAJES_PLAN.fechaInvalida;
  else if (fecha < ctx.semana.lunes || fecha > ctx.semana.viernes) errores.fecha = MENSAJES_PLAN.fechaFueraDeSemana;

  const hora = entrada.hora.trim();
  if (!ctx.horas.includes(hora)) errores.hora = MENSAJES_PLAN.horaNoPermitida;

  const donde = entrada.donde.trim();
  const que = entrada.que.trim();
  const vacio = donde === "" && que === "";
  if (!vacio) {
    if (donde === "") errores.donde = MENSAJES_PLAN.dondeFalta;
    else if (!ctx.lugares.includes(donde)) errores.donde = MENSAJES_PLAN.dondeNoPermitido;
    if (que === "") errores.que = MENSAJES_PLAN.queFalta;
    else if (!ctx.tareas.includes(que)) errores.que = MENSAJES_PLAN.queNoPermitido;
  }

  if (Object.keys(errores).length > 0) return { ok: false, mensaje: MENSAJES_PLAN.revisaCampos, errores };
  return { ok: true, bloque: { fecha, hora, donde: vacio ? null : donde, que: vacio ? null : que } };
}

export interface CeldaPlan {
  readonly fecha: string;
  readonly hora: string;
  /** null = celda vacía (sin bloque guardado). */
  readonly id: string | null;
  readonly donde: string | null;
  readonly que: string | null;
}

export interface RejillaPlan {
  readonly dias: readonly { readonly fecha: string; readonly etiqueta: string }[];
  readonly filas: readonly { readonly hora: string; readonly celdas: readonly CeldaPlan[] }[];
  /** Bloques que no caben en la rejilla (otra fecha u otra hora): no se pierden en silencio. */
  readonly fueraDeRejilla: readonly BloqueGuardado[];
}

/** Días × horas, con cada bloque en su celda. Es pura. */
export function armarRejilla(semana: Semana, horas: readonly string[], bloques: readonly BloqueGuardado[]): RejillaPlan {
  const dias = ETIQUETAS_DIAS.map((etiqueta, i) => ({ fecha: sumarDias(semana.lunes, i), etiqueta }));
  const porCelda = new Map(bloques.map((b) => [`${b.fecha}|${b.hora}`, b]));
  const usados = new Set<string>();
  const filas = horas.map((hora) => ({
    hora,
    celdas: dias.map(({ fecha }): CeldaPlan => {
      const b = porCelda.get(`${fecha}|${hora}`);
      if (!b) return { fecha, hora, id: null, donde: null, que: null };
      usados.add(b.id);
      return { fecha, hora, id: b.id, donde: b.donde, que: b.que };
    }),
  }));
  return { dias, filas, fueraDeRejilla: bloques.filter((b) => !usados.has(b.id)) };
}

/** Bloques de una versión enviada, listos para la versión nueva (sin id). */
export function bloquesParaVersionNueva(bloques: readonly BloqueGuardado[]): EntradaBloque[] {
  return bloques.map((b) => ({ fecha: b.fecha, hora: b.hora, donde: b.donde, que: b.que }));
}

/**
 * Bloques de la semana anterior, movidos 7 días a la semana del plan. Se saltan
 * (y se cuentan) los que ya no caben: un valor que salió de la lista, una hora
 * que ya no existe o una fecha fuera de la semana.
 */
export function copiarSemanaAnterior(
  bloques: readonly BloqueGuardado[],
  ctx: ContextoPlan,
): { readonly bloques: EntradaBloque[]; readonly omitidos: number } {
  const copiados: EntradaBloque[] = [];
  let omitidos = 0;
  for (const b of bloques) {
    const entrada = { fecha: sumarDias(b.fecha, 7), hora: b.hora, donde: b.donde, que: b.que };
    const r = validarBloque(entrada, ctx);
    if (r.ok && r.bloque.donde !== null) copiados.push(entrada);
    else omitidos += 1;
  }
  return { bloques: copiados, omitidos };
}

export interface VersionResumen {
  readonly id: string;
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
}

/** Decisión de Fernando: la última versión ENVIADA; si no hay, la última que exista. */
export function elegirVersionParaCopiar<V extends VersionResumen>(versiones: readonly V[]): V | null {
  const porNumero = [...versiones].sort((a, b) => b.numero - a.numero);
  return porNumero.find((v) => v.estado === "enviada") ?? porNumero[0] ?? null;
}

/** Si el borrador ya tiene bloques, copiar los reemplaza: hay que confirmarlo. */
export function debeConfirmarCopia(bloquesDelBorrador: readonly unknown[]): boolean {
  return bloquesDelBorrador.length > 0;
}

/** Mensaje para la persona; nunca el texto de la base. */
export function mensajeDeErrorPlan(error: { readonly code?: string; readonly message?: string }): string {
  if (error.code === "23514" && (error.message ?? "").startsWith("plan_version_enviada")) return MENSAJES_PLAN.versionEnviada;
  if (error.code === "23505" && (error.message ?? "").includes("plan_versiones_un_borrador")) return MENSAJES_PLAN.borradorEnCurso;
  return MENSAJES_PLAN.errorBase;
}
