import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { calcularAvance, totalesProyeccion } from "../../../src/aplicacion/planSemanal/avance";
import { Decimal } from "../../../src/domain/comun/decimal";

// Plan semanal y proyección, básico/visual (1/12/2026): pruebas mínimas, sin mutación.

vi.mock("server-only", () => ({}));
const { leerPlanSemanal, RUTA_PLAN_EJEMPLO } = await import("../../../src/servidor/excel/planSemanal");

describe("calcularAvance y totalesProyeccion", () => {
  it("avance = captado ÷ meta × 100 a 2 decimales; falta no baja de 0; meta 0 da null", () => {
    const a = calcularAvance(new Decimal(1500000), [
      { fecha: "2026-11-30", monto: new Decimal(180000) },
      { fecha: "2026-12-02", monto: new Decimal(470000) },
    ]);
    expect(a.captado.toFixed(2)).toBe("650000.00");
    expect(a.porcentaje?.toFixed(2)).toBe("43.33");
    expect(a.falta.toFixed(2)).toBe("850000.00");
    expect(calcularAvance(new Decimal(0), []).porcentaje).toBeNull();
    expect(calcularAvance(new Decimal(100), [{ fecha: "2026-11-30", monto: new Decimal(150) }]).falta.toFixed(2)).toBe("0.00");
  });

  it("total simple y ponderado (cantidad × % cierre)", () => {
    const t = totalesProyeccion([
      { fecha: "2026-11-30", ejecutivo: "X", cantidad: new Decimal(250000), cierre: new Decimal("0.8"), inversionista: "A" },
      { fecha: "2026-12-01", ejecutivo: "X", cantidad: new Decimal(500000), cierre: new Decimal("0.5"), inversionista: "B" },
    ]);
    expect(t.simple.toFixed(2)).toBe("750000.00");
    expect(t.ponderado.toFixed(2)).toBe("450000.00");
  });
});

describe("leerPlanSemanal", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "plan-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("lee el ejemplo sintético: meta, captado por día, proyección y plan de lunes a viernes, sin avisos", async () => {
    const r = await leerPlanSemanal(RUTA_PLAN_EJEMPLO);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.avisos).toEqual([]);
    expect(r.plan.meta?.toFixed(2)).toBe("1500000.00");
    expect(r.plan.captadoPorDia).toHaveLength(5);
    expect(r.plan.proyeccion).toHaveLength(6);
    expect(r.plan.dias.map((d) => d.etiqueta)).toEqual(["LUN", "MAR", "MIÉ", "JUE", "VIE"]);
    expect(r.plan.horas.map((h) => h.hora)).toEqual(["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"]);
    expect(r.plan.ejecutivo).toBe("EJECUTIVA SINTÉTICA DEMO");
  });

  async function libroCon(hoja: string, encabezados: string[]): Promise<string> {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet(hoja).getRow(4).values = encabezados;
    const ruta = path.join(dir, `${hoja.replace(/\W/g, "")}-${encabezados.length}.xlsx`);
    await libro.xlsx.writeFile(ruta);
    return ruta;
  }

  it.each(["CLABE", "No. de cuenta", "Tarjeta", "RFC", "CURP"])("rechaza el archivo si la proyección trae la columna «%s»", async (prohibida) => {
    const ruta = await libroCon("PROYECCIÓN SEMANAL", ["FECHA", "EJECUTIVO", "CANTIDAD", "% CIERRE", "INVERSIONISTA", prohibida]);
    const r = await leerPlanSemanal(ruta);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/no guarda ni muestra datos bancarios ni de identidad/);
  });

  it("rechaza también una columna prohibida en una hoja que la app no lee", async () => {
    const ruta = await libroCon("OTRA HOJA", ["INVERSIONISTA", "CLABE"]);
    const r = await leerPlanSemanal(ruta);
    expect(r.ok).toBe(false);
  });

  it("el ejemplo NO trae datos bancarios ni de identidad (ni encabezados ni números de 16 a 18 dígitos)", async () => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(RUTA_PLAN_EJEMPLO);
    for (const hoja of libro.worksheets) {
      hoja.eachRow((fila) =>
        fila.eachCell((celda) => {
          const t = String(celda.value instanceof Date ? "" : (celda.value ?? ""));
          expect(t, `${hoja.name}!${celda.address}`).not.toMatch(/CLABE|CUENTA|TARJETA|RFC|CURP/i);
          expect(t, `${hoja.name}!${celda.address}`).not.toMatch(/\d{16,18}/);
        }),
      );
    }
  });
});
