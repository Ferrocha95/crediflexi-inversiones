import { Decimal } from "../../domain/comun/decimal";

/**
 * Reglas de presentación de las pantallas de la plataforma (commit 6). Puras.
 * - Por vencer: diasParaVencer >= 0 (fecha_fin >= hoy). Vencidas: < 0, aparte.
 * - Los días salen SOLO de diasParaVencer (fecha_fin − hoy, calculado en fuente.ts).
 * - Cada total suma un solo campo; quien lo muestra le pone la etiqueta de ese campo.
 */

/** Renglones de filas omitidas que se muestran; el resto se resume en «… y K más». Límite de pantalla, no regla de negocio. */
export const MAXIMO_DESCARTADAS_VISIBLES = 20;

export function separarPorVencimiento<T extends { readonly diasParaVencer: number }>(
  filas: readonly T[],
): { readonly porVencer: T[]; readonly vencidas: T[] } {
  return {
    porVencer: filas.filter((f) => f.diasParaVencer >= 0),
    vencidas: filas.filter((f) => f.diasParaVencer < 0),
  };
}

/** Suma de un campo Decimal; los null no suman y se cuentan aparte. */
export function sumar<T>(filas: readonly T[], campo: (f: T) => Decimal | null): { readonly total: Decimal; readonly sinDato: number } {
  let total = new Decimal(0);
  let sinDato = 0;
  for (const f of filas) {
    const v = campo(f);
    if (v === null) sinDato += 1;
    else total = total.plus(v);
  }
  return { total, sinDato };
}

export function recortarDescartadas(motivos: readonly string[]): { readonly visibles: string[]; readonly restantes: number } {
  return {
    visibles: motivos.slice(0, MAXIMO_DESCARTADAS_VISIBLES),
    restantes: Math.max(0, motivos.length - MAXIMO_DESCARTADAS_VISIBLES),
  };
}

const dias = (n: number) => (n === 1 ? "1 día" : `${n} días`);

/** «Vence hoy», «Vence en 5 días», «Venció hace 3 días». */
export function diasLegibles(diasParaVencer: number): string {
  if (diasParaVencer === 0) return "Vence hoy";
  if (diasParaVencer > 0) return `Vence en ${dias(diasParaVencer)}`;
  return `Venció hace ${dias(-diasParaVencer)}`;
}

/** «Suma de 1 inversión» / «Suma de 3 inversiones». */
export function sumaDe(cuantas: number, singular: string, plural: string): string {
  return `Suma de ${cuantas} ${cuantas === 1 ? singular : plural}`;
}
