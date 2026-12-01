import { beforeEach, describe, expect, it, vi } from "vitest";

// listarCandidatosAlta (R6b, sub-paso 1): arma la lista de posibles jefes y
// patrocinadores para el formulario de alta, sobre el conjunto que la RLS de
// usuarios ya dejó ver a quien administra (un Director su organización; Sistemas
// todas, gracias a la rama Sistemas de la política, R6a).
//
// NO agrega reglas de producto: aplica EXACTAMENTE lo que exige la base, por
// candidato:
//   - puedeSerJefe (de un interno): cuenta activa que no sea externo.
//   - puedeSerPatrocinador (de un externo, N4): cuenta activa que sea interno,
//     o externo patrocinado por un interno (red de UN nivel). Se EXCLUYE al
//     externo patrocinado por otro externo.
// El alcance de organización lo decide el formulario con organizacionId. Todo
// simulado: no toca la base.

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

const { listarCandidatosAlta } = await import("../../../src/servidor/cuentas/consultas");

// Conjunto visible (ya filtrado por RLS). oA es la organización de todos aquí.
const fila = (id: string, nombre: string, rol: string, activo: boolean, jefeId: string | null) => ({
  id,
  nombre,
  rol,
  activo,
  jefe_id: jefeId,
  sucursal: { organizacion_id: "oA" },
});

const VISIBLES = [
  fila("d1", "Directora", "DIRECTOR_REGIONAL", true, null),
  fila("g1", "Gerenta", "GERENTE", true, "d1"),
  fila("e1", "Ejecutivo", "EJECUTIVO", true, "g1"),
  fila("e5", "Inactivo", "EJECUTIVO", false, "g1"),
  fila("x1", "Externo de interno", "EXTERNO", true, "e1"),
  fila("x2", "Externo de externo", "EXTERNO", true, "x1"),
];

beforeEach(() => {
  estado.resultado = { data: [], error: null };
  estado.seleccion = "";
  estado.orden = "";
});

describe("listarCandidatosAlta", () => {
  it("marca jefe y patrocinador por candidato, con la regla exacta de la base", async () => {
    estado.resultado = { data: VISIBLES, error: null };

    const r = await listarCandidatosAlta(clienteSimulado() as never);

    expect(r).toEqual({
      ok: true,
      candidatos: [
        { id: "d1", nombre: "Directora", rol: "DIRECTOR_REGIONAL", organizacionId: "oA", puedeSerJefe: true, puedeSerPatrocinador: true },
        { id: "g1", nombre: "Gerenta", rol: "GERENTE", organizacionId: "oA", puedeSerJefe: true, puedeSerPatrocinador: true },
        { id: "e1", nombre: "Ejecutivo", rol: "EJECUTIVO", organizacionId: "oA", puedeSerJefe: true, puedeSerPatrocinador: true },
        { id: "e5", nombre: "Inactivo", rol: "EJECUTIVO", organizacionId: "oA", puedeSerJefe: false, puedeSerPatrocinador: false },
        { id: "x1", nombre: "Externo de interno", rol: "EXTERNO", organizacionId: "oA", puedeSerJefe: false, puedeSerPatrocinador: true },
        { id: "x2", nombre: "Externo de externo", rol: "EXTERNO", organizacionId: "oA", puedeSerJefe: false, puedeSerPatrocinador: false },
      ],
    });
    expect(estado.orden).toBe("nombre");
  });

  it("excluye como patrocinador al externo patrocinado por otro externo (red de un nivel)", async () => {
    estado.resultado = { data: VISIBLES, error: null };
    const r = await listarCandidatosAlta(clienteSimulado() as never);
    if (!r.ok) throw new Error("se esperaba ok");

    const patrocinadores = r.candidatos.filter((c) => c.puedeSerPatrocinador).map((c) => c.id);
    expect(patrocinadores).toContain("x1"); // externo patrocinado por un interno: sí
    expect(patrocinadores).not.toContain("x2"); // externo patrocinado por un externo: no
  });

  it("sin candidatos visibles devuelve una lista vacía", async () => {
    estado.resultado = { data: [], error: null };
    expect(await listarCandidatosAlta(clienteSimulado() as never)).toEqual({ ok: true, candidatos: [] });
  });

  it("si la base falla, surte un mensaje neutro y no una lista", async () => {
    estado.resultado = { data: [], error: { message: "boom" } };
    const r = await listarCandidatosAlta(clienteSimulado() as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/^No se pudo /);
  });
});
