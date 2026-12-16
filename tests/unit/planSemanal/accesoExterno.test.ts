import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { destinosVisibles } from "../../../src/componentes/estructura/navegacion";

/*
 * Decisión 1 de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md §15):
 * el EXTERNO deja de ver Plan semanal y Proyección en el menú y en las páginas.
 * Su acceso a lo demás no cambia.
 *
 * La regla es una LISTA PERMITIDA en una función pura, puedeVerPlanSemanal
 * (src/aplicacion/planSemanal/acceso.ts): EJECUTIVO, GERENTE y DIRECTOR_REGIONAL.
 * La usan el menú, la página /plan-semanal (que redirige a quien no puede), la
 * descarga /plan-semanal/excel y la sección de plan y proyección del Envío del
 * viernes. El módulo se carga de forma dinámica: mientras no exista, las
 * pruebas fallan por aserción, no por un import roto.
 */

const RAIZ = process.cwd();
const leer = (f: string) => readFileSync(path.join(RAIZ, f), "utf8");
const RUTAS_PLAN = ["/plan-semanal", "/plan-semanal#proyeccion"];

let puedeVerPlanSemanal: ((usuario: { readonly rol: string }) => boolean) | undefined;

beforeAll(async () => {
  const ruta = pathToFileURL(path.join(RAIZ, "src/aplicacion/planSemanal/acceso.ts")).href;
  try {
    ({ puedeVerPlanSemanal } = await import(/* @vite-ignore */ ruta));
  } catch {
    puedeVerPlanSemanal = undefined;
  }
});

describe("puedeVerPlanSemanal: quién tiene Plan semanal y Proyección (decisión 1)", () => {
  it("el módulo existe y exporta la función", () => {
    expect(typeof puedeVerPlanSemanal).toBe("function");
  });

  it.each(["EJECUTIVO", "GERENTE", "DIRECTOR_REGIONAL"])("%s sí", (rol) => {
    expect(puedeVerPlanSemanal?.({ rol })).toBe(true);
  });

  it.each(["EXTERNO", "", "SISTEMAS", "ejecutivo"])("%j no", (rol) => {
    expect(puedeVerPlanSemanal?.({ rol })).toBe(false);
  });
});

describe("el menú no le muestra Plan semanal ni Proyección al externo (decisión 1)", () => {
  it("un EXTERNO no tiene /plan-semanal ni /plan-semanal#proyeccion en su menú", () => {
    const rutas = destinosVisibles({ rol: "EXTERNO", sistemas: false }).map((d) => d.ruta);
    for (const r of RUTAS_PLAN) expect(rutas).not.toContain(r);
  });

  it("un EXTERNO conserva lo demás: cotizador, pipeline, comisiones y Biblioteca", () => {
    const rutas = destinosVisibles({ rol: "EXTERNO", sistemas: false }).map((d) => d.ruta);
    for (const r of ["/cotizador", "/pipeline", "/comisiones", "/biblioteca"]) expect(rutas).toContain(r);
  });

  it.each(["EJECUTIVO", "GERENTE", "DIRECTOR_REGIONAL"])("(no regresión) %s sigue viendo Plan semanal y Proyección", (rol) => {
    const rutas = destinosVisibles({ rol, sistemas: false }).map((d) => d.ruta);
    for (const r of RUTAS_PLAN) expect(rutas).toContain(r);
  });
});

describe("las rutas de Plan semanal y Proyección no son accesibles para el externo (decisión 1)", () => {
  it("/plan-semanal redirige, en el servidor, a quien no puede verla", () => {
    expect(leer("src/app/(app)/plan-semanal/page.tsx")).toMatch(/if \(!puedeVerPlanSemanal\(usuario\)\) redirect\(/);
  });

  it("/plan-semanal/excel responde 403 a quien no puede verla", () => {
    expect(leer("src/app/(app)/plan-semanal/excel/route.ts")).toMatch(/if \(!puedeVerPlanSemanal\(usuario\)\) return json\(403,/);
  });

  it("el Envío del viernes solo lee y muestra el plan y la proyección a quien puede verlos", () => {
    expect(leer("src/app/(app)/pipeline/envio/page.tsx")).toMatch(/const conPlan = eleccion\.ok && puedeVerPlanSemanal\(usuario\);/);
  });
});
