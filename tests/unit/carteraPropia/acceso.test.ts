import { describe, expect, it } from "vitest";

// Cartera propia, tramo 1 (C:\dev\informes\cartera_propia_plan.md §6.2 U-1 y
// U-2, decisiones d y e del 16/12/2026). Pruebas primero: el módulo todavía no
// existe; se carga dentro de cada prueba para que cada una falle por sí sola.
const acceso = () => import("../../../src/aplicacion/carteraPropia/acceso");

const YO = "00000000-0000-4000-8000-000000000001";
const OTRO = "00000000-0000-4000-8000-000000000002";
const SUBORDINADO = "00000000-0000-4000-8000-000000000003";
const SUBORDINADO_2 = "00000000-0000-4000-8000-000000000004";

describe("puedeTenerCartera: lista permitida (decisión e)", () => {
  it("EJECUTIVO y EXTERNO tienen cartera propia", async () => {
    const { puedeTenerCartera } = await acceso();
    for (const rol of ["EJECUTIVO", "EXTERNO"]) expect(puedeTenerCartera({ rol }), rol).toBe(true);
  });

  it("el texto vacío, un rol desconocido o en minúsculas no la tienen", async () => {
    const { puedeTenerCartera } = await acceso();
    for (const rol of ["", "ADMIN", "ejecutivo", "externo"]) expect(puedeTenerCartera({ rol }), `«${rol}»`).toBe(false);
  });

  it("la bandera Sistemas no cambia nada", async () => {
    const { puedeTenerCartera } = await acceso();
    expect(puedeTenerCartera({ rol: "EXTERNO", sistemas: false })).toBe(true);
  });
});

describe("puedeVerCarteraDe: el dueño y su cadena de mando (decisión d)", () => {
  it("el ejecutivo y el externo ven su propia cartera", async () => {
    const { puedeVerCarteraDe } = await acceso();
    for (const rol of ["EJECUTIVO", "EXTERNO"]) expect(puedeVerCarteraDe({ id: YO, rol }, YO, []), rol).toBe(true);
  });

  it("el ejecutivo no ve la cartera de otro ejecutivo", async () => {
    const { puedeVerCarteraDe } = await acceso();
    expect(puedeVerCarteraDe({ id: YO, rol: "EJECUTIVO" }, OTRO, [])).toBe(false);
  });

  it("el externo no ve la de los externos de su red aunque estén debajo de él (solo gerente y director leen la cadena)", async () => {
    const { puedeVerCarteraDe } = await acceso();
    expect(puedeVerCarteraDe({ id: YO, rol: "EXTERNO" }, SUBORDINADO, [SUBORDINADO])).toBe(false);
    expect(puedeVerCarteraDe({ id: YO, rol: "EJECUTIVO" }, SUBORDINADO, [SUBORDINADO])).toBe(false);
  });

  it("un rol desconocido no ve nada, ni con una cadena", async () => {
    const { puedeVerCarteraDe } = await acceso();
    expect(puedeVerCarteraDe({ id: YO, rol: "ADMIN" }, SUBORDINADO, [SUBORDINADO])).toBe(false);
    expect(puedeVerCarteraDe({ id: YO, rol: "" }, YO, [])).toBe(false);
  });
});

describe("puedeEditarCarteraDe: solo el dueño (decisión d: los superiores solo leen)", () => {
  it("el ejecutivo y el externo editan la suya", async () => {
    const { puedeEditarCarteraDe } = await acceso();
    for (const rol of ["EJECUTIVO", "EXTERNO"]) expect(puedeEditarCarteraDe({ id: YO, rol }, YO), rol).toBe(true);
  });

  it("nadie edita la cartera de otro, ni el gerente ni el director de su cadena", async () => {
    const { puedeEditarCarteraDe } = await acceso();
    for (const rol of ["EJECUTIVO", "EXTERNO", "GERENTE", "DIRECTOR_REGIONAL"]) expect(puedeEditarCarteraDe({ id: YO, rol }, SUBORDINADO), rol).toBe(false);
  });
});

// Decisión e (aprobada el 16/12/2026): «Gerente y director pueden leer los
// clientes de sus ejecutivos según la cadena de mando (decisión d), pero no
// pueden crear, editar ni eliminar clientes propios.» Las dos cosas, por separado.

describe("GERENTE y DIRECTOR_REGIONAL: sí leen los clientes de sus ejecutivos según la cadena de mando", () => {
  it("el gerente y el director ven la cartera de quien está en su cadena de mando", async () => {
    const { puedeVerCarteraDe } = await acceso();
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) {
      expect(puedeVerCarteraDe({ id: YO, rol }, SUBORDINADO, [SUBORDINADO, SUBORDINADO_2]), rol).toBe(true);
      expect(puedeVerCarteraDe({ id: YO, rol }, SUBORDINADO_2, [SUBORDINADO, SUBORDINADO_2]), rol).toBe(true);
    }
  });

  it("el gerente y el director no ven la de alguien fuera de su cadena (el director tampoco por ser de la misma organización)", async () => {
    const { puedeVerCarteraDe } = await acceso();
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) expect(puedeVerCarteraDe({ id: YO, rol }, OTRO, [SUBORDINADO]), rol).toBe(false);
  });
});

describe("GERENTE y DIRECTOR_REGIONAL: no crean, no editan ni eliminan clientes propios", () => {
  it("no crean clientes propios, con o sin la bandera Sistemas", async () => {
    const { puedeCrearCliente } = await acceso();
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) {
      expect(puedeCrearCliente({ rol }), rol).toBe(false);
      expect(puedeCrearCliente({ rol, sistemas: true }), `${rol} con Sistemas`).toBe(false);
    }
  });

  it("no editan clientes propios", async () => {
    const { puedeEditarCarteraDe } = await acceso();
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) expect(puedeEditarCarteraDe({ id: YO, rol }, YO), rol).toBe(false);
  });

  it("no eliminan clientes propios", async () => {
    const { puedeEliminarClienteDe } = await acceso();
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) expect(puedeEliminarClienteDe({ id: YO, rol }, YO), rol).toBe(false);
  });
});
