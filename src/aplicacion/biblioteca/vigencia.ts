import { diasEntre } from "../cartera/vencimientos";

/**
 * Vigencia de un documento de la Biblioteca (C:\dev\informes\biblioteca_versiones_plan.md).
 * Los cortes llegan como argumento: salen del parámetro propio de Biblioteca
 * (biblioteca.cortes_vigencia_dias, decisión 5); ningún número vive aquí.
 * - La vigencia es opcional; si se captura, debe ser posterior a hoy (decisión 7).
 * - Un vencido se marca, no se archiva solo (decisión 8).
 * Es puro: hoy llega como AAAA-MM-DD (en la Ciudad de México).
 */

export type EstadoVigencia =
  | { readonly estado: "SIN_VIGENCIA" }
  | { readonly estado: "VENCIDO"; readonly dias: number }
  /** Dentro de un corte: `corte` es el límite superior del grupo (0 a c1, c1+1 a c2…). */
  | { readonly estado: "POR_VENCER"; readonly dias: number; readonly corte: number }
  /** Más allá del último corte. */
  | { readonly estado: "VIGENTE"; readonly dias: number };

export function estadoVigencia(fecha: string | null, hoy: string, cortes: readonly number[]): EstadoVigencia {
  if (fecha === null) return { estado: "SIN_VIGENCIA" };
  const dias = diasEntre(hoy, fecha);
  if (dias < 0) return { estado: "VENCIDO", dias };
  const corte = cortes.find((c) => dias <= c);
  return corte === undefined ? { estado: "VIGENTE", dias } : { estado: "POR_VENCER", dias, corte };
}

export const MENSAJE_FECHA_VIGENCIA_PASADA = "La fecha de vencimiento debe ser posterior a hoy. Elige una fecha futura o déjala vacía.";
export const MENSAJE_FECHA_VIGENCIA_INVALIDA = "La fecha de vencimiento no es válida. Escríbela como AAAA-MM-DD o déjala vacía.";

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Fecha real del calendario (descarta, por ejemplo, el 30 de febrero). */
function esFechaReal(texto: string): boolean {
  const m = RE_FECHA.exec(texto);
  if (m === null) return false;
  const d = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

/** Vacía es válida (sin vigencia); si se captura, AAAA-MM-DD posterior a hoy. */
export function validarFechaVigencia(
  entrada: unknown,
  hoy: string,
): { readonly ok: true; readonly valor: string | null } | { readonly ok: false; readonly mensaje: string } {
  if (entrada === null || entrada === undefined) return { ok: true, valor: null };
  if (typeof entrada !== "string") return { ok: false, mensaje: MENSAJE_FECHA_VIGENCIA_INVALIDA };
  const texto = entrada.trim();
  if (texto === "") return { ok: true, valor: null };
  if (!esFechaReal(texto)) return { ok: false, mensaje: MENSAJE_FECHA_VIGENCIA_INVALIDA };
  if (diasEntre(hoy, texto) <= 0) return { ok: false, mensaje: MENSAJE_FECHA_VIGENCIA_PASADA };
  return { ok: true, valor: texto };
}
