import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cargarParametrosProyeccion } from "../../../src/aplicacion/planSemanal/parametros";

// Rebanada 1: las opciones del % de cierre (0 a 100 de 10 en 10, el 0 válido) viven
// en la semilla versionada (regla 4), bloque plan_semanal. Versión nueva: 0.9.5.

vi.mock("server-only", () => ({}));
const { leerParametrosProyeccion } = await import("../../../src/servidor/parametros");

const RUTA = path.join(process.cwd(), "seed", "parametros_iniciales.json");
const semilla = JSON.parse(readFileSync(RUTA, "utf8"));
const OPCIONES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

describe("semilla: bloque plan_semanal", () => {
  it("la semilla sube de versión (0.9.4 → 0.9.5)", () => {
    expect(semilla.version).toBe("0.9.5");
  });

  it("trae las opciones del % de cierre y una nota de dónde salen", () => {
    expect(semilla.plan_semanal.opciones_cierre_porcentaje).toEqual(OPCIONES);
    expect(typeof semilla.plan_semanal._nota).toBe("string");
  });
});

describe("cargarParametrosProyeccion", () => {
  it("lee las opciones de la semilla real", () => {
    const r = cargarParametrosProyeccion(semilla, "seed/parametros_iniciales.json");
    expect(r.ok && r.valor.opcionesCierre).toEqual(OPCIONES);
  });

  it.each([
    ["desordenadas", [10, 0, 20]],
    ["repetidas", [0, 10, 10]],
    ["mayores que 100", [0, 50, 110]],
    ["negativas", [-10, 0, 10]],
    ["con decimales", [0, 12.5, 25]],
    ["una sola opción", [50]],
    ["vacías", []],
  ])("rechaza opciones %s", (_caso, opciones) => {
    expect(cargarParametrosProyeccion({ plan_semanal: { opciones_cierre_porcentaje: opciones } }, "x.json").ok).toBe(false);
  });

  it("rechaza la semilla sin el bloque", () => {
    expect(cargarParametrosProyeccion({}, "x.json").ok).toBe(false);
  });
});

describe("leerParametrosProyeccion (servidor)", () => {
  it("lee la semilla del proyecto en cada llamada", async () => {
    const r = await leerParametrosProyeccion();
    expect(r.ok && r.valor.opcionesCierre).toEqual(OPCIONES);
  });
});
