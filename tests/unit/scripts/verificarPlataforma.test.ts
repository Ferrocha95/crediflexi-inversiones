import { beforeEach, describe, expect, it, vi } from "vitest";

// scripts/verificar-plataforma.ts (commit 7b). Lo corre Fernando a mano, una vez,
// con la URL de .env.local. AQUÍ NO se ejecuta contra nada: pg se simula y el
// cliente es un doble que devuelve filas FICTICIAS (con nombres y montos que
// nunca deben salir en la salida).

const pg = vi.hoisted(() => ({ opciones: [] as unknown[] }));
vi.mock("pg", () => {
  class Client {
    constructor(opciones: unknown) {
      pg.opciones.push(opciones);
    }
  }
  return { Client, default: { Client } };
});

const script = await import("../../../scripts/verificar-plataforma");
const sql = await import("../../../src/aplicacion/plataforma/sql");
const { LIMITE_PLATAFORMA_MS } = await import("../../../src/aplicacion/plataforma/conexion");

const URL_OK = "postgresql://lector:clave-ficticia-123@plataforma.invalid:5432/prueba?sslmode=require";
const PROHIBIDO = ["clave-ficticia-123", "plataforma.invalid", "postgresql://", "lector", "Inversionista Ficticio", "Ejecutiva Ficticia", "987654.32", "123456.78"];

const VIGENTE = { clave: "F-1", inversionista: "Inversionista Ficticio", ejecutivo: "Ejecutiva Ficticia", monto_original: "987654.32", saldo_vigente_corte: "123456.78" };
const EVENTO = { clave: "F-2", grupo: "abiertos", inversionista: "Inversionista Ficticio", monto_evento: "987654.32" };

interface Llamada {
  readonly sql: string;
  readonly parametros: unknown[] | undefined;
}

/** Cliente doble: registra cada consulta y responde según el SQL; `fallaEn` lanza ese error en esa consulta. */
function clienteDoble(opciones: { corte?: string | null; fallaEn?: string; error?: unknown; fallaAlConectar?: unknown } = {}) {
  const llamadas: Llamada[] = [];
  let cerrado = false;
  const cliente = {
    async connect() {
      if (opciones.fallaAlConectar !== undefined) throw opciones.fallaAlConectar;
    },
    async query(texto: string, parametros?: unknown[]): Promise<{ rows: unknown[] }> {
      llamadas.push({ sql: texto, parametros });
      if (opciones.fallaEn === texto) throw opciones.error;
      if (texto === sql.SQL_PRUEBA) return { rows: [{ "?column?": 1 }] };
      if (texto === sql.SQL_CORTE) {
        const corte = opciones.corte === undefined ? "2026-12-09" : opciones.corte;
        return { rows: [{ corte, cortes_distintos: corte === null ? 0 : 1, hoy: "2026-12-10" }] };
      }
      if (texto === sql.SQL_VIGENTES) return { rows: [VIGENTE, VIGENTE] };
      if (texto === sql.SQL_EVENTOS) return { rows: [EVENTO] };
      return { rows: [] };
    },
    async end() {
      cerrado = true;
    },
  };
  return { cliente, llamadas, cerrado: () => cerrado };
}

function sinNadaProhibido(salida: string) {
  for (const p of PROHIBIDO) expect(salida).not.toContain(p);
}

beforeEach(() => {
  pg.opciones.length = 0;
});

describe("verificación correcta", () => {
  it("una sola transacción de solo lectura, con el SQL de sql.ts, en orden", async () => {
    const d = clienteDoble();
    await script.verificar(URL_OK, () => d.cliente);
    expect(d.llamadas.map((l) => l.sql)).toEqual([
      sql.SQL_INICIO_LECTURA,
      sql.SQL_PRUEBA,
      sql.SQL_CORTE,
      sql.SQL_VIGENTES,
      sql.SQL_EVENTOS,
      sql.SQL_COMMIT,
    ]);
    expect(d.llamadas[2].parametros).toEqual([sql.ZONA_HORARIA]);
    expect(d.llamadas[3].parametros).toEqual(["2026-12-09"]);
    expect(d.llamadas[4].parametros).toEqual([[...sql.GRUPOS_EVENTOS]]);
    expect(d.cerrado()).toBe(true);
  });

  it("imprime OK por paso y solo conteos y fechas: ni filas, ni nombres, ni montos, ni la URL", async () => {
    const d = clienteDoble();
    const salida = script.armarSalida(await script.verificar(URL_OK, () => d.cliente));
    for (const paso of ["URL", "Conexión", "select 1", "Corte", "Vigentes", "Eventos"]) expect(salida).toMatch(new RegExp(`${paso}.*OK`));
    expect(salida).toContain("Corte: 2026-12-09");
    expect(salida).toContain("Cortes distintos: 1");
    expect(salida).toContain("Vigentes del corte: 2");
    expect(salida).toContain("Eventos: 1");
    expect(salida).not.toContain("FALLA");
    sinNadaProhibido(salida);
    expect(salida).not.toContain("F-1");
  });

  it("sin corte (vista vacía): como la app, no consulta vigentes; lo dice sin fallar", async () => {
    const d = clienteDoble({ corte: null });
    const salida = script.armarSalida(await script.verificar(URL_OK, () => d.cliente));
    expect(d.llamadas.map((l) => l.sql)).not.toContain(sql.SQL_VIGENTES);
    expect(salida).toContain("Corte: sin corte");
    expect(salida).toContain("Vigentes del corte: 0");
  });

  it("el cliente real es un pg.Client (no un pool) con el límite de 15 s y sin tocar ssl", () => {
    script.clienteReal(URL_OK);
    expect(pg.opciones).toEqual([{ connectionString: URL_OK, connectionTimeoutMillis: LIMITE_PLATAFORMA_MS, query_timeout: LIMITE_PLATAFORMA_MS }]);
  });
});

describe("fallas: código de una lista cerrada, nunca el error crudo", () => {
  const errorCrudo = (code: string | undefined) =>
    Object.assign(new Error(`password authentication failed for user "lector" at ${URL_OK} Inversionista Ficticio 987654.32`), code === undefined ? {} : { code });

  it("sin URL, URL inválida o insegura: FALLA de URL y no se crea ningún cliente", async () => {
    const casos: [string | undefined, string][] = [
      [undefined, "URL_FALTANTE"],
      ["   ", "URL_FALTANTE"],
      ["no es url", "URL_INVALIDA"],
      ["postgresql://lector:clave-ficticia-123@plataforma.invalid:5432/prueba?sslmode=disable", "URL_INSEGURA"],
      ["postgresql://lector:clave-ficticia-123@plataforma.invalid:5432/prueba", "URL_INSEGURA"],
    ];
    for (const [url, codigo] of casos) {
      let creados = 0;
      const salida = script.armarSalida(
        await script.verificar(url, () => {
          creados += 1;
          return clienteDoble().cliente;
        }),
      );
      expect(salida).toContain(`URL: FALLA (${codigo})`);
      expect(creados).toBe(0);
      sinNadaProhibido(salida);
    }
  });

  it.each([
    ["28P01", "ACCESO_RECHAZADO"],
    ["42501", "ACCESO_RECHAZADO"],
    ["ECONNREFUSED", "CONEXION"],
    ["ENOTFOUND", "CONEXION"],
    ["53300", "CONEXIONES_OCUPADAS"],
    ["57014", "TIEMPO_AGOTADO"],
    ["SELF_SIGNED_CERT_IN_CHAIN", "CERTIFICADO"],
    ["42P01", "VISTA_CAMBIADA"],
    ["42703", "VISTA_CAMBIADA"],
    ["25006", "SOLO_LECTURA"],
  ])("pg %s → FALLA (%s), sin el mensaje crudo", async (code, esperado) => {
    const d = clienteDoble({ fallaEn: sql.SQL_VIGENTES, error: errorCrudo(code) });
    const salida = script.armarSalida(await script.verificar(URL_OK, () => d.cliente));
    expect(salida).toContain(`Vigentes: FALLA (${esperado})`);
    expect(salida).not.toContain("password authentication");
    sinNadaProhibido(salida);
    // Rollback y cierre; no se sigue con eventos.
    expect(d.llamadas.map((l) => l.sql)).toContain(sql.SQL_ROLLBACK);
    expect(d.llamadas.map((l) => l.sql)).not.toContain(sql.SQL_EVENTOS);
    expect(d.cerrado()).toBe(true);
  });

  it("código desconocido, raro o sin código: FALLA (DESCONOCIDO)", async () => {
    for (const code of ["XX999", "28P01; drop table x", undefined]) {
      const d = clienteDoble({ fallaEn: sql.SQL_CORTE, error: errorCrudo(code) });
      const salida = script.armarSalida(await script.verificar(URL_OK, () => d.cliente));
      expect(salida).toContain("Corte: FALLA (DESCONOCIDO)");
      sinNadaProhibido(salida);
    }
  });

  it("tiempo agotado del cliente (sin código, «timeout» en el mensaje): FALLA (TIEMPO_AGOTADO)", async () => {
    const d = clienteDoble({ fallaEn: sql.SQL_EVENTOS, error: new Error("Query read timeout") });
    expect(script.armarSalida(await script.verificar(URL_OK, () => d.cliente))).toContain("Eventos: FALLA (TIEMPO_AGOTADO)");
  });

  it("si no conecta: Conexión FALLA, sin consultas", async () => {
    const d = clienteDoble({ fallaAlConectar: errorCrudo("ECONNREFUSED") });
    const salida = script.armarSalida(await script.verificar(URL_OK, () => d.cliente));
    expect(salida).toContain("Conexión: FALLA (CONEXION)");
    expect(d.llamadas).toEqual([]);
    sinNadaProhibido(salida);
  });

  it("forma inesperada del corte (la vista cambió): FALLA (FORMA_INESPERADA)", async () => {
    const d = clienteDoble();
    const query = d.cliente.query;
    d.cliente.query = async (texto: string, parametros?: unknown[]) =>
      texto === sql.SQL_CORTE ? { rows: [{ corte: 20261209, cortes_distintos: "uno", hoy: null }] } : query(texto, parametros);
    expect(script.armarSalida(await script.verificar(URL_OK, () => d.cliente))).toContain("Corte: FALLA (FORMA_INESPERADA)");
  });

  it("todos los códigos que puede imprimir son de la lista cerrada", () => {
    expect([...script.CODIGOS].sort()).toEqual(
      [
        "ACCESO_RECHAZADO",
        "CERTIFICADO",
        "CONEXION",
        "CONEXIONES_OCUPADAS",
        "DESCONOCIDO",
        "FORMA_INESPERADA",
        "SOLO_LECTURA",
        "TIEMPO_AGOTADO",
        "URL_FALTANTE",
        "URL_INSEGURA",
        "URL_INVALIDA",
        "VISTA_CAMBIADA",
      ].sort(),
    );
    for (const raro of [null, 42, "28P01; drop", { code: "XX" }]) expect(script.CODIGOS).toContain(script.codigoDe(raro));
  });
});
