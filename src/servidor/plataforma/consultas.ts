import "server-only";
import {
  COLUMNAS_EVENTOS,
  COLUMNAS_VIGENTES,
  TIPO_COLUMNA,
  type ColumnaEvento,
  type ColumnaVigente,
} from "../../aplicacion/plataforma/columnas";
import { codigoDeError, enLecturaPlataforma, ErrorPlataforma, type Consultar } from "./db";
import { mensajeDeCodigo } from "./mensajes";

/**
 * Consultas de solo lectura a la plataforma (manual de Data Science §1, §2 y §4;
 * plan_conexion_plataforma.md, versión 4, §2.2).
 *
 * - El SQL se construye con las listas de columnas.ts: nunca select *.
 * - Cada lectura corre en UNA transacción de solo lectura (enLecturaPlataforma).
 *   Primero el corte —max(fecha_corte) de inversiones_vigentes— y luego las filas,
 *   así el corte que acompaña a las filas es de la misma foto de la plataforma.
 * - Todos los valores van como parámetros ($1); nada se concatena al SQL.
 * - inversiones_eventos no tiene fecha_corte: el corte siempre sale de vigentes.
 */

/** Zona de "hoy" (definición acordada: (now() at time zone 'America/Mexico_City')::date). */
export const ZONA_HORARIA = "America/Mexico_City";

/** Grupos de eventos que muestra la app (manual §2). */
export const GRUPOS_EVENTOS = ["abiertos", "vencidos"] as const;

/** Expresión del select para una columna: fechas como texto AAAA-MM-DD, decimales como texto. */
function expresion(columna: ColumnaVigente | ColumnaEvento): string {
  switch (TIPO_COLUMNA[columna]) {
    case "fecha":
      return `to_char(${columna}, 'YYYY-MM-DD') as ${columna}`;
    case "decimal":
      return `${columna}::text as ${columna}`;
    default:
      return columna;
  }
}

const listaSelect = (columnas: readonly (ColumnaVigente | ColumnaEvento)[]) => columnas.map(expresion).join(",\n  ");

/** Q1: corte más reciente, cuántos cortes hay y hoy ($1 = zona horaria). */
export const SQL_CORTE = [
  "select to_char(max(fecha_corte), 'YYYY-MM-DD') as corte,",
  "  count(distinct fecha_corte)::int as cortes_distintos,",
  "  to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as hoy",
  "from externo.inversiones_vigentes",
].join("\n");

/** Q2: vigentes del corte más reciente ($1 = corte de Q1). */
export const SQL_VIGENTES = [
  `select ${listaSelect(COLUMNAS_VIGENTES)}`,
  "from externo.inversiones_vigentes",
  "where fecha_corte = $1::date",
  "order by fecha_fin, clave",
].join("\n");

/** Q3: aperturas y vencimientos del periodo del último corte ($1 = grupos). La vista no tiene fecha_corte. */
export const SQL_EVENTOS = [
  `select ${listaSelect(COLUMNAS_EVENTOS)}`,
  "from externo.inversiones_eventos",
  "where grupo = any($1::text[])",
  "order by fecha_evento, clave",
].join("\n");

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
