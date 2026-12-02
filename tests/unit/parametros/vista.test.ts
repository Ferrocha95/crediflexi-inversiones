import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { armarVistaParametros } from "../../../src/aplicacion/parametros/vista";

// Parámetros, vista preliminar de solo lectura (1/12/2026): pruebas mínimas.

const semilla = JSON.parse(readFileSync(path.join(process.cwd(), "seed", "parametros_iniciales.json"), "utf8"));

describe("armarVistaParametros", () => {
  it("con la semilla vigente arma las 4 secciones, sin errores, con los valores que usa la app", () => {
    const v = armarVistaParametros(semilla);
    expect(v.version).toBe(semilla.version);
    expect(v.secciones.map((s) => [s.titulo, s.error])).toEqual([
      ["Tasas de interés", undefined],
      ["Plazos y montos", undefined],
      ["Metas y comisiones", undefined],
      ["Pipeline y cartera", undefined],
    ]);
    const tasas = v.secciones[0].tablas;
    expect(tasas.map((t) => t.titulo)).toEqual(["En pesos (MXN)", "En dólares (USD)"]);
    expect(tasas[0].plazos).toEqual([6, 12, 18, 24]);
    expect(tasas[0].filas[0]).toEqual({ tramo: "$30,000 a $200,000", tasas: ["16.00% / 18.00%", "16.50% / 18.50%", "17.00% / 19.00%", "17.50% / 19.50%"] });
    const valor = (nombre: string) => v.secciones.flatMap((s) => s.filas).find((f) => f.nombre === nombre)?.valor;
    expect(valor("Plazos disponibles")).toBe("6 meses, 12 meses, 18 meses, 24 meses");
    expect(valor("Monto mínimo en pesos")).toBe("$30,000.00");
    expect(valor("Meta mensual de Ejecutivo")).toBe("$1,000,000.00");
    expect(valor("Umbral de desbloqueo")).toBe("80.00%");
    expect(valor("Metas por sucursal o por ejecutivo")).toBe("Pendiente");
  });

  it("si una parte de la semilla no tiene la forma esperada, esa sección lo dice y no inventa valores", () => {
    const v = armarVistaParametros({ ...semilla, tasas_mxn: null });
    expect(v.secciones[0].error).toMatch(/no tiene la forma esperada/);
    expect(v.secciones[0].tablas).toEqual([]);
    expect(v.secciones[2].error).toBeUndefined();
  });
});
