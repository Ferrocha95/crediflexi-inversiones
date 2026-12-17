import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { TEXTOS_CLIENTES } from "../../../src/aplicacion/carteraPropia/textos";
import { DESTINOS, destinosVisibles, EN_BARRA, esDestinoActual } from "../../../src/componentes/estructura/navegacion";

/*
 * Rebanada 7, tramo 5 (C:\dev\informes\cartera_propia_tramo5_plan.md, M-1 a
 * M-9): enlace «Clientes» en el menú. Decisiones de Fernando (16/12/2026):
 * - lo ven los cuatro roles: EJECUTIVO, EXTERNO, GERENTE y DIRECTOR_REGIONAL,
 *   igual que la ruta /clientes; ningún otro, aunque tenga la bandera Sistemas;
 * - va entre «Proyección» y «Metas»: no cambian los cuatro destinos de la barra
 *   del ejecutivo ni el orden Metas, Cartera, Biblioteca;
 * - el menú y las páginas /clientes y /clientes/[id] usan la misma función,
 *   puedeVerClientes (src/aplicacion/carteraPropia/acceso.ts).
 * La función se carga de forma dinámica: mientras no exista, las pruebas
 * fallan por aserción, no por un import roto.
 */

const RAIZ = process.cwd();
const leer = (f: string) => readFileSync(path.join(RAIZ, f), "utf8");
const ROLES_CLIENTES = ["EJECUTIVO", "EXTERNO", "GERENTE", "DIRECTOR_REGIONAL"];
const rutas = (rol: string, sistemas = false) => destinosVisibles({ rol, sistemas }).map((d) => d.ruta);

let puedeVerClientes: ((usuario: { readonly rol: string; readonly sistemas?: boolean }) => boolean) | undefined;

beforeAll(async () => {
  const ruta = pathToFileURL(path.join(RAIZ, "src/aplicacion/carteraPropia/acceso.ts")).href;
  ({ puedeVerClientes } = (await import(/* @vite-ignore */ ruta)) as { puedeVerClientes?: typeof puedeVerClientes });
});

describe("puedeVerClientes: quién tiene Clientes (ruta y menú)", () => {
  it("M-1: el módulo exporta la función", () => {
    expect(typeof puedeVerClientes).toBe("function");
  });

  it.each(ROLES_CLIENTES)("M-2: %s sí", (rol) => {
    expect(puedeVerClientes?.({ rol })).toBe(true);
  });

  it.each(["", "SISTEMAS", "ADMIN", "ejecutivo"])("M-3: %j no, tampoco con la bandera Sistemas", (rol) => {
    expect(puedeVerClientes?.({ rol })).toBe(false);
    expect(puedeVerClientes?.({ rol, sistemas: true })).toBe(false);
  });
});

describe("el menú tiene «Clientes» para los cuatro roles", () => {
  it.each(ROLES_CLIENTES)("M-4: %s tiene /clientes, se llama «Clientes» y está disponible", (rol) => {
    const clientes = destinosVisibles({ rol, sistemas: false }).find((d) => d.ruta === "/clientes");
    expect(clientes?.etiqueta).toBe("Clientes");
    expect(clientes?.disponible).toBe(true);
  });

  it("M-5: un rol desconocido con la bandera Sistemas no tiene /clientes, aunque tenga /cuentas", () => {
    const r = rutas("SISTEMAS", true);
    expect(r).toContain("/cuentas");
    expect(r).not.toContain("/clientes");
  });

  it("M-6: va después de «Proyección» (ejecutivo) y, sin Plan, después de «Comisiones» (externo)", () => {
    const ejecutivo = rutas("EJECUTIVO");
    expect(ejecutivo.indexOf("/clientes")).toBeGreaterThan(-1);
    expect(ejecutivo.indexOf("/clientes")).toBe(ejecutivo.indexOf("/plan-semanal#proyeccion") + 1);
    expect(ejecutivo.indexOf("/metas")).toBe(ejecutivo.indexOf("/clientes") + 1);
    const externo = rutas("EXTERNO");
    expect(externo.indexOf("/clientes")).toBeGreaterThan(-1);
    expect(externo.indexOf("/clientes")).toBe(externo.indexOf("/comisiones") + 1);
  });

  it("M-7: la barra del celular del ejecutivo no cambia: cotizador, pipeline, comisiones y plan", () => {
    expect(rutas("EJECUTIVO").slice(0, EN_BARRA)).toEqual(["/cotizador", "/pipeline", "/comisiones", "/plan-semanal"]);
  });

  it("M-8a: una subruta de /clientes cuenta como /clientes", () => {
    expect(esDestinoActual("/clientes", "/clientes/c1/editar")).toBe(true);
  });

  it("M-8b: en /clientes solo se marca «Clientes» (no «Cartera»)", () => {
    const actuales = DESTINOS.filter((d) => d.disponible && esDestinoActual(d.ruta, "/clientes/c1")).map((d) => d.etiqueta);
    expect(actuales).toEqual(["Clientes"]);
  });
});

describe("la ruta y el menú usan la misma regla", () => {
  it.each(["src/app/(app)/clientes/page.tsx", "src/app/(app)/clientes/[id]/page.tsx"])("M-9: %s redirige con puedeVerClientes", (archivo) => {
    expect(leer(archivo)).toMatch(/if \(!puedeVerClientes\(usuario\)\) redirect\("\/"\);/);
  });
});

// Ajuste del tramo 5 (decisión de Fernando, 16/12/2026): «Cartera propia» es
// solo el título de la LISTA de /clientes; la ficha y el nombre de la tabla
// para lectores de pantalla siguen con «Clientes».
describe("título de la lista: «Cartera propia», solo en la lista", () => {
  const textos = TEXTOS_CLIENTES as Record<string, string>;

  it("M-10: el título compartido sigue siendo «Clientes»", () => {
    expect(textos.titulo).toBe("Clientes");
  });

  it("M-11: hay un texto aparte para la lista: «Cartera propia»", () => {
    expect(textos.tituloLista).toBe("Cartera propia");
  });

  it("M-12: el encabezado de la lista usa el texto nuevo", () => {
    expect(leer("src/app/(app)/clientes/page.tsx")).toMatch(/<h1[^>]*>\{T\.tituloLista\}<\/h1>/);
  });

  it("M-13: el encabezado de la ficha y la tabla siguen con el título compartido", () => {
    expect(leer("src/app/(app)/clientes/[id]/page.tsx")).toMatch(/<h1[^>]*>\{T\.titulo\}<\/h1>/);
    expect(leer("src/componentes/carteraPropia/ListaClientes.tsx")).toMatch(/aria-label=\{T\.titulo\}/);
    expect(leer("src/componentes/carteraPropia/ListaClientes.tsx")).not.toMatch(/tituloLista/);
  });
});
