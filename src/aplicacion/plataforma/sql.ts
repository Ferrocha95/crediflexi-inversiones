import {
  COLUMNAS_EVENTOS,
  COLUMNAS_VIGENTES,
  TIPO_COLUMNA,
  type ColumnaEvento,
  type ColumnaVigente,
} from "./columnas";

/**
 * TODO el SQL que se corre contra la plataforma (commit 7b). Puro, sin
 * server-only: lo importan la app (src/servidor/plataforma/consultas.ts y db.ts)
 * y el script de verificación (scripts/verificar-plataforma.ts), así los dos
 * corren exactamente las mismas consultas. El texto se movió sin cambios desde
 * consultas.ts y db.ts.
 *
 * - El SQL se construye con las listas de columnas.ts: nunca select *.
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

/** Abre la transacción de solo lectura (repeatable read: todas las consultas ven la misma foto). */
export const SQL_INICIO_LECTURA = "begin isolation level repeatable read, read only";
export const SQL_COMMIT = "commit";
export const SQL_ROLLBACK = "rollback";
/** Prueba mínima de conexión (solo la usa el script de verificación). */
export const SQL_PRUEBA = "select 1";
