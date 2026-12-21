import { describe, expect, it } from "vitest";

/*
 * Biblioteca, vigencias (C:\dev\informes\biblioteca_versiones_plan.md §3.1,
 * BV-2 y BV-3). Funciones puras de src/aplicacion/biblioteca/vigencia.ts. Los
 * cortes llegan como argumento (parámetro propio de Biblioteca, decisión 5):
 * ningún 30, 60 ni 90 vive en el módulo. Decisiones del 21/12/2026:
 * - la vigencia es opcional; si se captura, debe ser una fecha futura (7);
 * - un documento vencido se marca, no se archiva solo (8).
 */

const cargar = () => import("../../../src/aplicacion/biblioteca/vigencia");
const HOY = "2026-12-21";

describe("BV-2: estadoVigencia agrupa por los cortes del parámetro", () => {
  it("con [30, 60, 90]: 0 a 30, 31 a 60, 61 a 90, más de 90 y vencido aparte", async () => {
    const { estadoVigencia } = await cargar();
    const cortes = [30, 60, 90];
    expect(estadoVigencia("2026-12-21", HOY, cortes)).toMatchObject({ estado: "POR_VENCER", dias: 0, corte: 30 });
    expect(estadoVigencia("2027-01-20", HOY, cortes)).toMatchObject({ estado: "POR_VENCER", dias: 30, corte: 30 });
    expect(estadoVigencia("2027-01-21", HOY, cortes)).toMatchObject({ estado: "POR_VENCER", dias: 31, corte: 60 });
    expect(estadoVigencia("2027-03-21", HOY, cortes)).toMatchObject({ estado: "POR_VENCER", dias: 90, corte: 90 });
    expect(estadoVigencia("2027-03-22", HOY, cortes)).toMatchObject({ estado: "VIGENTE", dias: 91 });
    expect(estadoVigencia("2026-12-20", HOY, cortes)).toMatchObject({ estado: "VENCIDO" });
  });

  it("los cortes salen del argumento: con [15, 45] el día 16 ya es del segundo grupo", async () => {
    const { estadoVigencia } = await cargar();
    expect(estadoVigencia("2027-01-05", HOY, [15, 45])).toMatchObject({ estado: "POR_VENCER", dias: 15, corte: 15 });
    expect(estadoVigencia("2027-01-06", HOY, [15, 45])).toMatchObject({ estado: "POR_VENCER", dias: 16, corte: 45 });
  });

  it("sin fecha: sin vigencia, sin alerta", async () => {
    const { estadoVigencia } = await cargar();
    expect(estadoVigencia(null, HOY, [30, 60, 90])).toEqual({ estado: "SIN_VIGENCIA" });
  });
});

describe("BV-3: validarFechaVigencia (opcional; si se captura, futura)", () => {
  it("vacío o nulo es válido: la vigencia es opcional", async () => {
    const { validarFechaVigencia } = await cargar();
    expect(validarFechaVigencia("", HOY)).toEqual({ ok: true, valor: null });
    expect(validarFechaVigencia(null, HOY)).toEqual({ ok: true, valor: null });
    expect(validarFechaVigencia(undefined, HOY)).toEqual({ ok: true, valor: null });
  });

  it("una fecha AAAA-MM-DD posterior a hoy es válida", async () => {
    const { validarFechaVigencia } = await cargar();
    expect(validarFechaVigencia("2026-12-22", HOY)).toEqual({ ok: true, valor: "2026-12-22" });
  });

  it("hoy y cualquier fecha pasada se rechazan, con un mensaje claro en español", async () => {
    const { validarFechaVigencia } = await cargar();
    for (const fecha of [HOY, "2026-12-20", "2025-01-01"]) {
      const r = validarFechaVigencia(fecha, HOY);
      expect(r.ok, fecha).toBe(false);
      if (!r.ok) expect(r.mensaje).toMatch(/fecha.*(futura|posterior)/i);
    }
  });

  it("una fecha inexistente o en otro formato se rechaza", async () => {
    const { validarFechaVigencia } = await cargar();
    for (const fecha of ["2027-02-30", "21/12/2027", "mañana", 20271221]) {
      expect(validarFechaVigencia(fecha, HOY).ok, String(fecha)).toBe(false);
    }
  });
});
