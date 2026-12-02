import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { cargarParametrosCartera } from "../../../src/aplicacion/cartera/parametros";
import { agruparPorVencimiento, diasEntre, type InversionCartera } from "../../../src/aplicacion/cartera/vencimientos";
import { Decimal } from "../../../src/domain/comun/decimal";

// Cartera básica/visual (1/12/2026): pruebas mínimas, sin mutación.

vi.mock("server-only", () => ({}));
const { leerCartera, RUTA_CARTERA_EJEMPLO } = await import("../../../src/servidor/excel/cartera");

const semilla = JSON.parse(readFileSync(path.join(process.cwd(), "seed", "parametros_iniciales.json"), "utf8"));

const inv = (inversion: string, vencimiento: string, monto: string): InversionCartera => ({
  inversion,
  cliente: "Cliente Sintético",
  monto: new Decimal(monto),
  vencimiento,
  hoja: "Cartera_Vigente",
});

describe("agruparPorVencimiento", () => {
  it("reparte en Vencidas, 0 a 30, 31 a 60, 61 a 90 y Más de 90, con los bordes en su grupo y la suma exacta", () => {
    const hoy = "2026-12-01";
    const grupos = agruparPorVencimiento(
      [
        inv("A", "2026-11-30", "100000.10"), // -1
        inv("B", "2026-12-01", "50000"), // 0
        inv("C", "2026-12-31", "20000.20"), // 30
        inv("D", "2027-01-01", "30000"), // 31
        inv("E", "2027-03-01", "40000"), // 90
        inv("F", "2027-03-02", "60000"), // 91
      ],
      hoy,
      [30, 60, 90],
    );
    expect(grupos.map((g) => [g.titulo, g.inversiones.map((i) => i.inversion)])).toEqual([
      ["Vencidas", ["A"]],
      ["0 a 30 días", ["B", "C"]],
      ["31 a 60 días", ["D"]],
      ["61 a 90 días", ["E"]],
      ["Más de 90 días", ["F"]],
    ]);
    expect(grupos[1].total.toFixed(2)).toBe("70000.20");
  });

  it("diasEntre cuenta días naturales y rechaza fechas mal escritas", () => {
    expect(diasEntre("2026-12-01", "2027-01-01")).toBe(31);
    expect(() => diasEntre("1/12/2026", "2027-01-01")).toThrow(/AAAA-MM-DD/);
  });
});

describe("cargarParametrosCartera", () => {
  it("lee los cortes 30, 60 y 90 de la semilla", () => {
    const r = cargarParametrosCartera(semilla, "seed/parametros_iniciales.json");
    expect(r.ok && r.valor.cortesVencimientoDias).toEqual([30, 60, 90]);
  });

  it("rechaza cortes desordenados", () => {
    const r = cargarParametrosCartera({ cartera: { cortes_vencimiento_dias: [60, 30] } }, "x.json");
    expect(r.ok).toBe(false);
  });
});

describe("leerCartera", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cartera-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("lee el ejemplo sintético: 3 hojas, 40 inversiones y ninguna fila con problema", async () => {
    const r = await leerCartera(RUTA_CARTERA_EJEMPLO);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.hojas).toEqual(["Cartera_Vigente", "Cartera_Abiertos", "Cartera_Vencidos"]);
    expect(r.lectura.inversiones).toHaveLength(40);
    expect(r.lectura.avisos).toEqual([]);
  });

  it("el ejemplo NO trae datos bancarios ni de identidad (ni columnas ni números de 16 a 18 dígitos)", async () => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(RUTA_CARTERA_EJEMPLO);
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

  it("rechaza un archivo con columna CLABE, con un mensaje claro", async () => {
    const libro = new ExcelJS.Workbook();
    libro.addWorksheet("Cartera_Vigente").addRow(["INVERSION", "CLIENTE", "MONTO", "FECHA VENCIMIENTO", "CLABE"]);
    const ruta = path.join(dir, "con-clabe.xlsx");
    await libro.xlsx.writeFile(ruta);
    const r = await leerCartera(ruta);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/CLABE.*no guarda ni muestra datos bancarios/);
  });

  it("si falta el archivo, dice cómo generarlo", async () => {
    const r = await leerCartera(path.join(dir, "no-existe.xlsx"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/npm run cartera:ejemplo/);
  });
});
