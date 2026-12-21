import { describe, expect, it } from "vitest";

/*
 * Biblioteca, versiones y vigencias (C:\dev\informes\biblioteca_versiones_plan.md
 * §3.1, BV-1). Funciones puras de src/aplicacion/biblioteca/versiones.ts:
 * la versión mayor es la vigente; las anteriores quedan en el historial, en
 * orden descendente, y no se pierden (decisión 1 del 21/12/2026). Sin límite
 * de versiones (decisión 11). Datos sintéticos.
 */

const cargar = () => import("../../../src/aplicacion/biblioteca/versiones");

const version = (numero: number) => ({ numero, ruta: `org/v${numero}.pdf`, nombreArchivo: `manual-v${numero}.pdf`, subidoPor: "Gerente Sintético", creadoEn: `2026-12-${String(numero).padStart(2, "0")}T12:00:00Z` });

describe("BV-1: versiones de un documento", () => {
  it("la mayor es la vigente; las anteriores quedan en el historial en orden descendente, sin perder ninguna", async () => {
    const { ordenarVersiones, versionActual } = await cargar();
    const desordenadas = [version(2), version(3), version(1)];
    expect(ordenarVersiones(desordenadas).map((v) => v.numero)).toEqual([3, 2, 1]);
    expect(versionActual(desordenadas)?.numero).toBe(3);
    expect(desordenadas.map((v) => v.numero)).toEqual([2, 3, 1]); // no muta la entrada
  });

  it("sin versiones no hay vigente", async () => {
    const { versionActual } = await cargar();
    expect(versionActual([])).toBeNull();
  });

  it("sin límite: un documento con 50 versiones se ordena igual y conserva las 50", async () => {
    const { ordenarVersiones, versionActual } = await cargar();
    const muchas = Array.from({ length: 50 }, (_, i) => version(50 - ((i * 7) % 50)));
    const ordenadas = ordenarVersiones(muchas);
    expect(ordenadas).toHaveLength(50);
    expect(ordenadas[0].numero).toBe(50);
    expect(ordenadas.at(-1)?.numero).toBe(1);
    expect(versionActual(muchas)?.numero).toBe(50);
  });
});
