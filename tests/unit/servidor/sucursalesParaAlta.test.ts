import { beforeEach, describe, expect, it, vi } from "vitest";

// listarSucursalesParaAlta (R6b, sub-paso 2): envoltura fina sobre la RPC
// sucursales_para_alta (security definer, sub-paso 1), para poblar el selector
// de sucursal del alta. Cada opción lleva organizacionId, con el que el
// formulario filtra los candidatos por la organización de la sucursal elegida.
// La RPC ya aplica el alcance (Sistemas todas; Director su organización); aquí
// solo se arma la forma. Todo simulado.

const estado = vi.hoisted(() => ({
  resultado: { data: [] as unknown[], error: null as { message: string } | null },
  rpcLlamada: "",
}));

vi.mock("server-only", () => ({}));

function clienteSimulado() {
  return {
    rpc: (nombre: string) => {
      estado.rpcLlamada = nombre;
      return Promise.resolve(estado.resultado);
    },
  };
}

const { listarSucursalesParaAlta } = await import("../../../src/servidor/cuentas/consultas");

beforeEach(() => {
  estado.resultado = { data: [], error: null };
  estado.rpcLlamada = "";
});

describe("listarSucursalesParaAlta", () => {
  it("llama a la RPC sucursales_para_alta y arma cada opción con organizacionId", async () => {
    estado.resultado = {
      data: [
        { id: "s-1", nombre: "Sucursal Norte", organizacion_id: "o-1" },
        { id: "s-2", nombre: "Sucursal Sur", organizacion_id: "o-2" },
      ],
      error: null,
    };

    const r = await listarSucursalesParaAlta(clienteSimulado() as never);

    expect(r).toEqual({
      ok: true,
      sucursales: [
        { id: "s-1", nombre: "Sucursal Norte", organizacionId: "o-1" },
        { id: "s-2", nombre: "Sucursal Sur", organizacionId: "o-2" },
      ],
    });
    expect(estado.rpcLlamada).toBe("sucursales_para_alta");
  });

  it("sin sucursales devuelve una lista vacía", async () => {
    estado.resultado = { data: [], error: null };
    expect(await listarSucursalesParaAlta(clienteSimulado() as never)).toEqual({ ok: true, sucursales: [] });
  });

  it("si la base falla, surte un mensaje neutro y no una lista", async () => {
    estado.resultado = { data: [], error: { message: "boom" } };
    const r = await listarSucursalesParaAlta(clienteSimulado() as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/^No se pudo /);
  });
});
