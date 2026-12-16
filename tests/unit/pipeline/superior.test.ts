import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

/*
 * Decisión de Fernando del 15/12/2026, A3 (C:\dev\informes\login_google_plan.md §12):
 * en el pipeline, el EXTERNO no ve la opción de elegir ejecutivo.
 *
 * Hoy las dos páginas deciden `superior = usuario.rol !== "EJECUTIVO"`, así que
 * un EXTERNO (o cualquier rol desconocido) cae en la rama de superior: se le
 * leen los ejecutivos visibles y la pantalla le ofrece el filtro por ejecutivo.
 * La regla nueva es una LISTA PERMITIDA en una función pura,
 * esSuperiorEnPipeline (src/aplicacion/pipeline/superior.ts): solo GERENTE y
 * DIRECTOR_REGIONAL.
 *
 * El módulo se carga de forma dinámica: mientras no exista, las pruebas fallan
 * por aserción («el módulo existe»), no por un import roto.
 */

const RAIZ = process.cwd();
const leer = (f: string) => readFileSync(path.join(RAIZ, f), "utf8");
const PAGINAS = ["src/app/(app)/pipeline/page.tsx", "src/app/(app)/pipeline/envio/page.tsx"];

let esSuperiorEnPipeline: ((rol: string) => boolean) | undefined;

beforeAll(async () => {
  const ruta = pathToFileURL(path.join(RAIZ, "src/aplicacion/pipeline/superior.ts")).href;
  try {
    ({ esSuperiorEnPipeline } = await import(/* @vite-ignore */ ruta));
  } catch {
    esSuperiorEnPipeline = undefined;
  }
});

describe("esSuperiorEnPipeline: quién ve el filtro por ejecutivo (A3)", () => {
  it("el módulo existe y exporta la función", () => {
    expect(typeof esSuperiorEnPipeline).toBe("function");
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s sí es superior en el pipeline", (rol) => {
    expect(esSuperiorEnPipeline?.(rol)).toBe(true);
  });

  it.each(["EXTERNO", "EJECUTIVO", "", "SISTEMAS", "gerente"])("%j no es superior: no ve la opción de elegir ejecutivo", (rol) => {
    expect(esSuperiorEnPipeline?.(rol)).toBe(false);
  });
});

describe("las páginas del pipeline usan la lista permitida, no «todo lo que no sea EJECUTIVO» (A3)", () => {
  it.each(PAGINAS)("%s decide superior con esSuperiorEnPipeline(usuario.rol)", (archivo) => {
    const pagina = leer(archivo);
    expect(pagina).toMatch(/const superior = esSuperiorEnPipeline\(usuario\.rol\)/);
    expect(pagina).not.toMatch(/rol !== "EJECUTIVO"/);
  });
});
