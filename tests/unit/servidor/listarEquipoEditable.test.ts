import { beforeEach, describe, expect, it, vi } from "vitest";

// Rebanada 4, tramo 2 (prueba 10 del plan, defecto 2): listarEquipoEditable en
// src/servidor/planSemanal/equipo.ts. Lee public.usuarios con la sesión (sin
// mirar semanas ni versiones: el selector incluye a quien todavía no tiene plan
// ni proyección) y aplica equipoEditable, porque lo que RLS deja ver no basta:
// con la bandera Sistemas se ven cuentas de otras organizaciones.
// Cliente simulado; datos sintéticos.

vi.mock("server-only", () => ({}));

import { listarEquipoEditable, MENSAJE_ERROR_LECTURA_EQUIPO } from "../../../src/servidor/planSemanal/equipo";

interface Consulta {
  tabla: string;
  columnas: string | null;
  filtros: string[];
}

const ORG_A = "0a000000-0000-4000-8000-00000000000a";
const ORG_B = "0b000000-0000-4000-8000-00000000000b";
const G1 = "11111111-1111-4111-8111-111111111111";
const D1 = "22222222-2222-4222-8222-222222222222";
const E1 = "33333333-3333-4333-8333-333333333333";
const E2 = "44444444-4444-4444-8444-444444444444";
const E3 = "55555555-5555-4555-8555-555555555555";
const E4 = "66666666-6666-4666-8666-666666666666";
const E5 = "77777777-7777-4777-8777-777777777777";

const fila = (id: string, nombre: string, rol: string, jefe: string | null, org: string, activo = true) => ({
  id,
  nombre,
  rol,
  activo,
  jefe_id: jefe,
  sistemas: false,
  sucursal: { organizacion_id: org },
});

// Lo que devolvería RLS a un gerente con la bandera Sistemas: su cadena y,
// por la bandera, también gente de otra cadena y de otra organización.
const VISIBLES = [
  fila(D1, "Director Sintético", "DIRECTOR_REGIONAL", null, ORG_A),
  fila(G1, "Gerente Sintético", "GERENTE", D1, ORG_A),
  fila(E2, "Beatriz Sintética", "EJECUTIVO", G1, ORG_A),
  fila(E1, "Andrés Sintético", "EJECUTIVO", G1, ORG_A),
  fila(E5, "Inactivo Sintético", "EJECUTIVO", G1, ORG_A, false),
  fila(E3, "Otra Cadena Sintética", "EJECUTIVO", D1, ORG_A),
  fila(E4, "Otra Organización Sintética", "EJECUTIVO", null, ORG_B),
];

const estado = vi.hoisted(() => ({ consultas: [] as Consulta[], respuesta: { data: null as unknown, error: null as unknown } }));

function clienteSimulado() {
  return {
    from(tabla: string) {
      const c: Consulta = { tabla, columnas: null, filtros: [] };
      const q = {
        select(columnas: string) {
          c.columnas = columnas;
          return q;
        },
        eq(col: string, v: unknown) {
          c.filtros.push(`eq ${col} ${String(v)}`);
          return q;
        },
        neq(col: string, v: unknown) {
          c.filtros.push(`neq ${col} ${String(v)}`);
          return q;
        },
        in(col: string) {
          c.filtros.push(`in ${col}`);
          return q;
        },
        is(col: string, v: unknown) {
          c.filtros.push(`is ${col} ${String(v)}`);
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

const gerente = {
  id: G1,
  authId: "a-g1",
  nombre: "Gerente Sintético",
  rol: "GERENTE" as const,
  sucursal: { id: "s-1", nombre: "Sucursal Sintética" },
  sistemas: true,
};

beforeEach(() => {
  estado.consultas = [];
  estado.respuesta = { data: VISIBLES, error: null };
});

describe("listarEquipoEditable", () => {
  it("10a: devuelve solo lo que dice la regla, aunque RLS deje ver más (bandera Sistemas), ordenado por nombre", async () => {
    const lista = await listarEquipoEditable(clienteSimulado() as never, gerente);
    expect(lista).toEqual([
      { id: E1, nombre: "Andrés Sintético" },
      { id: E2, nombre: "Beatriz Sintética" },
    ]);
  });

  it("10a: para un director, toda su organización y nada de otra", async () => {
    const director = { ...gerente, id: D1, rol: "DIRECTOR_REGIONAL" as const, sistemas: false };
    const lista = await listarEquipoEditable(clienteSimulado() as never, director);
    expect(lista.map((p: { id: string }) => p.id)).toEqual([E1, E2, E3]);
  });

  it("10a: para un ejecutivo, lista vacía", async () => {
    const ejecutivo = { ...gerente, id: E1, rol: "EJECUTIVO" as const, sistemas: false };
    expect(await listarEquipoEditable(clienteSimulado() as never, ejecutivo)).toEqual([]);
  });

  it("10b: consulta solo public.usuarios, con jefe, estado, rol y organización, sin filtrar por semana ni versión", async () => {
    await listarEquipoEditable(clienteSimulado() as never, gerente);
    expect(estado.consultas.map((c) => c.tabla)).toEqual(["usuarios"]);
    const columnas = estado.consultas[0].columnas ?? "";
    for (const col of ["id", "nombre", "rol", "activo", "jefe_id", "organizacion_id"]) expect(columnas).toContain(col);
    expect(estado.consultas[0].filtros.join(" ")).not.toMatch(/semana|version/);
  });

  it("10c: si la base responde con error, lanza el mensaje de lectura en español, sin el error original", async () => {
    estado.respuesta = { data: null, error: { code: "XX000", message: "detalle interno de la base" } };
    const error = await listarEquipoEditable(clienteSimulado() as never, gerente).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(MENSAJE_ERROR_LECTURA_EQUIPO);
  });

  it("10c: el mensaje de lectura existe y dice qué hacer", () => {
    expect(MENSAJE_ERROR_LECTURA_EQUIPO).toMatch(/^No se pudo leer/);
    expect(MENSAJE_ERROR_LECTURA_EQUIPO).toMatch(/Sistemas/);
  });
});
