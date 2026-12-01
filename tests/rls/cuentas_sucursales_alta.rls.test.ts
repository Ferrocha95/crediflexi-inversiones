// Lectura acotada de sucursales para el selector del alta (R6b, sub-paso 1).
//
// No se ensancha la política base de public.sucursales (que no contempla la
// bandera Sistemas): el selector lee por una función security definer acotada,
// public.sucursales_para_alta(), que aplica el MISMO alcance que da de alta
// (privado.exigir_alcance_sucursal):
//   - Sistemas: todas las sucursales, de todas las organizaciones.
//   - Director Regional: solo las de su organización.
//   - Cualquier otro (no administra cuentas): se le niega.
//
// Estas pruebas corren contra la base local con la sesión real (aal2) de cada
// persona, así que también cubren la mutación #56 (quitar la rama Sistemas).

import { describe, expect, inject, it } from "vitest";
import { clavesDe, ordenadas, PERMISO_DENEGADO } from "./ayudas";
import { comoAnonimo, comoUsuario } from "./clientes";
import type { ClaveSucursal, ClaveUsuario } from "./fixtures";

// Casos de alcance exacto: un Director solo su organización.
interface CasoDirector {
  nombre: string;
  quien: ClaveUsuario;
  ve: ClaveSucursal[];
}

const DIRECTORES: CasoDirector[] = [
  { nombre: "el Director D1 ve exactamente las sucursales de su organización (A1, A2)", quien: "D1", ve: ["A1", "A2"] },
  { nombre: "el Director D2 ve exactamente la sucursal de su organización (B1)", quien: "D2", ve: ["B1"] },
];

describe("sucursales_para_alta: el selector de sucursales respeta el alcance de quien administra", () => {
  for (const caso of DIRECTORES) {
    it(caso.nombre, async () => {
      const { idsSucursales } = inject("rls");
      const cliente = await comoUsuario(caso.quien);

      const { data, error } = await cliente.rpc("sucursales_para_alta");

      expect(error).toBeNull();
      expect(clavesDe((data ?? []) as { id: string }[], idsSucursales)).toEqual(ordenadas(caso.ve));
    });
  }

  it("quien tiene la bandera Sistemas (S1) ve sucursales de TODAS las organizaciones, incluida la ajena (B1)", async () => {
    const { idsSucursales } = inject("rls");
    const cliente = await comoUsuario("S1");

    const { data, error } = await cliente.rpc("sucursales_para_alta");

    expect(error).toBeNull();
    const vistas = clavesDe((data ?? []) as { id: string }[], idsSucursales);
    // Superset: Sistemas también ve sucursales semilla fuera de los fixtures,
    // así que no se compara el conjunto exacto. Lo que mata la mutación es ver
    // la sucursal de OTRA organización (B1), además de las propias (A1, A2).
    for (const clave of ["A1", "A2", "B1"] satisfies ClaveSucursal[]) {
      expect(vistas).toContain(clave);
    }
  });

  it("un Ejecutivo que no administra cuentas (E1) no puede usar el selector del alta", async () => {
    const cliente = await comoUsuario("E1");
    const { error } = await cliente.rpc("sucursales_para_alta");
    // privado.exigir_administrador() lo rechaza con insufficient_privilege.
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });

  it("anon no puede usar el selector del alta", async () => {
    const { error } = await comoAnonimo().rpc("sucursales_para_alta");
    expect(error).not.toBeNull();
  });
});
