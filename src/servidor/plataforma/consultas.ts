import "server-only";
import { GRUPOS_EVENTOS, SQL_CORTE, SQL_EVENTOS, SQL_VIGENTES, ZONA_HORARIA } from "../../aplicacion/plataforma/sql";
import { codigoDeError, enLecturaPlataforma, ErrorPlataforma, type Consultar } from "./db";
import { mensajeDeCodigo } from "./mensajes";

/**
 * Consultas de solo lectura a la plataforma (manual de Data Science §1, §2 y §4;
 * plan_conexion_plataforma.md, versión 4, §2.2).
 *
 * - El SQL vive en src/aplicacion/plataforma/sql.ts (puro), que también usa el
 *   script de verificación; aquí se reexporta con los mismos nombres.
 * - Cada lectura corre en UNA transacción de solo lectura (enLecturaPlataforma).
 *   Primero el corte —max(fecha_corte) de inversiones_vigentes— y luego las filas,
 *   así el corte que acompaña a las filas es de la misma foto de la plataforma.
 * - Todos los valores van como parámetros ($1); nada se concatena al SQL.
 * - inversiones_eventos no tiene fecha_corte: el corte siempre sale de vigentes.
 */

export { GRUPOS_EVENTOS, SQL_CORTE, SQL_EVENTOS, SQL_VIGENTES, ZONA_HORARIA };


export type LecturaReal =
  | {
      readonly ok: true;
      /** AAAA-MM-DD, o null si la vista está vacía. */
      readonly corte: string | null;
      readonly cortesDistintos: number;
      /** AAAA-MM-DD, hoy en la Ciudad de México según la base. */
      readonly hoy: string;
      readonly filas: Record<string, unknown>[];
    }
  | { readonly ok: false; readonly mensaje: string };

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

interface Corte {
  readonly corte: string | null;
  readonly cortesDistintos: number;
  readonly hoy: string;
}

/** Corre Q1 y valida su forma; si no es la esperada, la vista cambió. */
async function leerCorte(consultar: Consultar): Promise<Corte> {
  const [fila] = await consultar(SQL_CORTE, [ZONA_HORARIA]);
  const corte = fila?.corte;
  const cortes = fila?.cortes_distintos;
  const hoy = fila?.hoy;
  const corteOk = corte === null || (typeof corte === "string" && RE_FECHA.test(corte));
  if (!corteOk || typeof hoy !== "string" || !RE_FECHA.test(hoy) || typeof cortes !== "number" || !Number.isInteger(cortes)) {
    throw new ErrorPlataforma("FORMA_INESPERADA");
  }
  return { corte: corte as string | null, cortesDistintos: cortes, hoy };
}

async function leer(
  filasDelCorte: (consultar: Consultar, corte: string) => Promise<Record<string, unknown>[]>,
): Promise<LecturaReal> {
  try {
    return await enLecturaPlataforma(async (consultar) => {
      const c = await leerCorte(consultar);
      const filas = c.corte === null ? [] : await filasDelCorte(consultar, c.corte);
      return { ok: true as const, corte: c.corte, cortesDistintos: c.cortesDistintos, hoy: c.hoy, filas };
    });
  } catch (err) {
    return { ok: false, mensaje: mensajeDeCodigo(codigoDeError(err)) };
  }
}

/** Corte y vigentes del corte más reciente, en una transacción de solo lectura. */
export function leerVigentesReales(): Promise<LecturaReal> {
  return leer((consultar, corte) => consultar(SQL_VIGENTES, [corte]));
}

/** Corte (de vigentes) y eventos del periodo, en una transacción de solo lectura. */
export function leerEventosReales(): Promise<LecturaReal> {
  return leer((consultar) => consultar(SQL_EVENTOS, [[...GRUPOS_EVENTOS]]));
}
