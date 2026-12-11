import "server-only";
import { Pool, type PoolClient } from "pg";
import { SQL_COMMIT, SQL_INICIO_LECTURA, SQL_ROLLBACK } from "../../aplicacion/plataforma/sql";
import { fuentePlataforma, LIMITE_PLATAFORMA_MS } from "./config";

/**
 * Cliente de solo lectura a la plataforma (manual de Data Science §3 y §4;
 * plan_conexion_plataforma.md, versión 4).
 *
 * - Solo crea el pool si fuentePlataforma() dice «real», es decir, en producción
 *   con una URL válida (candado D1). En cualquier otro caso no crea nada.
 * - Un solo pool con max: 1 (el usuario admite 3 conexiones en total), guardado
 *   en globalThis para que el hot reload no abra conexiones de más. Se crea al
 *   primer uso, no al importar.
 * - Límite de LIMITE_PLATAFORMA_MS del lado del cliente para conectar y para cada
 *   consulta. La plataforma ya corta las consultas a 15 s y es de solo lectura,
 *   así que no se mandan statement_timeout ni options al conectar.
 * - La URL solo se lee aquí, de process.env.PLATAFORMA_DB_URL, en el momento de
 *   crear el pool. Ningún registro, mensaje ni error la incluye: los errores
 *   salen como ErrorPlataforma, con un código y sin el error original.
 */

const g = globalThis as typeof globalThis & { __poolPlataforma?: Pool };

/** Error de la plataforma sin la URL ni el error crudo de pg: solo un código. */
export class ErrorPlataforma extends Error {
  readonly codigo: string;
  constructor(codigo: string) {
    super(`Error al leer la plataforma (código ${codigo}).`);
    this.name = "ErrorPlataforma";
    this.codigo = codigo;
  }
}

/**
 * Código seguro de un error de pg o de Node: el SQLSTATE o el código de red
 * (ECONNREFUSED, …); TIEMPO_AGOTADO para los tiempos agotados de pg, que no
 * traen código; DESCONOCIDO en otro caso. Nunca devuelve el mensaje.
 */
export function codigoDeError(err: unknown): string {
  if (err instanceof ErrorPlataforma) return err.codigo;
  const codigo = (err as { code?: unknown } | null)?.code;
  if (typeof codigo === "string" && /^[A-Z0-9_]{1,40}$/.test(codigo)) return codigo;
  const mensaje = err instanceof Error ? err.message : "";
  if (/timeout|timed out/i.test(mensaje)) return "TIEMPO_AGOTADO";
  return "DESCONOCIDO";
}

function crearPool(): Pool {
  const pool = new Pool({
    connectionString: process.env.PLATAFORMA_DB_URL,
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: LIMITE_PLATAFORMA_MS,
    query_timeout: LIMITE_PLATAFORMA_MS,
  });
  // Sin este manejador, un error en una conexión inactiva tumba el proceso
  // (documentación de pg, Pool). Solo se registra el código.
  pool.on("error", (err) => {
    console.error(`[plataforma] Falló una conexión inactiva con la plataforma (código ${codigoDeError(err)}).`);
  });
  return pool;
}

/** El pool de la plataforma, o null si la fuente no es «real» (fuera de producción o mal configurada). */
export function poolPlataforma(): Pool | null {
  if (fuentePlataforma().tipo !== "real") return null;
  g.__poolPlataforma ??= crearPool();
  return g.__poolPlataforma;
}

export type Consultar = (sql: string, parametros?: readonly unknown[]) => Promise<Record<string, unknown>[]>;

/**
 * Corre `trabajo` dentro de UNA transacción de solo lectura (repeatable read: todas
 * sus consultas ven la misma foto de la plataforma) y la cierra con commit. Si algo
 * falla, rollback, el cliente se descarta y se lanza ErrorPlataforma.
 */
export async function enLecturaPlataforma<T>(trabajo: (consultar: Consultar) => Promise<T>): Promise<T> {
  const pool = poolPlataforma();
  if (pool === null) throw new ErrorPlataforma("SIN_FUENTE_REAL");

  let cliente: PoolClient;
  try {
    cliente = await pool.connect();
  } catch (err) {
    throw new ErrorPlataforma(codigoDeError(err));
  }

  const consultar: Consultar = async (sql, parametros) => {
    const r = await cliente.query(sql, parametros === undefined ? undefined : [...parametros]);
    return r.rows as Record<string, unknown>[];
  };

  try {
    await cliente.query(SQL_INICIO_LECTURA);
    const valor = await trabajo(consultar);
    await cliente.query(SQL_COMMIT);
    cliente.release();
    return valor;
  } catch (err) {
    try {
      await cliente.query(SQL_ROLLBACK);
    } catch {
      // La conexión puede estar rota; se descarta abajo de todos modos.
    }
    // Con un argumento, pg destruye el cliente en vez de devolverlo al pool.
    cliente.release(true);
    throw new ErrorPlataforma(codigoDeError(err));
  }
}
