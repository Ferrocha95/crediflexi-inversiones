import * as z from "zod";
import { validar, type ResultadoApp } from "../resultado";

/**
 * Parámetros de la proyección del plan semanal (bloque plan_semanal de la
 * semilla, 0.9.5), leídos con un esquema propio, como los del pipeline y la
 * cartera. El resto de la semilla se ignora.
 *
 * Rebanada 1, «Proyección guardada» (decisión de Fernando, 10/12/2026): el % de
 * cierre se elige de una lista cerrada de opciones; hoy de 0 a 100 de 10 en 10,
 * con el 0 válido. La lista vive aquí, en la semilla versionada (regla 4), no en
 * el código.
 */
export interface ParametrosProyeccion {
  /** Opciones del % de cierre, en puntos (40 = 40%), de menor a mayor. */
  readonly opcionesCierre: readonly number[];
}

const CAMPO = "Las opciones del % de cierre de la proyección";

const esquema = z
  .object({
    plan_semanal: z.object({
      opciones_cierre_porcentaje: z
        .array(
          z
            .number({ error: `${CAMPO}: cada opción debe ser un número entero de 0 a 100.` })
            .int({ error: `${CAMPO}: cada opción debe ser un número entero de 0 a 100.` })
            .min(0, { error: `${CAMPO}: ninguna opción puede ser menor que 0.` })
            .max(100, { error: `${CAMPO}: ninguna opción puede pasar de 100.` }),
        )
        .min(2, { error: `${CAMPO}: hacen falta al menos dos opciones.` })
        .refine((o) => o.every((v, i) => i === 0 || v > o[i - 1]), {
          error: `${CAMPO}: deben ir de menor a mayor y sin repetirse.`,
        }),
    }),
  })
  .transform((s): ParametrosProyeccion => ({ opcionesCierre: s.plan_semanal.opciones_cierre_porcentaje }));

/** Es pura. */
export function cargarParametrosProyeccion(json: unknown, archivo: string): ResultadoApp<ParametrosProyeccion> {
  return validar(esquema, json, "SEMILLA_INVALIDA", archivo);
}

/**
 * Listas y horas del plan semanal (rebanada 2, semilla 0.9.6). Decisiones de
 * Fernando (10/12/2026): ¿DÓNDE? y QUÉ son listas cerradas, sin texto libre; las
 * horas van de hora en hora (sin medias horas). Viven en la semilla (regla 4).
 */
export interface ParametrosPlan {
  readonly lugares: readonly string[];
  readonly tareas: readonly string[];
  /** "HH:00", de menor a mayor. */
  readonly horas: readonly string[];
}

const sinRepetidos = (l: readonly string[]) => new Set(l).size === l.length;

const lista = (nombre: string) =>
  z
    .array(z.string({ error: `${nombre}: cada elemento debe ser texto.` }).refine((s) => s.trim() !== "", { error: `${nombre}: ningún elemento puede ir en blanco.` }))
    .min(1, { error: `${nombre}: hace falta al menos un elemento.` })
    .refine(sinRepetidos, { error: `${nombre}: no puede haber elementos repetidos.` });

const HORA_ENTERA = /^([01]\d|2[0-3]):00$/;

const esquemaPlan = z
  .object({
    plan_semanal: z.object({
      lugares: lista("La lista de ¿DÓNDE? del plan"),
      tareas: lista("La lista de QUÉ del plan"),
      horas: z
        .array(z.string().regex(HORA_ENTERA, { error: "Las horas del plan van como HH:00 (de hora en hora, sin medias horas)." }))
        .min(1, { error: "Las horas del plan: hace falta al menos una." })
        .refine((h) => h.every((v, i) => i === 0 || v > h[i - 1]), { error: "Las horas del plan deben ir de menor a mayor y sin repetirse." }),
    }),
  })
  .transform((s): ParametrosPlan => ({ lugares: s.plan_semanal.lugares, tareas: s.plan_semanal.tareas, horas: s.plan_semanal.horas }));

/** Es pura. */
export function cargarParametrosPlan(json: unknown, archivo: string): ResultadoApp<ParametrosPlan> {
  return validar(esquemaPlan, json, "SEMILLA_INVALIDA", archivo);
}
