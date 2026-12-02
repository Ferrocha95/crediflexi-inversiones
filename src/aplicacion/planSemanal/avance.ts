import { Decimal, ROUND_HALF_UP } from "../../domain/comun/decimal";

/**
 * Plan semanal y proyección, versión básica/visual (1/12/2026). Es pura: recibe lo
 * leído del archivo y calcula el avance y los totales de la proyección. La meta y lo
 * captado salen de la hoja META Y CAPTACIÓN, que es un SUPUESTO de formato
 * (docs/FORMATOS_EXCEL.md §5): ninguna meta vive en el código.
 *
 * La meta es MENSUAL (confirmado con Félix, 2/12/2026): el avance es el del mes,
 * captado del mes ÷ meta mensual × 100. No existe meta semanal ni se deriva una
 * (nada de meta mensual ÷ 4). El captado por día es solo un desglose informativo.
 */

export interface CaptadoDia {
  /** AAAA-MM-DD */
  readonly fecha: string;
  readonly monto: Decimal;
}

export interface FilaProyeccion {
  /** AAAA-MM-DD */
  readonly fecha: string;
  readonly ejecutivo: string;
  readonly cantidad: Decimal;
  /** Fracción: 0.8 = 80%. */
  readonly cierre: Decimal;
  readonly inversionista: string;
}

export interface Avance {
  /** Meta MENSUAL de captación. */
  readonly meta: Decimal;
  /** Captado acumulado del mes (suma de los renglones de captado). */
  readonly captado: Decimal;
  /** captado ÷ meta × 100, a 2 decimales (mitad hacia arriba); null si la meta es 0. */
  readonly porcentaje: Decimal | null;
  /** Lo que falta para la meta (0 si ya se alcanzó). */
  readonly falta: Decimal;
}

export function calcularAvance(meta: Decimal, captadoPorDia: readonly CaptadoDia[]): Avance {
  const captado = captadoPorDia.reduce((s, d) => s.plus(d.monto), new Decimal(0));
  const porcentaje = meta.isZero() ? null : captado.div(meta).times(100).toDecimalPlaces(2, ROUND_HALF_UP);
  const falta = Decimal.max(meta.minus(captado), new Decimal(0));
  return { meta, captado, porcentaje, falta };
}

export interface TotalesProyeccion {
  /** Suma simple de CANTIDAD (la del Excel, Tabla2). */
  readonly simple: Decimal;
  /** Suma de CANTIDAD × % CIERRE (solo en pantalla, no va en el Excel). */
  readonly ponderado: Decimal;
}

export function totalesProyeccion(filas: readonly FilaProyeccion[]): TotalesProyeccion {
  return {
    simple: filas.reduce((s, f) => s.plus(f.cantidad), new Decimal(0)),
    ponderado: filas.reduce((s, f) => s.plus(f.cantidad.times(f.cierre)), new Decimal(0)).toDecimalPlaces(2, ROUND_HALF_UP),
  };
}
