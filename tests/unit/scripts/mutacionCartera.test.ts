import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * Rebanada 7, tramo 6 (C:\dev\informes\cartera_propia_tramo6_plan.md §2.3 y
 * «Verificación de revisión (17/12/2026)», MC-1 y MC-2): las mutaciones de las
 * políticas, permisos y reglas de la cartera propia en scripts/mutacion.mjs.
 * Una mutación solo cuenta como MATADA si falla una prueba que se le asigna
 * (`detectan`, decisión del 15/12/2026), así que cada una debe nombrar sus
 * pruebas RLS de tests/rls/cartera_propia.rls.test.ts.
 *
 * C-15 a C-17 (lectura de inversiones e historial) no están aquí: dependen de
 * R-25 y R-26, que esperan aprobación aparte.
 *
 * Como en mutacionVistaEquipo.test.ts, mutacion.mjs NO se importa (ejecuta todo
 * al cargarse): se copian sus declaraciones a un temporal. No se toca ninguna base.
 */

type Mutacion = { id: string; nombre: string; sql: string | string[]; comprobar: string; detectan?: readonly string[] };

const RAIZ = resolve(__dirname, "../../..");
const RLS = readFileSync(join(RAIZ, "tests", "rls", "cartera_propia.rls.test.ts"), "utf8");
let temporal: string;
let MUTACIONES: Mutacion[];

beforeAll(async () => {
  const texto = readFileSync(join(RAIZ, "scripts", "mutacion.mjs"), "utf8").replace(/\r\n/g, "\n");
  const fin = texto.indexOf("\nconst temporal = mkdtempSync");
  expect(fin, "mutacion.mjs tiene la línea `const temporal = mkdtempSync`").toBeGreaterThan(0);
  const barrera = pathToFileURL(join(RAIZ, "scripts", "barrera-base-separada.mjs")).href;
  const declaraciones =
    texto.slice(0, fin).replace('from "./barrera-base-separada.mjs"', `from ${JSON.stringify(barrera)}`) + "\nexport { MUTACIONES };\n";
  temporal = mkdtempSync(join(tmpdir(), "mutacion-cartera-"));
  const archivo = join(temporal, "declaraciones.mjs");
  writeFileSync(archivo, declaraciones, "utf8");
  ({ MUTACIONES } = await import(/* @vite-ignore */ pathToFileURL(archivo).href));
});

afterAll(() => {
  if (temporal) rmSync(temporal, { recursive: true, force: true });
});

/** Mutación del plan -> pruebas RLS que deben detectarla (§2.3 del plan). */
const ASIGNACION: Record<string, readonly string[]> = {
  C1: ["R-3:", "R-19:"],
  C2: ["R-20:"],
  C3: ["R-4:"],
  C4: ["R-6:"],
  C5: ["R-8:", "R-21:"],
  C6: ["R-22:"],
  C7: ["R-15:"],
  C8: ["R-13:"],
  C9: ["R-7:"],
  C10: ["R-14:"],
  C11: ["R-9:"],
  C12: ["R-10:"],
  C13: ["R-16:"],
  C14: ["R-17:"],
};

const deCartera = () => MUTACIONES.filter((m) => /^C\d+$/.test(m.id));

describe("MC-1: mutaciones C-1 a C-14 de la cartera propia", () => {
  it.each(Object.entries(ASIGNACION))("%s existe, con SQL, comprobación y sus pruebas asignadas", (id, pruebas) => {
    const m = MUTACIONES.find((x) => x.id === id);
    expect(m, `existe la mutación ${id}`).toBeDefined();
    expect([m!.sql].flat().join("").trim(), `${id} tiene SQL`).not.toBe("");
    expect(m!.comprobar.trim(), `${id} tiene comprobación`).not.toBe("");
    for (const p of pruebas) expect(m!.detectan ?? [], `${id} la detecta ${p}`).toEqual(expect.arrayContaining([expect.stringContaining(p)]));
  });
});

describe("MC-2: cada prueba asignada existe en las pruebas RLS de cartera", () => {
  // Una sola prueba: primero exige que haya mutaciones de cartera (con la lista
  // vacía falla aquí, no pasa en blanco) y después revisa cada una.
  it("hay mutaciones de cartera, y cada «detectan» de cada una nombra una prueba R-n que existe", () => {
    const mutaciones = deCartera();
    expect(mutaciones.length, "hay mutaciones de cartera que revisar").toBeGreaterThan(0);
    const revisadas: string[] = [];
    const faltan: string[] = [];
    for (const m of mutaciones) {
      expect(m.detectan?.length ?? 0, `${m.id} tiene pruebas asignadas`).toBeGreaterThan(0);
      for (const d of m.detectan ?? []) {
        const codigo = /R-\d+:/.exec(d)?.[0];
        if (codigo === undefined || !RLS.includes(`it("${codigo}`)) faltan.push(`${m.id}: ${d}`);
      }
      revisadas.push(m.id);
    }
    expect(revisadas, "se revisaron todas las mutaciones de cartera").toEqual(mutaciones.map((m) => m.id));
    expect(faltan).toEqual([]);
  });
});
