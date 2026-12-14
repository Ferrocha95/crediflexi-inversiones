import { describe, expect, it, vi } from "vitest";

// Rebanada 4, tramo 4 (§14.7 de C:\dev\informes\rebanada4_tramo4_plan.md):
// entre public.usuarios y public.sucursales hay DOS llaves foráneas
// (usuarios_sucursal_id_fkey y sucursales_creado_por_fkey). Si la consulta del
// equipo pide «sucursales(organizacion_id)» sin decir cuál, PostgREST responde
// PGRST201 (relación ambigua) y la página muestra «No se pudo leer…» a todo
// gerente o director. La consulta debe nombrar la llave, como sesion.ts y
// cuentas/consultas.ts. Cliente simulado; datos sintéticos.

vi.mock("server-only", () => ({}));

import { listarEquipoEditable } from "../../../src/servidor/planSemanal/equipo";

const G1 = "11111111-1111-4111-8111-111111111111";

function clienteQueGuardaLaConsulta(guardar: (tabla: string, columnas: string) => void) {
  return {
    from(tabla: string) {
      return {
        select(columnas: string) {
          guardar(tabla, columnas);
          return Promise.resolve({ data: [], error: null });
        },
      };
    },
  };
}

describe("listarEquipoEditable: la consulta de la sucursal nombra la llave foránea", () => {
  it("pide sucursales!usuarios_sucursal_id_fkey(organizacion_id), no sucursales(organizacion_id) a secas", async () => {
    const consultas: { tabla: string; columnas: string }[] = [];
    await listarEquipoEditable(clienteQueGuardaLaConsulta((tabla, columnas) => consultas.push({ tabla, columnas })) as never, {
      id: G1,
      rol: "GERENTE",
    });
    expect(consultas).toHaveLength(1);
    expect(consultas[0].tabla).toBe("usuarios");
    expect(consultas[0].columnas).toContain("sucursal:sucursales!usuarios_sucursal_id_fkey(organizacion_id)");
    expect(consultas[0].columnas).not.toMatch(/sucursales\(/);
  });
});
