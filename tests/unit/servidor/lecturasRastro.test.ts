import { beforeEach, describe, expect, it, vi } from "vitest";

// Rebanada 4, tramo 3 (pantalla), pruebas T8 a T10: las lecturas traen el
// rastro (actualizado_por y actualizado_en) para «Último cambio», y los nombres
// de quien cambió se leen con la sesión (RLS decide qué nombres se ven).
// Plan: C:\dev\informes\rebanada4_tramo3_plan.md (§1.3 y §1.4).
// Cliente simulado; datos sintéticos.

vi.mock("server-only", () => ({}));

import * as servidorEquipo from "../../../src/servidor/planSemanal/equipo";
import { leerVersionesPlan } from "../../../src/servidor/planSemanal/plan";
import { leerVersiones } from "../../../src/servidor/planSemanal/proyeccion";

interface Consulta {
  tabla: string;
  columnas: string | null;
  filtros: Record<string, unknown>;
}

const estado = vi.hoisted(() => ({ consultas: [] as Consulta[], respuesta: { data: null as unknown, error: null as unknown } }));

function clienteSimulado() {
  return {
    from(tabla: string) {
      const c: Consulta = { tabla, columnas: null, filtros: {} };
      const q = {
        select(columnas: string) {
          c.columnas = columnas;
          return q;
        },
        eq(col: string, v: unknown) {
          c.filtros[col] = v;
          return q;
        },
        in(col: string, v: unknown) {
          c.filtros[`in ${col}`] = v;
          return q;
        },
        order() {
          return q;
        },
        then<T>(resolver: (r: { data: unknown; error: unknown }) => T, rechazar?: (e: unknown) => unknown) {
          estado.consultas.push(c);
          return Promise.resolve(estado.respuesta).then(resolver, rechazar);
        },
      };
      return q;
    },
  };
}

const E1 = "e1000000-0000-4000-8000-000000000001";
const G1 = "a1000000-0000-4000-8000-000000000001";
const LUNES = "2026-12-14";

beforeEach(() => {
  estado.consultas = [];
  estado.respuesta = { data: [], error: null };
});

const cuenta = (texto: string, palabra: string) => texto.split(palabra).length - 1;

describe("T8: leerVersiones trae el rastro de la versión y de cada fila", () => {
  it("pide actualizado_por y actualizado_en de la versión y de las filas", async () => {
    await leerVersiones(clienteSimulado() as never, E1, LUNES);
    const columnas = estado.consultas[0].columnas ?? "";
    expect(cuenta(columnas, "actualizado_por")).toBe(2);
    expect(cuenta(columnas, "actualizado_en")).toBe(2);
  });

  it("devuelve cambios con la versión y cada fila", async () => {
    estado.respuesta = {
      data: [
        {
          id: "v1",
          numero: 1,
          estado: "borrador",
          enviada_en: null,
          actualizado_por: E1,
          actualizado_en: "2026-12-14T15:00:00+00:00",
          filas: [
            {
              id: "f1",
              prospecto_id: "p1",
              fecha: "2026-12-15",
              cantidad: 1000,
              cierre: 40,
              actualizado_por: G1,
              actualizado_en: "2026-12-14T19:45:00+00:00",
              prospecto: { nombre: "Prospecto Sintético", archivado_en: null },
            },
          ],
        },
      ],
      error: null,
    };
    const [v] = await leerVersiones(clienteSimulado() as never, E1, LUNES);
    expect((v as { cambios?: unknown }).cambios).toEqual([
      { por: E1, en: "2026-12-14T15:00:00+00:00" },
      { por: G1, en: "2026-12-14T19:45:00+00:00" },
    ]);
  });
});

describe("T9: leerVersionesPlan trae el rastro de la versión y de cada bloque", () => {
  it("pide actualizado_por y actualizado_en de la versión y de los bloques", async () => {
    await leerVersionesPlan(clienteSimulado() as never, E1, LUNES);
    const columnas = estado.consultas[0].columnas ?? "";
    expect(cuenta(columnas, "actualizado_por")).toBe(2);
    expect(cuenta(columnas, "actualizado_en")).toBe(2);
  });

  it("devuelve cambios con la versión y cada bloque", async () => {
    estado.respuesta = {
      data: [
        {
          id: "v1",
          numero: 1,
          estado: "borrador",
          enviada_en: null,
          actualizado_por: G1,
          actualizado_en: "2026-12-14T15:00:00+00:00",
          bloques: [
            {
              id: "b1",
              fecha: "2026-12-15",
              hora: "09:00:00",
              donde: "SUCURSAL",
              que: "LLAMADAS",
              actualizado_por: null,
              actualizado_en: "2026-12-14T16:00:00+00:00",
            },
          ],
        },
      ],
      error: null,
    };
    const [v] = await leerVersionesPlan(clienteSimulado() as never, E1, LUNES);
    expect((v as { cambios?: unknown }).cambios).toEqual([
      { por: G1, en: "2026-12-14T15:00:00+00:00" },
      { por: null, en: "2026-12-14T16:00:00+00:00" },
    ]);
  });
});

describe("T10: nombresDeUsuarios", () => {
  const nombresDeUsuarios = (servidorEquipo as unknown as {
    nombresDeUsuarios: (cliente: unknown, ids: readonly string[]) => Promise<Map<string, string>>;
  }).nombresDeUsuarios;

  it("lee public.usuarios con in(id) y arma el mapa", async () => {
    estado.respuesta = { data: [{ id: E1, nombre: "Andrés Sintético" }], error: null };
    const mapa = await nombresDeUsuarios(clienteSimulado(), [E1, G1, E1]);
    expect(estado.consultas).toHaveLength(1);
    expect(estado.consultas[0].tabla).toBe("usuarios");
    expect(estado.consultas[0].filtros["in id"]).toEqual([E1, G1]);
    expect(mapa).toEqual(new Map([[E1, "Andrés Sintético"]]));
  });

  it("sin ids no consulta", async () => {
    expect(await nombresDeUsuarios(clienteSimulado(), [])).toEqual(new Map());
    expect(estado.consultas).toEqual([]);
  });

  it("si la base falla, devuelve un mapa vacío (la pantalla usa el texto genérico)", async () => {
    estado.respuesta = { data: null, error: { code: "XX000", message: "detalle interno" } };
    expect(await nombresDeUsuarios(clienteSimulado(), [E1])).toEqual(new Map());
  });
});
