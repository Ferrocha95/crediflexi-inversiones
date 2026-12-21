import * as z from "zod";
import { validar, type ResultadoApp } from "../resultado";

/**
 * Parámetros de la Biblioteca (bloque biblioteca de la semilla), leídos con un
 * esquema propio. Decisión 5 del 21/12/2026: los cortes de las alertas de
 * vigencia son propios de Biblioteca, separados de los de cartera. El resto de
 * la semilla se ignora.
 */
export interface ParametrosBiblioteca {
  /** Cortes de los grupos de vigencia, en días, de menor a mayor (ej. 30, 60, 90). */
  readonly cortesVigenciaDias: readonly number[];
}

const CAMPO = "Los cortes de vigencia de la Biblioteca";

const esquema = z
  .object({
    biblioteca: z.object({
      cortes_vigencia_dias: z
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
  .transform((s): ParametrosBiblioteca => ({ cortesVigenciaDias: s.biblioteca.cortes_vigencia_dias }));

/** Es pura. */
export function cargarParametrosBiblioteca(json: unknown, archivo: string): ResultadoApp<ParametrosBiblioteca> {
  return validar(esquema, json, "SEMILLA_INVALIDA", archivo);
}
