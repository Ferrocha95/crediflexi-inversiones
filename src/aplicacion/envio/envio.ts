import { nombreArchivoPipeline } from "../excel/archivo";
import { fechaIsoEnMexico, fechaLarga } from "../fecha";
import { semanaDe, type Semana } from "../pipeline/semana";

/**
 * Envío del viernes: los archivos que se mandan cada viernes por correo
 * (docs/FORMATOS_EXCEL.md). La app no manda correos: prepara los archivos y
 * el usuario los envía. Funciones puras sobre fechas AAAA-MM-DD.
 *
 * Hoy solo existe el Excel del pipeline. El de plan y proyección se muestra
 * siempre como pendiente hasta que exista ese módulo (Sprint 2c), para que
 * nadie crea que el envío está completo; su nombre de archivo no se arma
 * aquí porque depende de la semana del plan, que todavía no está definida en
 * la app.
 */

export type ClaveArchivoEnvio = "pipeline" | "plan_y_proyeccion";

export interface ArchivoEnvio {
  readonly clave: ClaveArchivoEnvio;
  /** Nombre del archivo, o del archivo pendiente si aún no se genera. */
  readonly nombre: string;
  /** Si la app ya puede generarlo. */
  readonly disponible: boolean;
  /** Por qué no está disponible. */
  readonly nota?: string;
}

export interface EnvioViernes {
  readonly semana: Semana;
  /** AAAA-MM-DD */
  readonly viernes: string;
  /** "Viernes 13 de noviembre de 2026" */
  readonly fecha: string;
  readonly archivos: readonly ArchivoEnvio[];
}

export const MENSAJES_ENVIO = {
  fechaInvalida: "La fecha del envío no es válida: debe ser un día del calendario con el formato AAAA-MM-DD.",
  planPendiente: "Llega con el módulo de Plan semanal y Proyección.",
} as const;

const RE_FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** AAAA-MM-DD que existe en el calendario (rechaza, por ejemplo, 2026-02-30). */
function esFechaValida(texto: string): boolean {
  const m = RE_FECHA_ISO.exec(texto);
  if (m === null) return false;
  const f = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return f.toISOString().slice(0, 10) === texto;
}

/** Envío de la semana de `hoy` (AAAA-MM-DD); sábado y domingo, el de la semana que acaba de terminar. */
export function envioDeLaSemana(hoy: string): EnvioViernes {
  if (!esFechaValida(hoy)) throw new Error(MENSAJES_ENVIO.fechaInvalida);
  const semana = semanaDe(hoy);
  return {
    semana,
    viernes: semana.viernes,
    fecha: `Viernes ${fechaLarga(semana.viernes)}`,
    archivos: [
      { clave: "pipeline", nombre: nombreArchivoPipeline(semana), disponible: true },
      { clave: "plan_y_proyeccion", nombre: "Plan y proyección semanal", disponible: false, nota: MENSAJES_ENVIO.planPendiente },
    ],
  };
}

/** Envío de la semana de hoy en la Ciudad de México. */
export function envioDeHoy(ahora: Date): EnvioViernes {
  return envioDeLaSemana(fechaIsoEnMexico(ahora));
}
