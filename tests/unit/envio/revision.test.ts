import { describe, expect, it } from "vitest";
import { revisarEnvio } from "../../../src/aplicacion/envio/revision";

/*
 * Hoy: viernes 13 de noviembre de 2026. 60 días antes: 14 de septiembre de
 * 2026 (contado a mano: 16 días de noviembre, 31 de octubre y 13 de septiembre).
 */
const CTX = { hoy: "2026-11-13", diasAvisoSeguimiento: 60 };

const p = (id: string, seguimiento: string | null, contacto: string) => ({ id, nombre: `Prospecto Sintético ${id}`, contacto, seguimiento });

describe("revisarEnvio: Listo = sin avisos", () => {
  it("sin avisos está listo", () => {
    const r = revisarEnvio([p("01", "2026-11-20", "5500000001"), p("02", null, "5500000002"), p("03", "2026-09-14", "5500000003")], CTX);
    expect(r).toEqual({ listo: true, total: 3, conAvisos: [] });
  });

  it("sin prospectos activos también está listo (no hay nada que avisar)", () => {
    expect(revisarEnvio([], CTX)).toEqual({ listo: true, total: 0, conAvisos: [] });
  });

  it("con avisos no está listo y dice cuáles, en el orden de la lista", () => {
    const r = revisarEnvio(
      [
        p("01", "2026-11-20", "5500000001"),
        p("02", "2026-09-13", "5500000002"),
        p("03", "2025-12-01", "5500000003"),
        p("04", null, "5500000004"),
      ],
      CTX,
    );
    expect(r.listo).toBe(false);
    expect(r.total).toBe(4);
    expect(r.conAvisos).toEqual([
      {
        id: "02",
        nombre: "Prospecto Sintético 02",
        avisos: ["La fecha de seguimiento (13/09/2026) es de hace más de 60 días. Revisa que sea correcta; puedes guardar de todos modos."],
      },
      {
        id: "03",
        nombre: "Prospecto Sintético 03",
        avisos: ["La fecha de seguimiento (01/12/2025) es de otro año. Revisa que sea correcta; puedes guardar de todos modos."],
      },
    ]);
  });

  it("teléfono repetido dentro del archivo: avisa en los dos prospectos", () => {
    const r = revisarEnvio([p("01", null, "5500000009"), p("02", null, "5500000009")], CTX);
    expect(r.listo).toBe(false);
    expect(r.conAvisos.map((c) => c.id)).toEqual(["01", "02"]);
    expect(r.conAvisos[0].avisos).toEqual([
      "El teléfono 55 0000 0009 ya está en otro prospecto activo (Prospecto Sintético 02). Puedes guardar de todos modos.",
    ]);
  });

  it("usa los días del contexto", () => {
    expect(revisarEnvio([p("01", "2026-10-13", "5500000001")], { hoy: "2026-11-13", diasAvisoSeguimiento: 30 }).listo).toBe(false);
    expect(revisarEnvio([p("01", "2026-10-14", "5500000001")], { hoy: "2026-11-13", diasAvisoSeguimiento: 30 }).listo).toBe(true);
  });
});
