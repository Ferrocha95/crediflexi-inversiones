import { beforeEach, describe, expect, it, vi } from "vitest";

// Vista de equipo, tramo T2 (C:\dev\informes\vista_equipo_plan.md, prueba 5 y
// A8): lecturas EN BLOQUE de la semana del equipo en
// src/servidor/inicio/semanaEquipo.ts. Una consulta para los planes y otra para
// las proyecciones de todos los ejecutivos, filtradas por ejecutivo_id (lista)
// y semana, con el cliente de la sesión (RLS decide). Agrupan por ejecutivo.
// Con la lista vacía no consultan. Si la base falla, el mensaje fijo de la app.
// Sin migración: son consultas del lado de la app. Cliente simulado; datos
// sintéticos.

vi.mock("server-only", () => ({}));

import { leerPlanesDelEquipo, leerProyeccionesDelEquipo } from "../../../src/servidor/inicio/semanaEquipo";
import { MENSAJE_ERROR_LECTURA_PLAN } from "../../../src/servidor/planSemanal/plan";
import { MENSAJE_ERROR_LECTURA_PROYECCION } from "../../../src/servidor/planSemanal/proyeccion";

interface Consulta {
  tabla: string;
  columnas: string | null;
  filtros: string[];
}

const LUNES = "2026-12-14";
const E1 = "33333333-3333-4333-8333-333333333333";
const E6 = "44444444-4444-4444-8444-444444444444";
const AJENO = "99999999-9999-4999-8999-999999999999";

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

const errorDe = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

const ERROR_BASE = { data: null, error: { code: "XX000", message: "detalle interno de la base" } };

beforeEach(() => {
  estado.consultas = [];
  estado.respuesta = { data: [], error: null };
});

describe("leerPlanesDelEquipo", () => {
  const VERSIONES = [
    {
      id: "vp-e1-2",
      ejecutivo_id: E1,
      numero: 2,
      estado: "borrador",
      bloques: [{ id: "b3", fecha: "2026-12-16", hora: "12:00:00", donde: "CAMPO", que: "LLAMADAS" }],
    },
    {
      id: "vp-e1-1",
      ejecutivo_id: E1,
      numero: 1,
      estado: "enviada",
      bloques: [
        { id: "b2", fecha: "2026-12-16", hora: "11:00:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
        { id: "b1", fecha: "2026-12-15", hora: "09:00:00", donde: "SUCURSAL", que: "LLAMADAS" },
      ],
    },
    { id: "vp-e6-1", ejecutivo_id: E6, numero: 1, estado: "enviada", bloques: [] },
    { id: "vp-ajeno", ejecutivo_id: AJENO, numero: 1, estado: "enviada", bloques: [] },
  ];

  it("una sola consulta a plan_versiones, con la lista de ejecutivos, la semana y los bloques", async () => {
    await leerPlanesDelEquipo(clienteSimulado() as never, [E1, E6], LUNES);
    expect(estado.consultas.map((c) => c.tabla)).toEqual(["plan_versiones"]);
    const [c] = estado.consultas;
    expect(c.filtros).toContain(`in ejecutivo_id ${JSON.stringify([E1, E6])}`);
    expect(c.filtros).toContain(`eq semana ${LUNES}`);
    for (const col of ["ejecutivo_id", "numero", "estado", "plan_bloques", "fecha", "hora", "donde", "que"]) expect(c.columnas ?? "", col).toContain(col);
  });

  it("agrupa por ejecutivo, ordena versiones por número y bloques por fecha y hora, con la hora corta; ignora a quien no se pidió", async () => {
    estado.respuesta = { data: VERSIONES, error: null };
    const mapa = await leerPlanesDelEquipo(clienteSimulado() as never, [E1, E6], LUNES);
    expect([...mapa.keys()].sort()).toEqual([E1, E6].sort());
    const e1 = mapa.get(E1) ?? [];
    expect(e1.map((v) => [v.numero, v.estado])).toEqual([
      [1, "enviada"],
      [2, "borrador"],
    ]);
    expect(e1[0].bloques).toEqual([
      { id: "b1", fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" },
      { id: "b2", fecha: "2026-12-16", hora: "11:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
    ]);
    expect(mapa.get(E6)?.map((v) => v.numero)).toEqual([1]);
    expect(mapa.has(AJENO)).toBe(false);
  });

  it("con la lista vacía no consulta y devuelve un mapa vacío", async () => {
    const mapa = await leerPlanesDelEquipo(clienteSimulado() as never, [], LUNES);
    expect(estado.consultas).toEqual([]);
    expect(mapa.size).toBe(0);
  });

  it("si la base falla, lanza MENSAJE_ERROR_LECTURA_PLAN, sin el texto de la base", async () => {
    estado.respuesta = ERROR_BASE;
    const error = await errorDe(leerPlanesDelEquipo(clienteSimulado() as never, [E1], LUNES));
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(MENSAJE_ERROR_LECTURA_PLAN);
  });
});

describe("leerProyeccionesDelEquipo", () => {
  const VERSIONES = [
    {
      id: "vy-e1-1",
      ejecutivo_id: E1,
      numero: 1,
      estado: "enviada",
      filas: [
        { id: "f2", prospecto_id: "p2", fecha: "2026-12-16", cantidad: 1500, cierre: 30, prospecto: null },
        { id: "f1", prospecto_id: "p1", fecha: "2026-12-15", cantidad: "2500.50", cierre: 50, prospecto: { nombre: "Inversionista Alfa", archivado_en: null } },
        { id: "f3", prospecto_id: "p3", fecha: "2026-12-15", cantidad: "0.10", cierre: 10, prospecto: { nombre: "Inversionista Gama", archivado_en: "2026-12-10T00:00:00Z" } },
      ],
    },
    { id: "vy-ajeno", ejecutivo_id: AJENO, numero: 1, estado: "enviada", filas: [] },
  ];

  it("una sola consulta a proyeccion_versiones, con la lista de ejecutivos, la semana y las filas con su prospecto", async () => {
    await leerProyeccionesDelEquipo(clienteSimulado() as never, [E1, E6], LUNES);
    expect(estado.consultas.map((c) => c.tabla)).toEqual(["proyeccion_versiones"]);
    const [c] = estado.consultas;
    expect(c.filtros).toContain(`in ejecutivo_id ${JSON.stringify([E1, E6])}`);
    expect(c.filtros).toContain(`eq semana ${LUNES}`);
    for (const col of ["ejecutivo_id", "numero", "estado", "proyeccion_filas", "cantidad", "cierre", "prospectos", "nombre"]) {
      expect(c.columnas ?? "", col).toContain(col);
    }
  });

  it("agrupa por ejecutivo; cantidad y cierre como Decimal sin perder centavos; filas por fecha; nombre del prospecto o texto fijo", async () => {
    estado.respuesta = { data: VERSIONES, error: null };
    const mapa = await leerProyeccionesDelEquipo(clienteSimulado() as never, [E1, E6], LUNES);
    expect(mapa.has(AJENO)).toBe(false);
    expect(mapa.has(E6)).toBe(false);
    expect(mapa.get(E1)).toHaveLength(1);
    const [v] = mapa.get(E1) ?? [];
    expect(v.numero).toBe(1);
    expect(v.filas.map((f) => [f.id, f.inversionista, f.cantidad.toFixed(2), f.cierre.toString(), f.prospectoArchivado])).toEqual([
      ["f1", "Inversionista Alfa", "2500.50", "50", false],
      ["f3", "Inversionista Gama", "0.10", "10", true],
      ["f2", "Prospecto sin nombre", "1500.00", "30", false],
    ]);
    expect(v.filas[0].prospectoId).toBe("p1");
  });

  it("con la lista vacía no consulta y devuelve un mapa vacío", async () => {
    const mapa = await leerProyeccionesDelEquipo(clienteSimulado() as never, [], LUNES);
    expect(estado.consultas).toEqual([]);
    expect(mapa.size).toBe(0);
  });

  it("si la base falla, lanza MENSAJE_ERROR_LECTURA_PROYECCION, sin el texto de la base", async () => {
    estado.respuesta = ERROR_BASE;
    const error = await errorDe(leerProyeccionesDelEquipo(clienteSimulado() as never, [E1], LUNES));
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(MENSAJE_ERROR_LECTURA_PROYECCION);
  });
});
