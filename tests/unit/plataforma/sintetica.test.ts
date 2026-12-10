import { describe, expect, it, vi } from "vitest";
import { COLUMNAS_EVENTOS, COLUMNAS_VIGENTES } from "../../../src/aplicacion/plataforma/columnas";
import { convertirEventos, convertirVigentes } from "../../../src/aplicacion/plataforma/filas";

// Fuente sintética (plan v4, D1): filas inventadas con EXACTAMENTE las columnas
// y la forma que devuelven las consultas a la plataforma (fechas AAAA-MM-DD,
// montos como texto decimal), para ver las pantallas en desarrollo sin base de
// datos. Nada real: nombres que dicen «Sintético», sin datos bancarios.

const pg = vi.hoisted(() => ({ creados: 0 }));
vi.mock("pg", () => {
  class Pool {
    constructor() {
      pg.creados += 1;
    }
  }
  return { Pool, default: { Pool } };
});

const { lecturaSintetica } = await import("../../../src/servidor/plataforma/sintetica");

const HOY = "2026-12-10";
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MONTO = /^\d+\.\d{2}$/;
const RE_PROHIBIDA = /\b(CLABE|CUENTA|TARJETA|RFC|CURP|INE|BANCO)\b/i;

const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

describe("lecturaSintetica", () => {
  const l = lecturaSintetica(HOY);

  it("el corte es de AYER (así también se ve el aviso de datos que no son del día), con un solo corte", () => {
    expect(l.corte).toBe("2026-12-09");
    expect(l.cortesDistintos).toBe(1);
    expect(l.vigentes.every((f) => f.fecha_corte === l.corte)).toBe(true);
  });

  it("cada vigente trae exactamente las 15 columnas de la consulta, en orden", () => {
    expect(l.vigentes.length).toBeGreaterThanOrEqual(6);
    for (const f of l.vigentes) expect(Object.keys(f)).toEqual([...COLUMNAS_VIGENTES]);
  });

  it("cada evento trae exactamente las 19 columnas de la consulta (sin fecha_corte), en orden", () => {
    expect(l.eventos.length).toBeGreaterThanOrEqual(2);
    for (const f of l.eventos) {
      expect(Object.keys(f)).toEqual([...COLUMNAS_EVENTOS]);
      expect(f).not.toHaveProperty("fecha_corte");
    }
  });

  it("nunca trae dias_para_vencer", () => {
    expect(JSON.stringify(l)).not.toContain("dias_para_vencer");
  });

  it("fechas AAAA-MM-DD y montos como texto con 2 decimales (la misma forma que la consulta real)", () => {
    for (const f of l.vigentes) {
      for (const c of ["apertura", "fecha_fin", "fecha_corte"] as const) expect(f[c]).toMatch(RE_FECHA);
      for (const c of ["monto_original", "saldo_vigente_corte"] as const) expect(f[c]).toMatch(RE_MONTO);
      expect(f.sobretasa_actual).toMatch(/^\d+(\.\d+)?$/);
      expect(Number.isInteger(f.plazo)).toBe(true);
    }
    for (const f of l.eventos) {
      for (const c of ["fecha_evento", "apertura", "fecha_fin"] as const) expect(f[c]).toMatch(RE_FECHA);
      for (const c of ["monto_evento", "monto_original", "saldo_antes_evento", "saldo_despues_evento"] as const) {
        expect(f[c]).toMatch(RE_MONTO);
      }
    }
  });

  it("hay vencidas, próximas a vencer (0 a 30 días) y lejanas (más de 90), contando desde hoy", () => {
    const d = l.vigentes.map((f) => dias(HOY, f.fecha_fin));
    expect(d.some((x) => x < 0)).toBe(true);
    expect(d.some((x) => x >= 0 && x <= 30)).toBe(true);
    expect(d.some((x) => x > 90)).toBe(true);
  });

  it("hay eventos de los dos grupos y ninguno después del corte", () => {
    expect(new Set(l.eventos.map((e) => e.grupo))).toEqual(new Set(["abiertos", "vencidos"]));
    expect(l.eventos.every((e) => e.fecha_evento <= l.corte)).toBe(true);
  });

  it("los nombres son evidentemente inventados y ninguna columna ni valor parece dato bancario", () => {
    for (const f of [...l.vigentes, ...l.eventos]) {
      for (const c of ["inversionista", "ejecutivo", "gerente_ejecutivo", "gerente_inversion"] as const) {
        expect(f[c]).toMatch(/Sintétic/);
      }
      for (const [col, valor] of Object.entries(f)) {
        expect(col).not.toMatch(RE_PROHIBIDA);
        expect(String(valor)).not.toMatch(/\d{16,18}/);
      }
    }
  });

  it("las filas pasan por filas.ts (la misma ruta que la fuente real) sin ninguna descartada", () => {
    const v = convertirVigentes(l.vigentes);
    const e = convertirEventos(l.eventos);
    expect(v.descartadas).toEqual([]);
    expect(e.descartadas).toEqual([]);
    expect(v.inversiones).toHaveLength(l.vigentes.length);
    expect(e.eventos).toHaveLength(l.eventos.length);
  });

  it("no aparece ninguna CLABE, cuenta, banco ni URL en ninguna parte", () => {
    const texto = JSON.stringify(l);
    expect(texto).not.toMatch(/clabe|cuenta|banco|tarjeta/i);
    expect(texto).not.toMatch(/postgres(ql)?:\/\/|https?:\/\/|www\.|@/i);
  });

  it("es determinista y no crea ningún pool", () => {
    expect(lecturaSintetica(HOY)).toEqual(l);
    expect(pg.creados).toBe(0);
  });
});
