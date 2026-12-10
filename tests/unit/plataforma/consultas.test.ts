import { beforeEach, describe, expect, it, vi } from "vitest";
import { COLUMNAS_EVENTOS, COLUMNAS_VIGENTES } from "../../../src/aplicacion/plataforma/columnas";

// Consultas a la plataforma (plan v4, commit 4). Se simula db.ts: cada lectura
// debe correr DENTRO de enLecturaPlataforma (la transacción de solo lectura), con
// el SQL construido desde las listas de columnas y los valores como parámetros.
// Ninguna prueba se conecta a una base.

const sim = vi.hoisted(() => ({
  lecturas: 0,
  llamadas: [] as { sql: string; parametros: readonly unknown[] | undefined; dentro: boolean }[],
  respuestas: [] as (Record<string, unknown>[] | Error)[],
  dentro: false,
  falla: null as null | Error,
}));

vi.mock("../../../src/servidor/plataforma/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../src/servidor/plataforma/db")>();
  return {
    ...real,
    enLecturaPlataforma: async <T,>(trabajo: (c: (sql: string, p?: readonly unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>) => {
      sim.lecturas += 1;
      if (sim.falla) throw sim.falla;
      sim.dentro = true;
      try {
        return await trabajo(async (sql, parametros) => {
          sim.llamadas.push({ sql, parametros, dentro: sim.dentro });
          const r = sim.respuestas.shift();
          if (r instanceof Error) throw new real.ErrorPlataforma(real.codigoDeError(r));
          return r ?? [];
        });
      } finally {
        sim.dentro = false;
      }
    },
  };
});

const { leerVigentesReales, leerEventosReales, SQL_CORTE, SQL_VIGENTES, SQL_EVENTOS, GRUPOS_EVENTOS, ZONA_HORARIA } = await import(
  "../../../src/servidor/plataforma/consultas"
);
const { ErrorPlataforma } = await import("../../../src/servidor/plataforma/db");

const CORTE = { corte: "2026-12-09", cortes_distintos: 1, hoy: "2026-12-10" };

beforeEach(() => {
  sim.lecturas = 0;
  sim.llamadas.length = 0;
  sim.respuestas = [];
  sim.dentro = false;
  sim.falla = null;
});

/** Expresiones de la lista del select, una por línea (así se construyen). */
function expresionesDelSelect(sql: string): string[] {
  const m = /^select\s+([\s\S]+?)\s+from\s/i.exec(sql.trim());
  if (m === null) throw new Error("La consulta no tiene la forma select … from");
  return m[1].split(/,\s*\n/).map((e) => e.trim());
}

/** Columna que lee cada expresión; exige que el alias sea la misma columna. */
function columnaDe(expresion: string): string {
  const m = /^(?:to_char\((\w+), 'YYYY-MM-DD'\)|(\w+)::text|(\w+)) as (\w+)$/.exec(expresion) ?? /^(\w+)$/.exec(expresion);
  if (m === null) throw new Error(`Expresión no reconocida: ${expresion}`);
  const columna = m[1] ?? m[2] ?? m[3];
  const alias = m[4] ?? columna;
  expect(alias).toBe(columna);
  return columna;
}

describe("el SQL se construye con las listas de columnas", () => {
  it("ninguna consulta usa select * ni escribe", () => {
    for (const sql of [SQL_CORTE, SQL_VIGENTES, SQL_EVENTOS]) {
      expect(sql).not.toMatch(/\*/);
      expect(sql.trim()).toMatch(/^select\s/i);
      expect(sql).not.toMatch(/\b(insert|update|delete|drop|alter|create|grant|truncate|copy|merge|call)\b/i);
      expect(sql).not.toMatch(/;/);
    }
  });

  it("vigentes: lee exactamente las 15 columnas, en orden, y nada fuera de la lista", () => {
    expect(expresionesDelSelect(SQL_VIGENTES).map(columnaDe)).toEqual([...COLUMNAS_VIGENTES]);
    expect(SQL_VIGENTES).toMatch(/from externo\.inversiones_vigentes\s/);
  });

  it("eventos: lee exactamente las 19 columnas, en orden, y nada fuera de la lista", () => {
    expect(expresionesDelSelect(SQL_EVENTOS).map(columnaDe)).toEqual([...COLUMNAS_EVENTOS]);
    expect(SQL_EVENTOS).toMatch(/from externo\.inversiones_eventos\s/);
  });

  it("fechas como texto AAAA-MM-DD y montos como texto, desde el SQL", () => {
    for (const c of ["apertura", "fecha_fin", "fecha_corte"]) expect(SQL_VIGENTES).toContain(`to_char(${c}, 'YYYY-MM-DD') as ${c}`);
    for (const c of ["monto_original", "saldo_vigente_corte", "sobretasa_actual"]) expect(SQL_VIGENTES).toContain(`${c}::text as ${c}`);
    for (const c of ["fecha_evento", "apertura", "fecha_fin"]) expect(SQL_EVENTOS).toContain(`to_char(${c}, 'YYYY-MM-DD') as ${c}`);
    for (const c of ["monto_evento", "monto_original", "saldo_antes_evento", "saldo_despues_evento", "sobretasa_actual"]) {
      expect(SQL_EVENTOS).toContain(`${c}::text as ${c}`);
    }
  });

  it("el corte sale de inversiones_vigentes con max(fecha_corte); la zona horaria va como parámetro", () => {
    expect(SQL_CORTE).toMatch(/max\(fecha_corte\)/);
    expect(SQL_CORTE).toMatch(/from externo\.inversiones_vigentes$/);
    expect(SQL_CORTE).toMatch(/at time zone \$1/);
    expect(ZONA_HORARIA).toBe("America/Mexico_City");
  });

  it("vigentes filtra por el corte con $1; eventos filtra por grupo con $1 y NO menciona fecha_corte", () => {
    expect(SQL_VIGENTES).toMatch(/where fecha_corte = \$1::date/);
    expect(SQL_EVENTOS).toMatch(/where grupo = any\(\$1::text\[\]\)/);
    expect(SQL_EVENTOS).not.toMatch(/fecha_corte/);
    expect([...GRUPOS_EVENTOS]).toEqual(["abiertos", "vencidos"]);
  });

  it("ninguna consulta pide dias_para_vencer", () => {
    for (const sql of [SQL_CORTE, SQL_VIGENTES, SQL_EVENTOS]) expect(sql).not.toMatch(/dias_para_vencer/);
  });
});

describe("leerVigentesReales", () => {
  it("una sola transacción: corte (con la zona como parámetro) y vigentes del corte más reciente (con el corte como parámetro)", async () => {
    const fila = { clave: "INV-1" };
    sim.respuestas = [[CORTE], [fila]];
    const r = await leerVigentesReales();
    expect(sim.lecturas).toBe(1);
    expect(sim.llamadas.map((l) => [l.sql, l.parametros])).toEqual([
      [SQL_CORTE, ["America/Mexico_City"]],
      [SQL_VIGENTES, ["2026-12-09"]],
    ]);
    expect(sim.llamadas.every((l) => l.dentro)).toBe(true);
    expect(r).toEqual({ ok: true, corte: "2026-12-09", cortesDistintos: 1, hoy: "2026-12-10", filas: [fila] });
  });

  it("el corte nunca va dentro del texto del SQL", async () => {
    sim.respuestas = [[CORTE], []];
    await leerVigentesReales();
    for (const l of sim.llamadas) expect(l.sql).not.toContain("2026-12-09");
  });

  it("con varios cortes, informa cuántos y lee solo el más reciente", async () => {
    sim.respuestas = [[{ ...CORTE, cortes_distintos: 3 }], []];
    const r = await leerVigentesReales();
    expect(r).toMatchObject({ ok: true, corte: "2026-12-09", cortesDistintos: 3 });
    expect(sim.llamadas[1].parametros).toEqual(["2026-12-09"]);
  });

  it("si la vista está vacía (sin corte), no consulta filas y lo dice sin error", async () => {
    sim.respuestas = [[{ corte: null, cortes_distintos: 0, hoy: "2026-12-10" }]];
    const r = await leerVigentesReales();
    expect(r).toEqual({ ok: true, corte: null, cortesDistintos: 0, hoy: "2026-12-10", filas: [] });
    expect(sim.llamadas).toHaveLength(1);
  });

  it("si el corte o hoy no tienen la forma AAAA-MM-DD, es un error claro (la vista cambió)", async () => {
    sim.respuestas = [[{ corte: "09/12/2026", cortes_distintos: 1, hoy: "2026-12-10" }]];
    const r = await leerVigentesReales();
    expect(r.ok).toBe(false);
    expect(!r.ok && r.mensaje).toMatch(/cambió la forma/);
  });

  it("un error de la base se convierte en mensaje en español, sin el error crudo", async () => {
    sim.respuestas = [[CORTE], Object.assign(new Error("relation does not exist ... postgresql://x"), { code: "42P01" })];
    const r = await leerVigentesReales();
    expect(r.ok).toBe(false);
    expect(!r.ok && r.mensaje).toMatch(/cambió la forma/);
    expect(JSON.stringify(r)).not.toMatch(/postgresql:|relation/);
  });

  it("si no responde a tiempo, el mensaje habla de los 15 segundos", async () => {
    sim.falla = new ErrorPlataforma("TIEMPO_AGOTADO");
    const r = await leerVigentesReales();
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.mensaje).toMatch(/15 segundos/);
  });
});

describe("leerEventosReales", () => {
  it("una sola transacción: el corte sale de vigentes y los eventos se filtran por grupo con parámetro", async () => {
    const ev = { grupo: "vencidos" };
    sim.respuestas = [[CORTE], [ev]];
    const r = await leerEventosReales();
    expect(sim.lecturas).toBe(1);
    expect(sim.llamadas.map((l) => [l.sql, l.parametros])).toEqual([
      [SQL_CORTE, ["America/Mexico_City"]],
      [SQL_EVENTOS, [["abiertos", "vencidos"]]],
    ]);
    expect(sim.llamadas.every((l) => l.dentro)).toBe(true);
    expect(r).toEqual({ ok: true, corte: "2026-12-09", cortesDistintos: 1, hoy: "2026-12-10", filas: [ev] });
  });
});
