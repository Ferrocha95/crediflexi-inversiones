import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Acceso a las pantallas de datos de la plataforma (commit 6, decisión de
// Fernando del 10/12/2026): solo DIRECTOR_REGIONAL y GERENTE. Nadie más, con o
// sin bandera: la bandera Sistemas NO concede acceso aquí (sigue sirviendo para
// /cuentas). EJECUTIVO, EXTERNO, un rol desconocido o el texto vacío NO las ven.
// La regla es una lista permitida. Se prueba EN EL SERVIDOR (la página misma),
// no solo el menú.

const sim = vi.hoisted(() => ({
  usuario: null as unknown,
  lecturasVigentes: 0,
  lecturasEventos: 0,
}));

vi.mock("../../../src/servidor/sesion", () => ({
  exigirUsuario: async () => sim.usuario,
}));

vi.mock("next/server", () => ({ connection: async () => undefined }));

vi.mock("../../../src/servidor/plataforma/fuente", () => {
  const vacia = { ok: true, origen: "real", aviso: null, corte: "2026-12-10", cortesDistintos: 1, hoy: "2026-12-10", filas: [], descartadas: [] };
  return {
    leerVigentesPlataforma: async () => {
      sim.lecturasVigentes += 1;
      return vacia;
    },
    leerEventosPlataforma: async () => {
      sim.lecturasEventos += 1;
      return vacia;
    },
  };
});

const { puedeVerPlataforma } = await import("../../../src/aplicacion/plataforma/acceso");
const { destinosVisibles } = await import("../../../src/componentes/estructura/navegacion");
const { TEXTOS } = await import("../../../src/servidor/plataforma/mensajes");
const PaginaCartera = (await import("../../../src/app/(app)/cartera/page")).default;
const PaginaEventos = (await import("../../../src/app/(app)/cartera/eventos/page")).default;

const usuario = (rol: string, sistemas: boolean) => ({
  id: "u-1",
  authId: "a-1",
  nombre: "Usuario Sintético",
  rol,
  sucursal: { id: "s-1", nombre: "Sucursal Sintética" },
  sistemas,
});

const PERMITIDOS: [string, boolean][] = [
  ["DIRECTOR_REGIONAL", false],
  ["DIRECTOR_REGIONAL", true],
  ["GERENTE", false],
  ["GERENTE", true],
];

const NEGADOS: [string, boolean][] = [
  ["EJECUTIVO", false],
  ["EJECUTIVO", true], // la bandera Sistemas no concede acceso
  ["EXTERNO", false],
  ["EXTERNO", true], // la bandera Sistemas no concede acceso
  ["ROL_INEXISTENTE", false],
  ["ROL_INEXISTENTE", true],
  ["director_regional", false], // en minúsculas no es el rol
  ["gerente", false],
  ["", false],
  ["", true],
];

beforeEach(() => {
  sim.usuario = null;
  sim.lecturasVigentes = 0;
  sim.lecturasEventos = 0;
});

describe("puedeVerPlataforma: lista permitida", () => {
  it.each(PERMITIDOS)("%s (sistemas: %s) puede ver", (rol, sistemas) => {
    expect(puedeVerPlataforma({ rol, sistemas })).toBe(true);
  });

  it.each(NEGADOS)("%s (sistemas: %s) NO puede ver", (rol, sistemas) => {
    expect(puedeVerPlataforma({ rol, sistemas })).toBe(false);
  });

  it("EJECUTIVO con bandera Sistemas no ve el global; EXTERNO con bandera tampoco", () => {
    expect(puedeVerPlataforma({ rol: "EJECUTIVO", sistemas: true })).toBe(false);
    expect(puedeVerPlataforma({ rol: "EXTERNO", sistemas: true })).toBe(false);
  });

  it("GERENTE ve el global, con o sin bandera", () => {
    expect(puedeVerPlataforma({ rol: "GERENTE", sistemas: false })).toBe(true);
    expect(puedeVerPlataforma({ rol: "GERENTE", sistemas: true })).toBe(true);
  });
});

const PAGINAS = [
  { nombre: "/cartera", Pagina: PaginaCartera, lecturas: () => sim.lecturasVigentes },
  { nombre: "/cartera/eventos", Pagina: PaginaEventos, lecturas: () => sim.lecturasEventos },
];

describe.each(PAGINAS)("$nombre revisa el rol en el servidor", ({ Pagina, lecturas }) => {
  const render = async () => renderToStaticMarkup((await Pagina()) as ReactElement);

  it.each(NEGADOS)("%s (sistemas: %s): «sin permiso», sin leer la plataforma", async (rol, sistemas) => {
    sim.usuario = usuario(rol, sistemas);
    const html = await render();
    expect(html).toContain(TEXTOS.sinPermisoTitulo);
    expect(html).toContain(TEXTOS.sinPermisoDetalle);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("<table");
    expect(lecturas()).toBe(0);
  });

  it.each(PERMITIDOS)("%s (sistemas: %s): lee la plataforma y no dice «sin permiso»", async (rol, sistemas) => {
    sim.usuario = usuario(rol, sistemas);
    const html = await render();
    expect(html).not.toContain(TEXTOS.sinPermisoTitulo);
    expect(html).toContain("Datos de la plataforma al 10/12/2026.");
    expect(lecturas()).toBe(1);
  });
});

describe("menú (solo visual; la prueba importante es la del servidor)", () => {
  it.each(PERMITIDOS)("%s (sistemas: %s) ve Cartera en el menú", (rol, sistemas) => {
    expect(destinosVisibles({ rol, sistemas }).map((d) => d.ruta)).toContain("/cartera");
  });

  it.each(NEGADOS)("%s (sistemas: %s) no ve Cartera en el menú", (rol, sistemas) => {
    expect(destinosVisibles({ rol, sistemas }).map((d) => d.ruta)).not.toContain("/cartera");
  });

  it("para un Director, Cartera conserva su lugar (entre Metas y Biblioteca)", () => {
    const rutas = destinosVisibles({ rol: "DIRECTOR_REGIONAL", sistemas: false }).map((d) => d.ruta);
    expect(rutas.indexOf("/cartera")).toBe(rutas.indexOf("/metas") + 1);
    expect(rutas.indexOf("/biblioteca")).toBe(rutas.indexOf("/cartera") + 1);
  });
});
