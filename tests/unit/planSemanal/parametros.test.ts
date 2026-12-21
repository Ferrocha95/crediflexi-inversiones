import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cargarParametrosPlan, cargarParametrosProyeccion } from "../../../src/aplicacion/planSemanal/parametros";

// Rebanada 1: las opciones del % de cierre (0 a 100 de 10 en 10, el 0 válido) viven
// en la semilla versionada (regla 4), bloque plan_semanal. Versión nueva: 0.9.5.
// Rebanada 2 (decisiones de Fernando, 10/12/2026): las listas de ¿DÓNDE? y QUÉ y las
// horas del plan (9:00 a 18:00, sin medias horas) también viven ahí. Versión 0.9.7.

vi.mock("server-only", () => ({}));
const { leerParametrosPlan, leerParametrosProyeccion } = await import("../../../src/servidor/parametros");

const RUTA = path.join(process.cwd(), "seed", "parametros_iniciales.json");
const semilla = JSON.parse(readFileSync(RUTA, "utf8"));
const OPCIONES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const LUGARES = ["SUCURSAL", "CAMPO", "COMIDA"];
const TAREAS = ["GESTION CARTERA", "CARTA INVITACION", "COMIDA", "LLAMADAS"];
const HORAS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];

describe("semilla: bloque plan_semanal", () => {
  it("la semilla sube de versión (0.9.6 → 0.9.7, Biblioteca, versiones y vigencias)", () => {
    expect(semilla.version).toBe("0.9.7");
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

describe("semilla: listas y horas del plan (rebanada 2)", () => {
  it("¿DÓNDE? es SUCURSAL, CAMPO y COMIDA; QUÉ son las 4 tareas decididas; horas de 9:00 a 18:00", () => {
    expect(semilla.plan_semanal.lugares).toEqual(LUGARES);
    expect(semilla.plan_semanal.tareas).toEqual(TAREAS);
    expect(semilla.plan_semanal.horas).toEqual(HORAS);
  });
});

describe("cargarParametrosPlan", () => {
  const bloque = (cambios: Record<string, unknown>) => ({ plan_semanal: { lugares: LUGARES, tareas: TAREAS, horas: HORAS, ...cambios } });

  it("lee lugares, tareas y horas de la semilla real", () => {
    const r = cargarParametrosPlan(semilla, "seed/parametros_iniciales.json");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor).toEqual({ lugares: LUGARES, tareas: TAREAS, horas: HORAS });
  });

  it.each([
    ["lugares vacíos", { lugares: [] }],
    ["lugares repetidos", { lugares: ["SUCURSAL", "SUCURSAL"] }],
    ["un lugar en blanco", { lugares: ["SUCURSAL", "  "] }],
    ["tareas vacías", { tareas: [] }],
    ["tareas repetidas", { tareas: ["LLAMADAS", "LLAMADAS"] }],
    ["horas vacías", { horas: [] }],
    ["una media hora", { horas: ["09:00", "09:30"] }],
    ["una hora sin formato HH:MM", { horas: ["9:00", "10:00"] }],
    ["horas desordenadas", { horas: ["10:00", "09:00"] }],
    ["horas repetidas", { horas: ["09:00", "09:00"] }],
    ["una hora imposible", { horas: ["09:00", "25:00"] }],
  ])("rechaza %s", (_caso, cambios) => {
    expect(cargarParametrosPlan(bloque(cambios), "x.json").ok).toBe(false);
  });

  it("rechaza la semilla sin las listas del plan", () => {
    expect(cargarParametrosPlan({ plan_semanal: { opciones_cierre_porcentaje: OPCIONES } }, "x.json").ok).toBe(false);
  });
});

describe("leerParametrosPlan (servidor)", () => {
  it("lee la semilla del proyecto en cada llamada", async () => {
    const r = await leerParametrosPlan();
    expect(r.ok && r.valor.horas).toEqual(HORAS);
  });
});
