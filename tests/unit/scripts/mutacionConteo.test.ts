import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * Rebanada 6, T4 (C:\dev\informes\vista_equipo_plan.md §14), decisión de
 * Fernando del 15/12/2026: una mutación solo cuenta como MATADA si falla la
 * prueba que el plan le asigna. Si falla otra, se reporta aparte como fallo
 * ajeno y no cuenta como detección. (Motivo: la prueba del pipeline que
 * dependía de la fecha hizo «matar» a M-1 sin tener que ver con ella.)
 *
 * mutacion.mjs ejecuta todo al cargarse; aquí se copia solo su parte de
 * declaraciones (antes de `const temporal = mkdtempSync`) a un temporal que
 * exporta lo que se prueba. No se toca ninguna base.
 */

type Corrida = { conNombre: string[]; otras: string[]; codigo: number | null };
type Clasificacion = { estado: string; detectoras: string[]; ajenas: string[]; faltantes: string[] };
type Mutacion = { id: string; detectan?: readonly string[] };

const RAIZ = resolve(__dirname, "../../..");
const TEXTO = readFileSync(join(RAIZ, "scripts", "mutacion.mjs"), "utf8").replace(/\r\n/g, "\n");
let temporal: string;
let clasificarCorrida: (corrida: Corrida, detectan: readonly string[] | undefined) => Clasificacion;
let MUTACIONES: Mutacion[];

beforeAll(async () => {
  const fin = TEXTO.indexOf("\nconst temporal = mkdtempSync");
  expect(fin, "mutacion.mjs tiene la línea `const temporal = mkdtempSync`").toBeGreaterThan(0);
  const barrera = pathToFileURL(join(RAIZ, "scripts", "barrera-base-separada.mjs")).href;
  const declaraciones =
    TEXTO.slice(0, fin).replace('from "./barrera-base-separada.mjs"', `from ${JSON.stringify(barrera)}`) +
    "\nexport { MUTACIONES, clasificarCorrida };\n";
  temporal = mkdtempSync(join(tmpdir(), "mutacion-conteo-"));
  const archivo = join(temporal, "declaraciones.mjs");
  writeFileSync(archivo, declaraciones, "utf8");
  ({ MUTACIONES, clasificarCorrida } = await import(/* @vite-ignore */ pathToFileURL(archivo).href));
});

afterAll(() => {
  if (temporal) rmSync(temporal, { recursive: true, force: true });
});

const S1_PLAN = "vista de equipo: quién más ve el plan (rebanada 6) S1: un EXTERNO patrocinado por el ejecutivo no ve su plan";
const S2_PLAN = "vista de equipo: quién más ve el plan (rebanada 6) S2: un EXTERNO bajo el gerente no ve el plan de los ejecutivos de ese gerente";
const PIPELINE = "pipeline: acciones contra Supabase local crear avisa (sin bloquear) si el teléfono ya está en otro prospecto activo visible";
const ASIGNADAS_M1 = ["vista de equipo: quién más ve el plan (rebanada 6) S1:", "vista de equipo: quién más ve el plan (rebanada 6) S2:"];

describe("clasificarCorrida: solo la prueba asignada cuenta como detección", () => {
  it("falla la asignada y otra: MATADA; la otra va aparte como ajena", () => {
    const r = clasificarCorrida({ conNombre: [S1_PLAN, S2_PLAN, PIPELINE], otras: [], codigo: 1 }, ASIGNADAS_M1);
    expect(r.estado).toBe("MATADA");
    expect(r.detectoras).toEqual([S1_PLAN, S2_PLAN]);
    expect(r.ajenas).toEqual([PIPELINE]);
    expect(r.faltantes).toEqual([]);
  });

  it("solo falla una ajena: no cuenta como detección, SOBREVIVIÓ, con la ajena reportada", () => {
    const r = clasificarCorrida({ conNombre: [PIPELINE], otras: [], codigo: 1 }, ASIGNADAS_M1);
    expect(r.estado).toBe("SOBREVIVIÓ");
    expect(r.detectoras).toEqual([]);
    expect(r.ajenas).toEqual([PIPELINE]);
  });

  it("falla solo una de las asignadas: MATADA, y la otra asignada queda como faltante", () => {
    const r = clasificarCorrida({ conNombre: [S1_PLAN], otras: [], codigo: 1 }, ASIGNADAS_M1);
    expect(r.estado).toBe("MATADA");
    expect(r.detectoras).toEqual([S1_PLAN]);
    expect(r.faltantes).toEqual([ASIGNADAS_M1[1]]);
  });

  it("(resguardo) no falla nada y la corrida sale con 0: SOBREVIVIÓ", () => {
    const r = clasificarCorrida({ conNombre: [], otras: [], codigo: 0 }, ASIGNADAS_M1);
    expect(r.estado).toBe("SOBREVIVIÓ");
    expect(r.detectoras).toEqual([]);
    expect(r.ajenas).toEqual([]);
  });

  it("(resguardo) sale con error sin pruebas con nombre (caída de un worker): REPETIR", () => {
    expect(clasificarCorrida({ conNombre: [], otras: ["(se cayó un worker de Vitest)"], codigo: 3221226505 }, ASIGNADAS_M1).estado).toBe("REPETIR");
  });
});

describe("cada mutación de la vista de equipo declara la prueba que el plan le asigna (§4.3)", () => {
  it.each([
    ["M1", ["vista de equipo: quién más ve el plan (rebanada 6) S1:", "vista de equipo: quién más ve el plan (rebanada 6) S2:"]],
    ["M2", ["vista de equipo: quién más ve la proyección (rebanada 6) S1:", "vista de equipo: quién más ve la proyección (rebanada 6) S2:"]],
    ["M3", ["vista de equipo: quién más ve el plan (rebanada 6) S4:"]],
    ["M4", ["vista de equipo: quién más ve el plan (rebanada 6) S5:"]],
    // Decisión 4 de Fernando del 15/12/2026: M-5 quita la revisión de rol de enviar_plan.
    ["M5", ["solo el ejecutivo envía su plan; el externo no tiene plan (A1, A2) A1: un gerente no envía su propio plan"]],
  ])("%s → %j", (id, esperadas) => {
    expect(MUTACIONES.find((m) => m.id === id)?.detectan).toEqual(esperadas);
  });
});

describe("el script usa la regla al contar y reporta las ajenas", () => {
  it("correrPruebas clasifica con clasificarCorrida y la mutación de la tabla y el log incluyen las ajenas", () => {
    const i = TEXTO.indexOf("async function correrPruebas(");
    expect(i).toBeGreaterThanOrEqual(0);
    const cuerpo = TEXTO.slice(i, TEXTO.indexOf("\n}\n", i));
    expect(cuerpo).toContain("clasificarCorrida(");
    expect(cuerpo).toContain("m.detectan");
    expect(TEXTO).toMatch(/fallos ajenos/);
  });
});
