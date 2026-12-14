import { describe, expect, it } from "vitest";

// Rebanada 4, tramo 3 (pantalla), pruebas T1 a T7: funciones puras de
// src/aplicacion/planSemanal/equipo.ts que usa /plan-semanal para el selector,
// la semana elegida, el aviso «Estás editando…» y «Último cambio».
// Plan: C:\dev\informes\rebanada4_tramo3_plan.md (§1.2 y §4). Datos sintéticos.

import * as equipo from "../../../src/aplicacion/planSemanal/equipo";

// Las funciones todavía no existen: se leen del módulo para que cada prueba
// falle por su cuenta («is not a function») y no el archivo entero.
type Opcion = { id: string; nombre: string; soloLectura: boolean };
type Cambio = { por: string | null; en: string };
const f = equipo as unknown as {
  opcionesSelector: (equipo: { id: string; nombre: string }[], visibles: { id: string; nombre: string }[]) => Opcion[];
  elegirSemana: (
    usuario: { id: string; rol: string },
    pedido: unknown,
    opciones: Opcion[],
  ) => { id: string; nombre: string | null; propia: boolean; enEquipo: boolean };
  textoEstasEditando: (seccion: "proyeccion" | "plan", nombre: string, semana: { lunes: string; viernes: string }) => string;
  ultimoCambio: (cambios: Cambio[]) => Cambio | null;
  textoUltimoCambio: (cambio: Cambio, yoId: string, nombres: ReadonlyMap<string, string>) => string;
};

const YO = "a1000000-0000-4000-8000-000000000001";
const E1 = "e1000000-0000-4000-8000-000000000001";
const E2 = "e2000000-0000-4000-8000-000000000002";
const INACTIVO = "e5000000-0000-4000-8000-000000000005";
const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" };

const EQUIPO = [
  { id: E2, nombre: "Beatriz Sintética" },
  { id: E1, nombre: "Andrés Sintético" },
];
const VISIBLES = [
  { id: E1, nombre: "Andrés Sintético" },
  { id: INACTIVO, nombre: "Carlos Sintético (inactivo)" },
];
const OPCIONES: Opcion[] = [
  { id: E1, nombre: "Andrés Sintético", soloLectura: false },
  { id: E2, nombre: "Beatriz Sintética", soloLectura: false },
  { id: INACTIVO, nombre: "Carlos Sintético (inactivo)", soloLectura: true },
];
const GERENTE = { id: YO, rol: "GERENTE" };

describe("T1: opcionesSelector", () => {
  it("une el equipo y los visibles sin repetir, marca solo lectura a quien no es editable y ordena por nombre", () => {
    expect(f.opcionesSelector(EQUIPO, VISIBLES)).toEqual(OPCIONES);
  });

  it("sin equipo ni visibles, lista vacía", () => {
    expect(f.opcionesSelector([], [])).toEqual([]);
  });
});

describe("T2: elegirSemana cae en la semana propia", () => {
  it.each([
    ["sin pedido", undefined],
    ["con un texto que no es UUID", "no-es-uuid"],
    ["con un id que no está en las opciones", "e9000000-0000-4000-8000-000000000099"],
    ["con un arreglo", [E1]],
  ])("%s", (_caso, pedido) => {
    expect(f.elegirSemana(GERENTE, pedido, OPCIONES)).toEqual({ id: YO, nombre: null, propia: true, enEquipo: false });
  });
});

describe("T3: elegirSemana con alguien de la lista", () => {
  it("del equipo: la semana del ejecutivo, editable", () => {
    expect(f.elegirSemana(GERENTE, E2, OPCIONES)).toEqual({ id: E2, nombre: "Beatriz Sintética", propia: false, enEquipo: true });
  });

  it("de solo lectura: la semana de esa persona, sin editar", () => {
    expect(f.elegirSemana(GERENTE, INACTIVO, OPCIONES)).toEqual({
      id: INACTIVO,
      nombre: "Carlos Sintético (inactivo)",
      propia: false,
      enEquipo: false,
    });
  });

  it("el director también elige", () => {
    expect(f.elegirSemana({ id: YO, rol: "DIRECTOR_REGIONAL" }, E1, OPCIONES)).toMatchObject({ id: E1, enEquipo: true });
  });
});

describe("T4: un ejecutivo siempre ve su propia semana", () => {
  it("aunque mande un pedido válido", () => {
    expect(f.elegirSemana({ id: E1, rol: "EJECUTIVO" }, E2, OPCIONES)).toEqual({ id: E1, nombre: null, propia: true, enEquipo: false });
  });
});

describe("T5: textoEstasEditando", () => {
  it("proyección: nombre, semana y que solo el ejecutivo la envía", () => {
    expect(f.textoEstasEditando("proyeccion", "Beatriz Sintética", SEMANA)).toBe(
      "Estás editando la proyección de Beatriz Sintética para la semana del 14/12/2026 al 18/12/2026. Solo Beatriz Sintética la envía el viernes.",
    );
  });

  it("plan: nombre, semana y que solo el ejecutivo lo envía", () => {
    expect(f.textoEstasEditando("plan", "Beatriz Sintética", SEMANA)).toBe(
      "Estás editando el plan de Beatriz Sintética para la semana del 14/12/2026 al 18/12/2026. Solo Beatriz Sintética lo envía el viernes.",
    );
  });
});

describe("T6: ultimoCambio", () => {
  it("elige el más reciente", () => {
    const cambios = [
      { por: E1, en: "2026-12-14T15:00:00+00:00" },
      { por: YO, en: "2026-12-14T19:45:00+00:00" },
      { por: E1, en: "2026-12-14T17:30:00+00:00" },
    ];
    expect(f.ultimoCambio(cambios)).toEqual({ por: YO, en: "2026-12-14T19:45:00+00:00" });
  });

  it("compara instantes, no textos (zonas distintas)", () => {
    const cambios = [
      { por: E1, en: "2026-12-14T13:00:00-06:00" }, // 19:00 UTC
      { por: YO, en: "2026-12-14T18:30:00+00:00" },
    ];
    expect(f.ultimoCambio(cambios)?.por).toBe(E1);
  });

  it("sin cambios, null", () => {
    expect(f.ultimoCambio([])).toBeNull();
  });
});

describe("T7: textoUltimoCambio (hora de la Ciudad de México)", () => {
  const EN = "2026-12-14T19:45:00+00:00"; // 13:45 en la Ciudad de México
  const NOMBRES = new Map([[E1, "Andrés Sintético"]]);

  it("propio: «tú»", () => {
    expect(f.textoUltimoCambio({ por: YO, en: EN }, YO, NOMBRES)).toBe("Último cambio: tú, el 14/12/2026 a las 13:45.");
  });

  it("con el nombre visible", () => {
    expect(f.textoUltimoCambio({ por: E1, en: EN }, YO, NOMBRES)).toBe("Último cambio: Andrés Sintético, el 14/12/2026 a las 13:45.");
  });

  it("con un nombre que quien mira no puede leer", () => {
    expect(f.textoUltimoCambio({ por: E2, en: EN }, YO, NOMBRES)).toBe(
      "Último cambio: otra persona de la cadena de mando, el 14/12/2026 a las 13:45.",
    );
  });

  it("sin autor (lo hizo el administrador)", () => {
    expect(f.textoUltimoCambio({ por: null, en: EN }, YO, NOMBRES)).toBe("Último cambio: el 14/12/2026 a las 13:45.");
  });

  it("la hora va en 24 horas, con dos dígitos", () => {
    expect(f.textoUltimoCambio({ por: YO, en: "2026-12-15T14:05:00+00:00" }, YO, NOMBRES)).toBe(
      "Último cambio: tú, el 15/12/2026 a las 08:05.",
    );
  });
});
