import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerParametrosBiblioteca } from "../../../src/servidor/parametros";

/*
 * Biblioteca, vigencias (C:\dev\informes\biblioteca_versiones_plan.md §3.1,
 * BV-4). Decisión 5 del 21/12/2026: los cortes de las alertas son un parámetro
 * PROPIO de Biblioteca, separado del de cartera, con 30, 60 y 90 días en la
 * semilla. Ningún número vive en el código. Semillas sintéticas en una carpeta
 * temporal.
 */

let carpeta: string;
beforeAll(async () => {
  carpeta = await mkdtemp(path.join(tmpdir(), "biblioteca-parametros-"));
});
afterAll(async () => {
  await rm(carpeta, { recursive: true, force: true });
});

async function semilla(nombre: string, contenido: unknown): Promise<string> {
  const ruta = path.join(carpeta, nombre);
  await writeFile(ruta, JSON.stringify(contenido), "utf8");
  return ruta;
}

describe("BV-4: leerParametrosBiblioteca", () => {
  it("la semilla del repositorio trae los cortes propios de Biblioteca: [30, 60, 90]", async () => {
    const r = await leerParametrosBiblioteca();
    expect(r).toEqual({ ok: true, valor: { cortesVigenciaDias: [30, 60, 90] } });
  });

  it("son del bloque de Biblioteca, no del de cartera: cambiar el de cartera no los altera", async () => {
    const ruta = await semilla("separados.json", {
      cartera: { cortes_vencimiento_dias: [5, 10] },
      biblioteca: { cortes_vigencia_dias: [15, 45] },
    });
    const r = await leerParametrosBiblioteca(ruta);
    expect(r).toEqual({ ok: true, valor: { cortesVigenciaDias: [15, 45] } });
  });

  it("cortes desordenados, repetidos o no enteros positivos: error claro, no un valor inventado", async () => {
    for (const [nombre, cortes] of [["desordenados", [60, 30]], ["repetidos", [30, 30]], ["cero", [0, 30]], ["texto", ["30"]], ["vacio", []]] as const) {
      const r = await leerParametrosBiblioteca(await semilla(`${nombre}.json`, { biblioteca: { cortes_vigencia_dias: cortes } }));
      expect(r.ok, nombre).toBe(false);
    }
  });

  it("sin el bloque de Biblioteca, error claro: no se toma el de cartera", async () => {
    const r = await leerParametrosBiblioteca(await semilla("sin-bloque.json", { cartera: { cortes_vencimiento_dias: [30, 60, 90] } }));
    expect(r.ok).toBe(false);
  });
});
