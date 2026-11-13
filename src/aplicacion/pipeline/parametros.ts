import * as z from "zod";
import { validar, type ResultadoApp } from "../resultado";

/**
 * Parámetros del pipeline (pipeline de la semilla, 0.9.3), leídos con un
 * esquema propio como cotizador.fecha_inicio: el tipo Semilla del dominio no
 * los guarda. El resto de la semilla se ignora.
 */
export interface ParametrosPipeline {
  /** Una fecha de seguimiento anterior a hoy menos estos días avisa (sin bloquear). */
  readonly diasAvisoSeguimiento: number;
}

const CAMPO = "Los días del aviso de seguimiento";

const esquema = z
  .object({
    pipeline: z.object({
      dias_aviso_seguimiento: z
        .number({ error: `${CAMPO}: debe ser un número entero de días.` })
        .int({ error: `${CAMPO}: debe ser un número entero de días.` })
        .min(0, { error: `${CAMPO}: no puede ser negativo.` })
        .max(3660, { error: `${CAMPO}: no puede pasar de 3660 días.` }),
    }),
  })
  .transform((s): ParametrosPipeline => ({ diasAvisoSeguimiento: s.pipeline.dias_aviso_seguimiento }));

/** Es pura. */
export function cargarParametrosPipeline(json: unknown, archivo: string): ResultadoApp<ParametrosPipeline> {
  return validar(esquema, json, "SEMILLA_INVALIDA", archivo);
}
