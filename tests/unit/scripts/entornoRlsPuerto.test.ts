import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exigirPuertoDeCorrida } from "../../rls/entorno";

/*
 * Rebanada 6, T4-0 (C:\dev\informes\vista_equipo_plan.md §13), barrera 3: si la
 * corrida define el puerto esperado (E2E_PUERTO_API), las pruebas de RLS solo
 * corren contra la API en ese puerto; sin la variable no cambia nada, igual que
 * la barrera de la e2e (tests/e2e/usuarios.ts). URLs sintéticas.
 */

describe("exigirPuertoDeCorrida (barrera 3)", () => {
  it("B1: con 55421 esperado, rechaza la API en 54321 y el mensaje nombra el puerto esperado", () => {
    expect(() => exigirPuertoDeCorrida("http://127.0.0.1:54321", "55421")).toThrow(/55421/);
  });

  it("B2: con 55421 esperado, rechaza una URL sin puerto", () => {
    expect(() => exigirPuertoDeCorrida("http://localhost", "55421")).toThrow();
  });

  it("B3 (resguardo): con 55421 esperado, acepta la API en 55421", () => {
    expect(() => exigirPuertoDeCorrida("http://127.0.0.1:55421", "55421")).not.toThrow();
  });

  it("B4 (resguardo): sin puerto esperado no hace nada, con ningún puerto", () => {
    for (const esperado of [undefined, ""]) {
      expect(() => exigirPuertoDeCorrida("http://127.0.0.1:54321", esperado)).not.toThrow();
      expect(() => exigirPuertoDeCorrida("http://127.0.0.1:55421", esperado)).not.toThrow();
    }
  });

  it("B5: leerEntornoLocal aplica la barrera con E2E_PUERTO_API justo después de exigirUrlLocal", () => {
    const texto = readFileSync("tests/rls/entorno.ts", "utf8").replace(/\r\n/g, "\n");
    expect(texto).toMatch(/exigirUrlLocal\(url\);\s*exigirPuertoDeCorrida\(url, process\.env\.E2E_PUERTO_API\);/);
  });
});
