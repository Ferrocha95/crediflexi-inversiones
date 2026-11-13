import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cargarParametrosPipeline } from "../../../src/aplicacion/pipeline/parametros";

const semillaJson = JSON.parse(readFileSync(path.join(process.cwd(), "seed", "parametros_iniciales.json"), "utf8")) as Record<string, unknown>;

const conDias = (valor: unknown) => ({ ...semillaJson, pipeline: { dias_aviso_seguimiento: valor } });

describe("cargarParametrosPipeline (semilla 0.9.3, Sprint 2b etapa E)", () => {
  it("la semilla real trae 60 días, el valor que estaba en código", () => {
    expect(semillaJson.version).toBe("0.9.3");
    const r = cargarParametrosPipeline(semillaJson, "seed/parametros_iniciales.json");
    expect(r).toEqual({ ok: true, valor: { diasAvisoSeguimiento: 60 } });
  });

  it("acepta 0 y 3660", () => {
    expect(cargarParametrosPipeline(conDias(0), "seed/x.json")).toEqual({ ok: true, valor: { diasAvisoSeguimiento: 0 } });
    expect(cargarParametrosPipeline(conDias(3660), "seed/x.json")).toEqual({ ok: true, valor: { diasAvisoSeguimiento: 3660 } });
  });

  it.each([
    ["negativo", -1, "no puede ser negativo"],
    ["con decimales", 60.5, "debe ser un número entero de días"],
    ["como texto", "60", "debe ser un número entero de días"],
    ["demasiado grande", 3661, "no puede pasar de 3660 días"],
  ])("rechaza un valor %s con un mensaje que dice qué corregir", (_caso, valor, mensaje) => {
    const r = cargarParametrosPipeline(conDias(valor), "seed/x.json");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.mensaje).toContain("seed/x.json");
      expect(r.error.detalles?.join(" ")).toContain(`pipeline.dias_aviso_seguimiento: Los días del aviso de seguimiento: ${mensaje}`);
    }
  });

  it("rechaza la semilla sin el bloque pipeline", () => {
    const sinBloque: Record<string, unknown> = { ...semillaJson };
    delete sinBloque.pipeline;
    expect(cargarParametrosPipeline(sinBloque, "seed/x.json").ok).toBe(false);
  });
});
