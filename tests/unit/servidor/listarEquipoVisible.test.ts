import { beforeEach, describe, expect, it, vi } from "vitest";

// Vista de equipo, tramo T2 (C:\dev\informes\vista_equipo_plan.md, prueba 6 y
// A7): listarEquipoVisible en src/servidor/inicio/equipo.ts. Función nueva, sin
// tocar listarEquipoEditable. Lee public.usuarios UNA vez con la sesión, con la
// sucursal de cada persona (para agrupar por sucursal y gerente, A3), y
// devuelve lo que RLS deja ver; el alcance (cadena de mando por jefe_id) lo
// aplica equipoVisible (T1). EJECUTIVO, EXTERNO y cualquier otro rol: lista
// vacía SIN consultar. Si la base falla, el mensaje fijo de la app.
// Cliente simulado; datos sintéticos.

vi.mock("server-only", () => ({}));

import { equipoVisible } from "../../../src/aplicacion/inicio/equipoSemana";
import { listarEquipoVisible } from "../../../src/servidor/inicio/equipo";
import { MENSAJE_ERROR_LECTURA_EQUIPO } from "../../../src/servidor/planSemanal/equipo";

interface Consulta {
  tabla: string;
  columnas: string | null;
  filtros: string[];
}

const ORG_A = "0a000000-0000-4000-8000-00000000000a";
const NORTE = { id: "5a000000-0000-4000-8000-0000000000a1", nombre: "Sucursal Norte Sintética", organizacion_id: ORG_A };
const SUR = { id: "5a000000-0000-4000-8000-0000000000a2", nombre: "Sucursal Sur Sintética", organizacion_id: ORG_A };
const D1 = "22222222-2222-4222-8222-222222222222";
const G1 = "11111111-1111-4111-8111-111111111111";
const E1 = "33333333-3333-4333-8333-333333333333";
const E6 = "44444444-4444-4444-8444-444444444444";
const SIN_SUCURSAL = "55555555-5555-4555-8555-555555555555";

const fila = (id: string, nombre: string, rol: string, jefe: string | null, sucursal: typeof NORTE | null, sistemas: boolean | null = false) => ({
  id,
  nombre,
  rol,
  activo: true,
  jefe_id: jefe,
  sistemas,
  sucursal,
});

// Lo que devolvería RLS a G1: él, su jefe no (no lo ve), E1 en su sucursal y
// E6 en otra sucursal pero en su cadena. Una fila sin sucursal visible se omite.
const VISIBLES = [
  fila(G1, "Gerente Uno Sintético", "GERENTE", D1, NORTE),
  fila(E1, "Ana Sintética", "EJECUTIVO", G1, NORTE, null),
  fila(E6, "Fer Sintético", "EJECUTIVO", G1, SUR),
  fila(SIN_SUCURSAL, "Sin Sucursal Sintética", "EJECUTIVO", G1, null),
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
        in(col: string, v: unknown) {
          c.filtros.push(`in ${col} ${JSON.stringify(v)}`);
          return q;
        },
        order(col: string) {
          c.filtros.push(`order ${col}`);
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

const sesion = (id: string, rol: string) => ({ id, rol }) as never;

beforeEach(() => {
  estado.consultas = [];
  estado.respuesta = { data: VISIBLES, error: null };
});

describe("listarEquipoVisible", () => {
  it("gerente: una sola consulta a usuarios, con jefe, estado, rol, bandera y la sucursal (id, nombre y organización)", async () => {
    await listarEquipoVisible(clienteSimulado() as never, sesion(G1, "GERENTE"));
    expect(estado.consultas.map((c) => c.tabla)).toEqual(["usuarios"]);
    const columnas = estado.consultas[0].columnas ?? "";
    for (const col of ["id", "nombre", "rol", "activo", "jefe_id", "sistemas", "sucursal:sucursales", "organizacion_id"]) {
      expect(columnas, col).toContain(col);
    }
    expect(estado.consultas[0].filtros.join(" ")).not.toMatch(/semana|version/);
  });

  it("devuelve cada persona con su sucursal, y omite la que llega sin sucursal visible", async () => {
    const personas = await listarEquipoVisible(clienteSimulado() as never, sesion(G1, "GERENTE"));
    expect(personas).toEqual([
      {
        id: G1,
        nombre: "Gerente Uno Sintético",
        rol: "GERENTE",
        activo: true,
        jefeId: D1,
        organizacionId: ORG_A,
        sistemas: false,
        sucursalId: NORTE.id,
        sucursalNombre: NORTE.nombre,
      },
      {
        id: E1,
        nombre: "Ana Sintética",
        rol: "EJECUTIVO",
        activo: true,
        jefeId: G1,
        organizacionId: ORG_A,
        sistemas: false,
        sucursalId: NORTE.id,
        sucursalNombre: NORTE.nombre,
      },
      {
        id: E6,
        nombre: "Fer Sintético",
        rol: "EJECUTIVO",
        activo: true,
        jefeId: G1,
        organizacionId: ORG_A,
        sistemas: false,
        sucursalId: SUR.id,
        sucursalNombre: SUR.nombre,
      },
    ]);
  });

  it("con equipoVisible (T1), el gerente ve a E6 aunque esté en otra sucursal: cadena de mando por jefe_id", async () => {
    const personas = await listarEquipoVisible(clienteSimulado() as never, sesion(G1, "GERENTE"));
    expect(equipoVisible(G1, personas).map((p) => p.id)).toEqual([E1, E6]);
  });

  it("el director también consulta", async () => {
    await listarEquipoVisible(clienteSimulado() as never, sesion(D1, "DIRECTOR_REGIONAL"));
    expect(estado.consultas).toHaveLength(1);
  });

  it("EJECUTIVO, EXTERNO y un rol desconocido: lista vacía y ninguna consulta", async () => {
    for (const rol of ["EJECUTIVO", "EXTERNO", "OTRO"]) {
      estado.consultas = [];
      expect(await listarEquipoVisible(clienteSimulado() as never, sesion(E1, rol)), rol).toEqual([]);
      expect(estado.consultas, rol).toEqual([]);
    }
  });

  it("si la base responde con error, lanza el mensaje fijo de la app, sin el texto de la base", async () => {
    estado.respuesta = { data: null, error: { code: "XX000", message: "detalle interno de la base" } };
    const error = await listarEquipoVisible(clienteSimulado() as never, sesion(G1, "GERENTE")).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(MENSAJE_ERROR_LECTURA_EQUIPO);
  });
});
