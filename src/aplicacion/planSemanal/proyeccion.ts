import { Decimal, ROUND_HALF_UP } from "../../domain/comun/decimal";
import { formatearPesos } from "../../domain/comun/formato";
import { semanaActual, sumarDias, type Semana } from "../pipeline/semana";
import { totalesProyeccion, type TotalesProyeccion } from "./avance";

/**
 * Rebanada 1, «Proyección guardada» (plan: C:\dev\informes\rebanada1_proyeccion_guardada.md;
 * decisiones de Fernando del 10/12/2026). Funciones PURAS:
 *  - la semana del plan es la SIGUIENTE, la que se manda el viernes;
 *  - cada fila: inversionista elegido de los prospectos del pipeline, fecha
 *    obligatoria de lunes a viernes de la semana del plan, cantidad > 0 (sin
 *    mínimo ni máximo, hasta 2 decimales) y % de cierre de una lista cerrada
 *    que llega de la semilla (no vive aquí: regla 4);
 *  - totales simple y ponderado con desglose (regla 7); el ponderado se
 *    redondea UNA sola vez desde el valor exacto;
 *  - una versión nueva copia las filas de la enviada.
 * La base exige las mismas reglas (migración proyecciones); esto da el mensaje
 * en español antes de llegar a ella.
 */

export const MENSAJES_PROYECCION = {
  formaInvalida: "La solicitud no tiene la forma esperada; recarga la página e inténtalo de nuevo.",
  revisaCampos: "Hay datos por corregir; revisa los campos marcados.",
  prospectoFalta: "Elige el inversionista de la lista de prospectos de tu pipeline.",
  prospectoNoElegible: "Ese inversionista no está entre los prospectos activos de tu pipeline; elige uno de la lista.",
  /** Rebanada 4 (P1): cuando escribe el superior, el pipeline es el del ejecutivo. */
  prospectoNoElegibleEquipo:
    "Ese inversionista no está entre los prospectos activos del pipeline de este ejecutivo; elige uno de la lista.",
  fechaFalta: "Escribe la fecha de la fila.",
  fechaInvalida: "La fecha no es válida; escríbela como día, mes y año.",
  fechaFueraDeSemana: "La fecha debe caer de lunes a viernes de la semana del plan; elige un día de esa semana.",
  cantidadFalta: "Escribe la cantidad.",
  cantidadInvalida: "La cantidad debe ser un número, sin letras ni signos de pesos.",
  cantidadNoPositiva: "La cantidad debe ser mayor que 0.",
  cantidadDecimales: "La cantidad puede llevar como máximo 2 decimales (centavos).",
  cantidadDemasiadoGrande: "La cantidad es demasiado grande para guardarse; revisa que no le sobren dígitos.",
  cierreFalta: "Elige el % de cierre.",
  cierreNoPermitido: "Elige el % de cierre de la lista de opciones.",
  versionEnviada: "Esta proyección ya se envió y no se puede cambiar; crea una versión nueva para corregirla.",
  sinVersionEnviada: "No hay una versión enviada de esta semana que copiar; sigue editando la que tienes.",
  errorBase: "No se pudo guardar la proyección. Inténtalo de nuevo; si sigue pasando, avisa a Sistemas.",
  filaNoEncontrada: "No se encontró esa fila. Puede que ya se haya borrado o que no sea tuya; recarga la página.",
  parametros: "No se pudieron leer las opciones del % de cierre. Avisa a Sistemas.",
  /** Rebanada 4: el ejecutivo elegido no está en el equipo de quien escribe (P2: también un 42501 al escribir para otro). */
  fueraDelEquipo: "Ese ejecutivo no está en tu equipo. Elige a alguien de la lista.",
  /** Rebanada 4: el ejecutivo y su superior crearon el borrador al mismo tiempo (índice proyeccion_versiones_un_borrador). */
  borradorEnCurso: "Alguien más acaba de empezar esta proyección. Recarga la página para ver el borrador.",
} as const;

export type CampoProyeccion = "prospectoId" | "fecha" | "cantidad" | "cierre";

/** Lo que manda el formulario: todo como texto. */
export interface EntradaFila {
  readonly prospectoId: string;
  readonly fecha: string;
  readonly cantidad: string;
  readonly cierre: string;
}

export interface FilaValida {
  readonly prospectoId: string;
  /** AAAA-MM-DD */
  readonly fecha: string;
  readonly cantidad: Decimal;
  /** En puntos: 40 = 40%. */
  readonly cierre: Decimal;
}

export interface ContextoValidacion {
  readonly semana: Semana;
  /** Opciones del % de cierre, de la semilla (bloque plan_semanal). */
  readonly opcionesCierre: readonly number[];
  /** Prospectos activos del dueño. Sin la lista (antes de ir a la base) solo se exige un identificador válido. */
  readonly prospectosElegibles?: ReadonlySet<string>;
}

export type ResultadoValidacion =
  | { readonly ok: true; readonly fila: FilaValida }
  | { readonly ok: false; readonly mensaje: string; readonly errores: Partial<Record<CampoProyeccion, string>> };

const CAMPOS: readonly CampoProyeccion[] = ["prospectoId", "fecha", "cantidad", "cierre"];
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_NUMERO = /^-?\d+(\.\d+)?$/;
const RE_ENTERO = /^-?\d+$/;
/** numeric(14,2) en la base: 12 dígitos enteros. Límite técnico, no una regla de negocio. */
const DIGITOS_ENTEROS_MAXIMOS = 12;

/** Semana del plan: la siguiente a la de hoy en la Ciudad de México (sábado y domingo: la que empieza el lunes). */
export function semanaDelPlan(ahora: Date): Semana {
  const lunes = sumarDias(semanaActual(ahora).lunes, 7);
  return { lunes, viernes: sumarDias(lunes, 4) };
}

export function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && RE_UUID.test(valor);
}

function fechaExiste(iso: string): boolean {
  const [a, m, d] = iso.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

/** ¿Tiene exactamente los cuatro campos, todos texto? */
export function esEntradaFila(entrada: unknown): entrada is EntradaFila {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) return false;
  const claves = Object.keys(entrada);
  if (claves.length !== CAMPOS.length || !CAMPOS.every((c) => claves.includes(c))) return false;
  return CAMPOS.every((c) => typeof (entrada as Record<string, unknown>)[c] === "string");
}

/** Valida una fila. Es pura. */
export function validarFilaProyeccion(entrada: unknown, ctx: ContextoValidacion): ResultadoValidacion {
  if (!esEntradaFila(entrada)) return { ok: false, mensaje: MENSAJES_PROYECCION.formaInvalida, errores: {} };
  const errores: Partial<Record<CampoProyeccion, string>> = {};

  const prospectoId = entrada.prospectoId.trim();
  if (prospectoId === "") errores.prospectoId = MENSAJES_PROYECCION.prospectoFalta;
  else if (ctx.prospectosElegibles ? !ctx.prospectosElegibles.has(prospectoId) : !RE_UUID.test(prospectoId)) {
    errores.prospectoId = MENSAJES_PROYECCION.prospectoNoElegible;
  }

  const fecha = entrada.fecha.trim();
  if (fecha === "") errores.fecha = MENSAJES_PROYECCION.fechaFalta;
  else if (!RE_FECHA.test(fecha) || !fechaExiste(fecha)) errores.fecha = MENSAJES_PROYECCION.fechaInvalida;
  else if (fecha < ctx.semana.lunes || fecha > ctx.semana.viernes) errores.fecha = MENSAJES_PROYECCION.fechaFueraDeSemana;

  const textoCantidad = entrada.cantidad.trim();
  let cantidad: Decimal | null = null;
  if (textoCantidad === "") errores.cantidad = MENSAJES_PROYECCION.cantidadFalta;
  else if (!RE_NUMERO.test(textoCantidad)) errores.cantidad = MENSAJES_PROYECCION.cantidadInvalida;
  else {
    const c = new Decimal(textoCantidad);
    if (c.lte(0)) errores.cantidad = MENSAJES_PROYECCION.cantidadNoPositiva;
    else if (c.decimalPlaces() > 2) errores.cantidad = MENSAJES_PROYECCION.cantidadDecimales;
    else if (c.trunc().toFixed(0).length > DIGITOS_ENTEROS_MAXIMOS) errores.cantidad = MENSAJES_PROYECCION.cantidadDemasiadoGrande;
    else cantidad = c;
  }

  const textoCierre = entrada.cierre.trim();
  let cierre: Decimal | null = null;
  if (textoCierre === "") errores.cierre = MENSAJES_PROYECCION.cierreFalta;
  else if (!RE_ENTERO.test(textoCierre) || !ctx.opcionesCierre.includes(Number(textoCierre))) errores.cierre = MENSAJES_PROYECCION.cierreNoPermitido;
  else cierre = new Decimal(textoCierre);

  if (Object.keys(errores).length > 0 || cantidad === null || cierre === null) {
    return { ok: false, mensaje: MENSAJES_PROYECCION.revisaCampos, errores };
  }
  return { ok: true, fila: { prospectoId, fecha, cantidad, cierre } };
}

/** Una fila guardada, como la lee la app (con el nombre del prospecto). */
export interface FilaGuardada {
  readonly id: string;
  readonly prospectoId: string;
  /** Nombre del prospecto (de la tabla prospectos; nunca se escribe a mano). */
  readonly inversionista: string;
  /** AAAA-MM-DD */
  readonly fecha: string;
  readonly cantidad: Decimal;
  /** En puntos: 40 = 40%. */
  readonly cierre: Decimal;
  /** El prospecto se archivó después: la fila se queda y se marca. */
  readonly prospectoArchivado: boolean;
}

export interface FilaVista extends FilaGuardada {
  /** cantidad × % ÷ 100, a 2 decimales (mitad hacia arriba), solo para mostrar. */
  readonly ponderado: Decimal;
}

export interface VistaProyeccion {
  readonly filas: readonly FilaVista[];
  readonly totales: TotalesProyeccion;
}

/** Filas con su ponderado y los totales. El total ponderado sale del valor exacto (avance.ts), no de sumar los redondeados. */
export function armarProyeccion(filas: readonly FilaGuardada[]): VistaProyeccion {
  const totales = totalesProyeccion(
    filas.map((f) => ({ fecha: f.fecha, ejecutivo: "", inversionista: f.inversionista, cantidad: f.cantidad, cierre: f.cierre.div(100) })),
  );
  return {
    filas: filas.map((f) => ({ ...f, ponderado: f.cantidad.times(f.cierre).div(100).toDecimalPlaces(2, ROUND_HALF_UP) })),
    totales,
  };
}

/** "$10,000.05 × 50% = $5,000.03" */
export function desgloseFila(f: FilaVista): string {
  return `${formatearPesos(f.cantidad)} × ${f.cierre.toString()}% = ${formatearPesos(f.ponderado)}`;
}

/** Filas de una versión enviada, listas para insertarse en la versión nueva (sin id ni versión). */
export function filasParaVersionNueva(filas: readonly FilaGuardada[]): EntradaFila[] {
  return filas.map((f) => ({ prospectoId: f.prospectoId, fecha: f.fecha, cantidad: f.cantidad.toFixed(2), cierre: f.cierre.toString() }));
}

/** Mensaje para la persona; nunca el texto de la base. */
export function mensajeDeErrorProyeccion(error: { readonly code?: string; readonly message?: string }): string {
  if (error.code === "23514" && (error.message ?? "").startsWith("proyeccion_version_enviada")) return MENSAJES_PROYECCION.versionEnviada;
  if (error.code === "23505" && (error.message ?? "").includes("proyeccion_versiones_un_borrador")) return MENSAJES_PROYECCION.borradorEnCurso;
  return MENSAJES_PROYECCION.errorBase;
}
