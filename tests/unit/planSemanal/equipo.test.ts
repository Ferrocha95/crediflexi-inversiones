import { describe, expect, it } from "vitest";

// Rebanada 4, tramo 2 (pruebas 9 del plan, defecto 2): funciones puras de
// src/aplicacion/planSemanal/equipo.ts.
//   - equipoEditable: la MISMA regla que privado.puede_editar_semana_de, en
//     TypeScript (decisión P3): EJECUTIVO activo, distinto de uno mismo; el
//     GERENTE por su cadena de mando (recursiva, aunque pase por un jefe
//     inactivo, solo dentro de su organización); el DIRECTOR_REGIONAL por su
//     organización. La bandera Sistemas no suma nada.
//   - puedeEditarSeccion: dueño o superior del equipo, y la sección sin versión
//     o en borrador.
// La comparación contra la base está en tests/rls/equipo_editable.rls.test.ts.
// Datos sintéticos.

import { equipoEditable, puedeEditarSeccion, type PersonaEquipo } from "../../../src/aplicacion/planSemanal/equipo";

const ORG_A = "org-a";
const ORG_B = "org-b";

function persona(id: string, rol: string, jefeId: string | null, extra: Partial<PersonaEquipo> = {}): PersonaEquipo {
  return { id, nombre: `Nombre ${id}`, rol, activo: true, jefeId, organizacionId: ORG_A, sistemas: false, ...extra };
}

// Organización A
//   D1 (director) -> G1 (gerente) -> E1, E2, E5 (inactivo), E6, S1 (Sistemas)
//                                 -> G3 (gerente) -> E7  (segundo nivel)
//                                 -> G4 (gerente inactivo) -> E8 (a través de un jefe inactivo)
//                 -> G2 (gerente) -> E3
//                 -> GS (gerente con bandera Sistemas) -> ES
//   EN (ejecutivo sin jefe)
//   EXT (externo, bajo G1)
// Organización B
//   D2 (director) -> E4
//   EB (ejecutivo de la organización B con jefe G1: la base no lo permite,
//       pero la regla igual lo deja fuera para G1)
const PERSONAS: readonly PersonaEquipo[] = [
  persona("D1", "DIRECTOR_REGIONAL", null),
  persona("G1", "GERENTE", "D1"),
  persona("E1", "EJECUTIVO", "G1"),
  persona("E2", "EJECUTIVO", "G1"),
  persona("E5", "EJECUTIVO", "G1", { activo: false }),
  persona("E6", "EJECUTIVO", "G1"),
  persona("S1", "EJECUTIVO", "G1", { sistemas: true }),
  persona("G3", "GERENTE", "G1"),
  persona("E7", "EJECUTIVO", "G3"),
  persona("G4", "GERENTE", "G1", { activo: false }),
  persona("E8", "EJECUTIVO", "G4"),
  persona("G2", "GERENTE", "D1"),
  persona("E3", "EJECUTIVO", "G2"),
  persona("GS", "GERENTE", "D1", { sistemas: true }),
  persona("ES", "EJECUTIVO", "GS"),
  persona("EN", "EJECUTIVO", null),
  persona("EXT", "EXTERNO", "G1"),
  persona("D2", "DIRECTOR_REGIONAL", null, { organizacionId: ORG_B }),
  persona("E4", "EJECUTIVO", "D2", { organizacionId: ORG_B }),
  persona("EB", "EJECUTIVO", "G1", { organizacionId: ORG_B }),
];

const de = (id: string) => {
  const p = PERSONAS.find((x) => x.id === id);
  if (!p) throw new Error(`No existe ${id} en los datos de prueba.`);
  return p;
};
const ids = (yo: string, personas: readonly PersonaEquipo[] = PERSONAS) =>
  equipoEditable(de(yo), personas)
    .map((p) => p.id)
    .sort();

describe("equipoEditable: gerente (cadena de mando)", () => {
  it("9a: lista a sus ejecutivos activos con solo la lista de usuarios (no depende de que tengan versión)", () => {
    expect(ids("G1")).toContain("E1");
    expect(ids("G2")).toEqual(["E3"]);
  });

  it("9b: deja fuera a los ejecutivos de otra cadena de la misma organización", () => {
    expect(ids("G1")).not.toContain("E3");
    expect(ids("G1")).not.toContain("ES");
    expect(ids("G1")).not.toContain("EN");
  });

  it("9b: deja fuera a quien es de otra organización aunque su jefe sea el gerente", () => {
    expect(ids("G1")).not.toContain("EB");
  });

  it("9c: incluye a los de segundo nivel y a los que cuelgan de un jefe inactivo", () => {
    expect(ids("G1")).toEqual(["E1", "E2", "E6", "E7", "E8", "S1"]);
    expect(ids("G3")).toEqual(["E7"]);
  });
});

describe("equipoEditable: director regional (su organización)", () => {
  it("9d: incluye a los ejecutivos activos de todas las sucursales y cadenas de su organización", () => {
    expect(ids("D1")).toEqual(["E1", "E2", "E3", "E6", "E7", "E8", "EN", "ES", "S1"]);
  });

  it("9d: deja fuera a los de otra organización", () => {
    expect(ids("D1")).not.toContain("E4");
    expect(ids("D2")).toEqual(["E4", "EB"]);
  });
});

describe("equipoEditable: a quién nunca lista", () => {
  it("9e: ni gerentes, ni directores, ni externos, ni inactivos, ni a uno mismo", () => {
    for (const yo of ["D1", "G1", "D2"]) {
      const lista = ids(yo);
      for (const fuera of ["D1", "G1", "G2", "G3", "G4", "GS", "D2", "EXT", "E5"]) expect(lista).not.toContain(fuera);
    }
  });

  it("9f: la bandera Sistemas no suma nada: el gerente con bandera solo ve su cadena", () => {
    expect(ids("GS")).toEqual(["ES"]);
  });

  it("9f: el director con bandera solo ve su organización", () => {
    const dsConBandera = { ...de("D2"), sistemas: true };
    expect(equipoEditable(dsConBandera, PERSONAS).map((p) => p.id).sort()).toEqual(["E4", "EB"]);
  });

  it("9g: un ejecutivo (aun con la bandera Sistemas) no tiene equipo", () => {
    expect(ids("E1")).toEqual([]);
    expect(ids("S1")).toEqual([]);
  });

  it("9g: un externo no tiene equipo", () => {
    expect(ids("EXT")).toEqual([]);
  });

  it("un superior inactivo no tiene equipo (la base no lo reconoce como usuario actual)", () => {
    expect(ids("G4")).toEqual([]);
  });

  it("no se cuelga si los datos traen un ciclo de jefes", () => {
    const ciclo = [persona("GX", "GERENTE", "GY"), persona("GY", "GERENTE", "GX"), persona("EX", "EJECUTIVO", "GY")];
    expect(equipoEditable(ciclo[0], ciclo).map((p) => p.id)).toEqual(["EX"]);
  });

  it("devuelve la lista ordenada por nombre", () => {
    const nombres = equipoEditable(de("D1"), PERSONAS).map((p) => p.nombre);
    expect(nombres).toEqual([...nombres].sort((a, b) => a.localeCompare(b, "es")));
  });
});

describe("puedeEditarSeccion (prueba 9h)", () => {
  it.each([
    ["dueño, sin versión", { propia: true, enEquipo: false, estado: null }, true],
    ["dueño, borrador", { propia: true, enEquipo: false, estado: "borrador" }, true],
    ["dueño, enviada", { propia: true, enEquipo: false, estado: "enviada" }, false],
    ["superior del equipo, sin versión", { propia: false, enEquipo: true, estado: null }, true],
    ["superior del equipo, borrador", { propia: false, enEquipo: true, estado: "borrador" }, true],
    ["superior del equipo, enviada", { propia: false, enEquipo: true, estado: "enviada" }, false],
    ["fuera del equipo, borrador", { propia: false, enEquipo: false, estado: "borrador" }, false],
    ["fuera del equipo, sin versión", { propia: false, enEquipo: false, estado: null }, false],
  ] as const)("%s", (_caso, entrada, esperado) => {
    expect(puedeEditarSeccion(entrada)).toBe(esperado);
  });
});
