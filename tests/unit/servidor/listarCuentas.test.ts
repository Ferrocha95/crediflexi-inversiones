import { beforeEach, describe, expect, it, vi } from "vitest";

// listarCuentas (R6a): lee las cuentas visibles con la sesión de quien administra
// (RLS decide cuáles: un Director las de su organización, Sistemas todas), ordenadas
// por nombre, y las arma para la lista. No agrega reglas: solo lectura. Todo simulado.

const estado = vi.hoisted(() => ({
  resultado: { data: [] as unknown[], error: null as { message: string } | null },
  seleccion: "",
  orden: "",
}));

vi.mock("server-only", () => ({}));

function clienteSimulado() {
  return {
    from: (_tabla: string) => ({
      select: (columnas: string) => {
        estado.seleccion = columnas;
        return {
          order: (columna: string) => {
            estado.orden = columna;
            return Promise.resolve(estado.resultado);
          },
        };
      },
    }),
  };
}

const { listarCuentas } = await import("../../../src/servidor/cuentas/consultas");

const FILA = {
  id: "u-1",
  nombre: "Ana Sintética",
  rol: "EJECUTIVO",
  activo: true,
  sistemas: false,
  nivel_comision: "N1",
  sucursal: { nombre: "Sucursal Norte" },
};

beforeEach(() => {
  estado.resultado = { data: [], error: null };
  estado.seleccion = "";
  estado.orden = "";
});

describe("listarCuentas", () => {
  it("arma cada cuenta con su sucursal por nombre, ordenadas por nombre", async () => {
    estado.resultado = { data: [FILA], error: null };
    const r = await listarCuentas(clienteSimulado() as never);
    expect(r).toEqual({
      ok: true,
      cuentas: [{ id: "u-1", nombre: "Ana Sintética", rol: "EJECUTIVO", sucursal: "Sucursal Norte", activo: true, sistemas: false, nivel: "N1" }],
    });
    expect(estado.seleccion).toMatch(/sucursales!usuarios_sucursal_id_fkey\(/);
    expect(estado.orden).toBe("nombre");
  });

  it("sin cuentas devuelve una lista vacía", async () => {
    estado.resultado = { data: [], error: null };
    expect(await listarCuentas(clienteSimulado() as never)).toEqual({ ok: true, cuentas: [] });
  });

  it("si la base falla, surte un mensaje neutro y no una lista", async () => {
    estado.resultado = { data: [], error: { message: "boom" } };
    const r = await listarCuentas(clienteSimulado() as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/^No se pudo /);
  });
});
