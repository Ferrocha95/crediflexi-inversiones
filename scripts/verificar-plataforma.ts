// Verificación de la conexión a la plataforma (commit 7b). Se corre A MANO, una
// vez, desde la raíz del repositorio:
//
//   npm run verificar-plataforma
//
// Lee PLATAFORMA_DB_URL de .env.local (process.loadEnvFile) y, en UNA
// transacción de solo lectura, corre select 1 y las tres consultas de la app
// (corte, vigentes y eventos), con el MISMO SQL (src/aplicacion/plataforma/sql.ts)
// y la misma revisión de la URL (src/aplicacion/plataforma/conexion.ts).
//
// Imprime solo OK o FALLA (CÓDIGO) por paso y conteos. NUNCA imprime filas,
// nombres, montos, la URL, el usuario, el host ni el error crudo de pg: los
// códigos salen de una lista cerrada. Las pruebas automáticas no lo ejecutan
// (tests/unit/scripts/verificarPlataforma.test.ts lo importa con pg simulado).

import { pathToFileURL } from "node:url";
import pg from "pg";
import { LIMITE_PLATAFORMA_MS, MENSAJE_SSL_INSEGURO, revisarUrlPlataforma } from "../src/aplicacion/plataforma/conexion";
import {
  GRUPOS_EVENTOS,
  SQL_COMMIT,
  SQL_CORTE,
  SQL_EVENTOS,
  SQL_INICIO_LECTURA,
  SQL_PRUEBA,
  SQL_ROLLBACK,
  SQL_VIGENTES,
  ZONA_HORARIA,
} from "../src/aplicacion/plataforma/sql";

/** Los únicos códigos que puede imprimir. */
export const CODIGOS = [
  "URL_FALTANTE",
  "URL_INVALIDA",
  "URL_INSEGURA",
  "CONEXION",
  "CONEXIONES_OCUPADAS",
  "TIEMPO_AGOTADO",
  "ACCESO_RECHAZADO",
  "CERTIFICADO",
  "VISTA_CAMBIADA",
  "FORMA_INESPERADA",
  "SOLO_LECTURA",
  "DESCONOCIDO",
] as const;

export type Codigo = (typeof CODIGOS)[number];

/** Código de pg (SQLSTATE) o de Node → código de la lista. Lo que no está aquí es DESCONOCIDO. */
const POR_CODIGO: Readonly<Record<string, Codigo>> = {
  ECONNREFUSED: "CONEXION",
  ENOTFOUND: "CONEXION",
  ECONNRESET: "CONEXION",
  ETIMEDOUT: "CONEXION",
  EAI_AGAIN: "CONEXION",
  "57P01": "CONEXION",
  "08006": "CONEXION",
  "08001": "CONEXION",
  "53300": "CONEXIONES_OCUPADAS",
  "57014": "TIEMPO_AGOTADO",
  "28P01": "ACCESO_RECHAZADO",
  "28000": "ACCESO_RECHAZADO",
  "42501": "ACCESO_RECHAZADO",
  SELF_SIGNED_CERT_IN_CHAIN: "CERTIFICADO",
  DEPTH_ZERO_SELF_SIGNED_CERT: "CERTIFICADO",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "CERTIFICADO",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "CERTIFICADO",
  CERT_HAS_EXPIRED: "CERTIFICADO",
  ERR_TLS_CERT_ALTNAME_INVALID: "CERTIFICADO",
  "42P01": "VISTA_CAMBIADA",
  "42703": "VISTA_CAMBIADA",
  "25006": "SOLO_LECTURA",
};

/** La fila del corte no tiene la forma esperada (la vista cambió). */
class FormaInesperada extends Error {}

/** Código de la lista para cualquier error. Nunca usa el mensaje salvo para reconocer un tiempo agotado sin código. */
export function codigoDe(err: unknown): Codigo {
  if (err instanceof FormaInesperada) return "FORMA_INESPERADA";
  const code = typeof err === "object" && err !== null && "code" in err ? (err as { code: unknown }).code : undefined;
  if (typeof code === "string" && Object.hasOwn(POR_CODIGO, code)) return POR_CODIGO[code];
  if (code === undefined && err instanceof Error && /timeout|timed out/i.test(err.message)) return "TIEMPO_AGOTADO";
  return "DESCONOCIDO";
}

export type Paso = { readonly nombre: string; readonly estado: "OK" } | { readonly nombre: string; readonly estado: "FALLA"; readonly codigo: Codigo };

export interface Resumen {
  /** AAAA-MM-DD, o null si la vista no tiene corte. */
  readonly corte: string | null;
  readonly cortesDistintos: number;
  /** AAAA-MM-DD según la plataforma. */
  readonly hoy: string;
  readonly vigentes: number;
  readonly eventos: number;
}

export interface Resultado {
  readonly pasos: readonly Paso[];
  /** Solo si todos los pasos salieron bien. */
  readonly resumen: Resumen | null;
}

/** Lo mínimo de pg.Client que usa la verificación (en las pruebas es un doble). */
export interface ClienteMinimo {
  connect(): Promise<unknown>;
  query(sql: string, parametros?: unknown[]): Promise<{ rows: unknown[] }>;
  end(): Promise<unknown>;
}

/** Un pg.Client (no un pool): una sola conexión, con el mismo límite de 15 s que la app. No toca ssl: lo decide sslmode. */
export function clienteReal(url: string): ClienteMinimo {
  const cliente = new pg.Client({ connectionString: url, connectionTimeoutMillis: LIMITE_PLATAFORMA_MS, query_timeout: LIMITE_PLATAFORMA_MS });
  // Un error de la conexión fuera de una consulta no debe tumbar el proceso imprimiendo el error crudo.
  cliente.on?.("error", () => undefined);
  return cliente;
}

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Valida la fila del corte como lo hace la app (consultas.ts). */
function leerCorte(filas: unknown[]): { corte: string | null; cortesDistintos: number; hoy: string } {
  const f = (filas[0] ?? {}) as Record<string, unknown>;
  const { corte, cortes_distintos: cortes, hoy } = f;
  const corteOk = corte === null || (typeof corte === "string" && RE_FECHA.test(corte));
  if (!corteOk || typeof hoy !== "string" || !RE_FECHA.test(hoy) || typeof cortes !== "number" || !Number.isInteger(cortes)) {
    throw new FormaInesperada();
  }
  return { corte: corte as string | null, cortesDistintos: cortes, hoy };
}

/**
 * Corre la verificación. `crear` da el cliente (pg.Client en el script; un doble
 * en las pruebas). No imprime nada: devuelve los pasos y el resumen.
 */
export async function verificar(url: string | undefined, crear: (url: string) => ClienteMinimo): Promise<Resultado> {
  const pasos: Paso[] = [];
  const falla = (nombre: string, codigo: Codigo): Resultado => {
    pasos.push({ nombre, estado: "FALLA", codigo });
    return { pasos, resumen: null };
  };

  const limpio = (url ?? "").trim();
  if (limpio === "") return falla("URL", "URL_FALTANTE");
  const problema = revisarUrlPlataforma(limpio);
  if (problema !== null) return falla("URL", problema === MENSAJE_SSL_INSEGURO ? "URL_INSEGURA" : "URL_INVALIDA");
  pasos.push({ nombre: "URL", estado: "OK" });

  const cliente = crear(limpio);
  try {
    try {
      await cliente.connect();
    } catch (err) {
      return falla("Conexión", codigoDe(err));
    }
    pasos.push({ nombre: "Conexión", estado: "OK" });

    let paso = "Transacción de solo lectura";
    try {
      await cliente.query(SQL_INICIO_LECTURA);
      pasos.push({ nombre: paso, estado: "OK" });

      paso = SQL_PRUEBA;
      await cliente.query(SQL_PRUEBA);
      pasos.push({ nombre: paso, estado: "OK" });

      paso = "Corte";
      const c = leerCorte((await cliente.query(SQL_CORTE, [ZONA_HORARIA])).rows);
      pasos.push({ nombre: paso, estado: "OK" });

      paso = "Vigentes";
      // Como la app: sin corte no se consultan las vigentes.
      const vigentes = c.corte === null ? 0 : (await cliente.query(SQL_VIGENTES, [c.corte])).rows.length;
      pasos.push({ nombre: paso, estado: "OK" });

      paso = "Eventos";
      const eventos = (await cliente.query(SQL_EVENTOS, [[...GRUPOS_EVENTOS]])).rows.length;
      pasos.push({ nombre: paso, estado: "OK" });

      paso = "Cierre de la transacción";
      await cliente.query(SQL_COMMIT);
      pasos.push({ nombre: paso, estado: "OK" });

      return { pasos, resumen: { corte: c.corte, cortesDistintos: c.cortesDistintos, hoy: c.hoy, vigentes, eventos } };
    } catch (err) {
      try {
        await cliente.query(SQL_ROLLBACK);
      } catch {
        // La conexión puede estar rota; se cierra abajo de todos modos.
      }
      return falla(paso, codigoDe(err));
    }
  } finally {
    try {
      await cliente.end();
    } catch {
      // Nada que hacer: solo se cierra.
    }
  }
}

/** El texto que se imprime: OK/FALLA por paso y, si todo salió bien, conteos y fechas. Pura. */
export function armarSalida(r: Resultado): string {
  const lineas = ["Verificación de la plataforma (solo lectura)", ""];
  for (const p of r.pasos) lineas.push(p.estado === "OK" ? `${p.nombre}: OK` : `${p.nombre}: FALLA (${p.codigo})`);
  if (r.resumen !== null) {
    const s = r.resumen;
    lineas.push(
      "",
      `Corte: ${s.corte ?? "sin corte"}`,
      `Cortes distintos: ${s.cortesDistintos}`,
      `Hoy según la plataforma: ${s.hoy}`,
      `Vigentes del corte: ${s.vigentes}`,
      `Eventos: ${s.eventos}`,
    );
  }
  lineas.push("", r.resumen !== null ? "Resultado: OK" : "Resultado: FALLA");
  return `${lineas.join("\n")}\n`;
}

async function principal(): Promise<void> {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // Sin .env.local: se usa PLATAFORMA_DB_URL del proceso, si existe (si no, URL_FALTANTE).
  }
  let resultado: Resultado;
  try {
    resultado = await verificar(process.env.PLATAFORMA_DB_URL, clienteReal);
  } catch {
    resultado = { pasos: [{ nombre: "Verificación", estado: "FALLA", codigo: "DESCONOCIDO" }], resumen: null };
  }
  process.stdout.write(armarSalida(resultado));
  process.exitCode = resultado.resumen !== null ? 0 : 1;
}

// Solo corre si es el archivo de entrada: importarlo (en las pruebas) no hace nada.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void principal();
