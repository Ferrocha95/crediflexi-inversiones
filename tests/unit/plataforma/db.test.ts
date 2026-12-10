import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Cliente de conexión a la plataforma (plan v4, commit 3). Se simula pg: ninguna
// prueba se conecta a una base. La URL de prueba no existe (dominio .invalid) y
// su "contraseña" es ficticia; se usa para comprobar que nunca sale en errores
// ni en registros.

interface Llamada {
  readonly sql: string;
  readonly parametros: readonly unknown[] | undefined;
}

const sim = vi.hoisted(() => ({
  configs: [] as Record<string, unknown>[],
  manejadores: {} as Record<string, (err: unknown) => void>,
  llamadas: [] as { sql: string; parametros: readonly unknown[] | undefined }[],
  liberaciones: [] as unknown[],
  /** Si la consulta coincide, se rechaza con este error. */
  falla: null as null | { si: RegExp; error: unknown },
  /** Si no es null, connect() se rechaza con este error. */
  fallaConexion: null as unknown,
  filas: [] as Record<string, unknown>[],
}));

vi.mock("pg", () => {
  class Pool {
    constructor(config: Record<string, unknown>) {
      sim.configs.push(config);
    }
    on(evento: string, f: (err: unknown) => void) {
      sim.manejadores[evento] = f;
      return this;
    }
    async connect() {
      if (sim.fallaConexion !== null) throw sim.fallaConexion;
      return {
        query: async (sql: string, parametros?: readonly unknown[]) => {
          sim.llamadas.push({ sql, parametros });
          if (sim.falla && sim.falla.si.test(sql)) throw sim.falla.error;
          return { rows: sim.filas };
        },
        release: (err?: unknown) => {
          sim.liberaciones.push(err);
        },
      };
    }
  }
  return { Pool, default: { Pool } };
});

const SECRETO = "contrasena-ficticia-db";
const URL_REAL = `postgresql://lector:${SECRETO}@plataforma.invalid:5432/prueba?sslmode=require`;

async function cargar() {
  return import("../../../src/servidor/plataforma/db");
}

function sinUrl(texto: string): void {
  expect(texto).not.toContain(SECRETO);
  expect(texto).not.toContain("plataforma.invalid");
  expect(texto).not.toContain("postgresql://");
}

beforeEach(() => {
  sim.configs.length = 0;
  sim.llamadas.length = 0;
  sim.liberaciones.length = 0;
  sim.manejadores = {};
  sim.falla = null;
  sim.fallaConexion = null;
  sim.filas = [];
  delete (globalThis as Record<string, unknown>).__poolPlataforma;
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("poolPlataforma: solo crea el pool si la fuente es «real»", () => {
  it("fuera de producción NO crea nada, aunque haya una URL real (candado D1)", async () => {
    vi.stubEnv("ENTORNO", "prueba");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const { poolPlataforma } = await cargar();
    expect(poolPlataforma()).toBeNull();
    expect(sim.configs).toHaveLength(0);
  });

  it("en producción con un valor inválido o «sintetica» NO crea nada", async () => {
    vi.stubEnv("ENTORNO", "produccion");
    for (const valor of ["sintetica", "", URL_REAL.replace("require", "disable")]) {
      vi.stubEnv("PLATAFORMA_DB_URL", valor);
      const { poolPlataforma } = await cargar();
      expect(poolPlataforma()).toBeNull();
    }
    expect(sim.configs).toHaveLength(0);
  });

  it("no crea el pool al importar el módulo, solo al primer uso", async () => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    await cargar();
    expect(sim.configs).toHaveLength(0);
  });

  it("en producción crea UN pool con max 1 y los límites del cliente en LIMITE_PLATAFORMA_MS", async () => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const { poolPlataforma } = await cargar();
    const { LIMITE_PLATAFORMA_MS } = await import("../../../src/servidor/plataforma/config");
    expect(poolPlataforma()).not.toBeNull();
    expect(sim.configs).toHaveLength(1);
    expect(sim.configs[0]).toEqual({
      connectionString: URL_REAL,
      max: 1,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: LIMITE_PLATAFORMA_MS,
      query_timeout: LIMITE_PLATAFORMA_MS,
    });
  });

  it("no pone statement_timeout, options, ssl propio ni desactiva la verificación del certificado", async () => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const { poolPlataforma } = await cargar();
    poolPlataforma();
    const config = sim.configs[0];
    expect(config).not.toHaveProperty("statement_timeout");
    expect(config).not.toHaveProperty("options");
    expect(config).not.toHaveProperty("ssl");
    expect(String(config.connectionString)).not.toMatch(/statement_timeout/);
  });

  it("un solo pool en globalThis: aunque se pida varias veces y se recargue el módulo (hot reload)", async () => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const primero = (await cargar()).poolPlataforma();
    expect((await cargar()).poolPlataforma()).toBe(primero);
    vi.resetModules();
    const recargado = (await cargar()).poolPlataforma();
    expect(recargado).toBe(primero);
    expect(sim.configs).toHaveLength(1);
  });

  it("registra pool.on('error') y solo anota el código, nunca la URL ni el error completo", async () => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const registro = vi.spyOn(console, "error").mockImplementation(() => {});
    const { poolPlataforma } = await cargar();
    poolPlataforma();
    expect(typeof sim.manejadores.error).toBe("function");

    const err = Object.assign(new Error(`conexión perdida con ${URL_REAL}`), { code: "57P01" });
    sim.manejadores.error(err);
    expect(registro).toHaveBeenCalledTimes(1);
    const args = registro.mock.calls[0];
    expect(args.some((a) => a === err || (typeof a === "object" && a !== null))).toBe(false);
    const texto = args.map(String).join(" ");
    sinUrl(texto);
    expect(texto).toContain("57P01");
  });
});

describe("enLecturaPlataforma: cada lectura en una transacción de solo lectura", () => {
  beforeEach(() => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
  });

  it("abre BEGIN … READ ONLY, corre las consultas en orden con sus parámetros, cierra con COMMIT y libera", async () => {
    sim.filas = [{ uno: 1 }];
    const { enLecturaPlataforma } = await cargar();
    const r = await enLecturaPlataforma(async (consultar) => {
      const a = await consultar("select 1 as uno");
      const b = await consultar("select $1::date as d", ["2026-12-09"]);
      return [a, b];
    });
    expect(r).toEqual([[{ uno: 1 }], [{ uno: 1 }]]);
    const sqls = sim.llamadas.map((l: Llamada) => l.sql);
    expect(sqls[0]).toMatch(/^begin\b.*\bread only\b/i);
    expect(sqls[0]).toMatch(/repeatable read/i);
    expect(sqls.slice(1, 3)).toEqual(["select 1 as uno", "select $1::date as d"]);
    expect(sim.llamadas[2].parametros).toEqual(["2026-12-09"]);
    expect(sqls[3]).toMatch(/^commit$/i);
    expect(sqls).toHaveLength(4);
    expect(sim.liberaciones).toEqual([undefined]);
  });

  it("si una consulta falla: ROLLBACK, el cliente se libera con error (el pool lo descarta) y el error no trae la URL", async () => {
    sim.falla = { si: /from x/, error: Object.assign(new Error(`falló en ${URL_REAL}`), { code: "42P01" }) };
    const { enLecturaPlataforma, ErrorPlataforma } = await cargar();
    const promesa = enLecturaPlataforma((consultar) => consultar("select a from x"));
    await expect(promesa).rejects.toBeInstanceOf(ErrorPlataforma);
    const err = await promesa.catch((e: unknown) => e);
    expect((err as { codigo: string }).codigo).toBe("42P01");
    sinUrl(String((err as Error).message));
    sinUrl(JSON.stringify(err));
    expect((err as Error).cause).toBeUndefined();
    const sqls = sim.llamadas.map((l: Llamada) => l.sql);
    expect(sqls[sqls.length - 1]).toMatch(/^rollback$/i);
    expect(sqls).not.toContain("commit");
    expect(sim.liberaciones).toHaveLength(1);
    expect(sim.liberaciones[0]).toBeTruthy();
  });

  it("los tiempos agotados de pg (sin código) se reportan como TIEMPO_AGOTADO", async () => {
    sim.falla = { si: /from lenta/, error: new Error("Query read timeout") };
    const { enLecturaPlataforma } = await cargar();
    const err = await enLecturaPlataforma((c) => c("select a from lenta")).catch((e: unknown) => e);
    expect((err as { codigo: string }).codigo).toBe("TIEMPO_AGOTADO");
  });

  it("si no se puede conectar, el error trae solo el código y no hubo transacción", async () => {
    sim.fallaConexion = Object.assign(new Error(`connect ECONNREFUSED ${URL_REAL}`), { code: "ECONNREFUSED" });
    const { enLecturaPlataforma } = await cargar();
    const err = await enLecturaPlataforma((c) => c("select 1")).catch((e: unknown) => e);
    expect((err as { codigo: string }).codigo).toBe("ECONNREFUSED");
    sinUrl(String((err as Error).message));
    expect(sim.llamadas).toHaveLength(0);
  });

  it("la conexión que no llega a tiempo (timeout expired, sin código) es TIEMPO_AGOTADO", async () => {
    sim.fallaConexion = new Error("timeout expired");
    const { enLecturaPlataforma } = await cargar();
    const err = await enLecturaPlataforma((c) => c("select 1")).catch((e: unknown) => e);
    expect((err as { codigo: string }).codigo).toBe("TIEMPO_AGOTADO");
  });

  it("fuera de producción no hay lectura real: error SIN_FUENTE_REAL y ningún pool", async () => {
    vi.stubEnv("ENTORNO", "prueba");
    const { enLecturaPlataforma } = await cargar();
    const err = await enLecturaPlataforma((c) => c("select 1")).catch((e: unknown) => e);
    expect((err as { codigo: string }).codigo).toBe("SIN_FUENTE_REAL");
    expect(sim.configs).toHaveLength(0);
  });
});
