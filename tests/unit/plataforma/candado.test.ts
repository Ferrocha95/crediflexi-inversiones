import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Candado D1 de punta a punta (plan v4, 10/12/2026): fuera de producción la app
// NUNCA crea el pool de la plataforma, aunque PLATAFORMA_DB_URL traiga una URL
// real. Se simula pg: si alguien llegara a crear un Pool, el espía lo registra.
// Ninguna URL de estas pruebas existe (dominio .invalid).

const pg = vi.hoisted(() => ({ creados: 0 }));

vi.mock("pg", () => {
  class Pool {
    constructor() {
      pg.creados += 1;
    }
    on() {
      return this;
    }
    connect() {
      return Promise.reject(new Error("La prueba no debe conectarse"));
    }
  }
  return { Pool, default: { Pool } };
});

const { leerVigentesPlataforma, leerEventosPlataforma } = await import("../../../src/servidor/plataforma/fuente");

const URL_REAL = "postgresql://lector:contrasena-ficticia@plataforma.invalid:5432/prueba?sslmode=require";

beforeEach(() => {
  pg.creados = 0;
  delete (globalThis as Record<string, unknown>).__poolPlataforma;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fuera de producción la app nunca crea el pool", () => {
  for (const entorno of [undefined, "prueba"]) {
    describe(`ENTORNO=${entorno ?? "(sin definir)"}`, () => {
      beforeEach(() => {
        if (entorno === undefined) vi.stubEnv("ENTORNO", undefined);
        else vi.stubEnv("ENTORNO", entorno);
      });

      it("sin PLATAFORMA_DB_URL: lee la fuente sintética, sin aviso", async () => {
        vi.stubEnv("PLATAFORMA_DB_URL", undefined);
        const r = await leerVigentesPlataforma();
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.origen).toBe("sintetica");
        expect(r.aviso).toBeNull();
        expect(r.filas.length).toBeGreaterThan(0);
        expect(pg.creados).toBe(0);
      });

      it("con una URL real: la ignora, lee la sintética y avisa, sin repetir la URL", async () => {
        vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
        for (const r of [await leerVigentesPlataforma(), await leerEventosPlataforma()]) {
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          expect(r.origen).toBe("sintetica");
          expect(r.aviso).toMatch(/datos sintéticos/);
          expect(JSON.stringify(r)).not.toContain("plataforma.invalid");
          expect(JSON.stringify(r)).not.toContain("contrasena-ficticia");
        }
        expect(pg.creados).toBe(0);
      });

      it("«desactivada»: no lee nada y lo dice", async () => {
        vi.stubEnv("PLATAFORMA_DB_URL", "desactivada");
        const r = await leerVigentesPlataforma();
        expect(r).toMatchObject({ ok: false, tipo: "desactivada" });
        expect(pg.creados).toBe(0);
      });
    });
  }
});

describe("en producción", () => {
  beforeEach(() => vi.stubEnv("ENTORNO", "produccion"));

  it("«sintetica» es un error y no crea el pool", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", "sintetica");
    const r = await leerVigentesPlataforma();
    expect(r).toMatchObject({ ok: false, tipo: "error" });
    expect(pg.creados).toBe(0);
  });

  it("sin variable es un error de configuración y no crea el pool", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", undefined);
    const r = await leerVigentesPlataforma();
    expect(r).toMatchObject({ ok: false, tipo: "error" });
    expect(pg.creados).toBe(0);
  });
});
