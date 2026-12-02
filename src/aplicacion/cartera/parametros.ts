import * as z from "zod";
import { validar, type ResultadoApp } from "../resultado";

/**
 * Parámetros de la Cartera (bloque cartera de la semilla, 0.9.4), leídos con un
 * esquema propio, como los del pipeline. El resto de la semilla se ignora.
 */
export interface ParametrosCartera {
  /** Cortes de los grupos de vencimiento, en días, de menor a mayor (ej. 30, 60, 90). */
  readonly cortesVencimientoDias: readonly number[];
}

const CAMPO = "Los cortes de vencimiento de la cartera";

const esquema = z
  .object({
    cartera: z.object({
      cortes_vencimiento_dias: z
        .array(
          z
            .number({ error: `${CAMPO}: cada corte debe ser un número entero de días.` })
            .int({ error: `${CAMPO}: cada corte debe ser un número entero de días.` })
            .min(1, { error: `${CAMPO}: cada corte debe ser de 1 día o más.` })
            .max(3660, { error: `${CAMPO}: ningún corte puede pasar de 3660 días.` }),
        )
        .min(1, { error: `${CAMPO}: hace falta al menos un corte.` })
        .max(6, { error: `${CAMPO}: no puede haber más de 6 cortes.` })
        .refine((c) => c.every((d, i) => i === 0 || d > c[i - 1]), {
          error: `${CAMPO}: deben ir de menor a mayor y sin repetirse.`,
        }),
    }),
  })
  .transform((s): ParametrosCartera => ({ cortesVencimientoDias: s.cartera.cortes_vencimiento_dias }));

/** Es pura. */
export function cargarParametrosCartera(json: unknown, archivo: string): ResultadoApp<ParametrosCartera> {
  return validar(esquema, json, "SEMILLA_INVALIDA", archivo);
}
