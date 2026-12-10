/**
 * Columnas que la app lee de las dos vistas de la plataforma (manual de Data
 * Science, 3/12/2026, §1 y §2; plan_conexion_plataforma.md, versión 4). Son las
 * ÚNICAS: las consultas se construyen con estas listas y nunca usan select *.
 *
 * - inversiones_vigentes: las 16 del manual menos la columna de días para vencer
 *   (D4: la app no la lee; los días salen solo de fecha_fin − hoy).
 * - inversiones_eventos: las 19 del manual. No tiene fecha_corte; el corte se
 *   toma siempre de inversiones_vigentes.
 *
 * Ninguna columna es un dato bancario: las vistas no traen CLABE, banco ni datos
 * de pago (manual §2).
 */

export const COLUMNAS_VIGENTES = [
  "clave",
  "universo",
  "gerente_inversion",
  "gerente_ejecutivo",
  "ejecutivo",
  "inversionista",
  "apertura",
  "fecha_fin",
  "plazo",
  "monto_original",
  "saldo_vigente_corte",
  "tipo_pago",
  "tipo_rendimiento",
  "sobretasa_actual",
  "fecha_corte",
] as const;

export const COLUMNAS_EVENTOS = [
  "grupo",
  "tipo_evento",
  "fecha_evento",
  "clave",
  "universo",
  "gerente_inversion",
  "gerente_ejecutivo",
  "ejecutivo",
  "inversionista",
  "monto_evento",
  "monto_original",
  "apertura",
  "fecha_fin",
  "saldo_antes_evento",
  "saldo_despues_evento",
  "plazo",
  "tipo_pago",
  "tipo_rendimiento",
  "sobretasa_actual",
] as const;

export type ColumnaVigente = (typeof COLUMNAS_VIGENTES)[number];
export type ColumnaEvento = (typeof COLUMNAS_EVENTOS)[number];

/**
 * Cómo llega cada columna a la app (tipos del manual):
 * - fecha: `date` → texto AAAA-MM-DD (to_char), para que pg no la convierta a Date.
 * - decimal: `numeric` → texto (::text), para pasarla a Decimal sin pasar por number.
 * - entero: `integer` (plazo) → number; no es dinero.
 * - texto: `text`, tal cual.
 */
export type TipoColumna = "texto" | "fecha" | "decimal" | "entero";

export const TIPO_COLUMNA: Readonly<Record<ColumnaVigente | ColumnaEvento, TipoColumna>> = {
  grupo: "texto",
  tipo_evento: "texto",
  fecha_evento: "fecha",
  clave: "texto",
  universo: "texto",
  gerente_inversion: "texto",
  gerente_ejecutivo: "texto",
  ejecutivo: "texto",
  inversionista: "texto",
  apertura: "fecha",
  fecha_fin: "fecha",
  plazo: "entero",
  monto_original: "decimal",
  saldo_vigente_corte: "decimal",
  monto_evento: "decimal",
  saldo_antes_evento: "decimal",
  saldo_despues_evento: "decimal",
  tipo_pago: "texto",
  tipo_rendimiento: "texto",
  sobretasa_actual: "decimal",
  fecha_corte: "fecha",
};

/** Valor crudo de una celda tal como lo entrega la consulta (o la fuente sintética). */
export type ValorCrudo = string | number | null;

export type FilaVigenteCruda = { readonly [C in ColumnaVigente]: ValorCrudo };
export type FilaEventoCruda = { readonly [C in ColumnaEvento]: ValorCrudo };
