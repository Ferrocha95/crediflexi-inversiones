import Decimal from "decimal.js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Vista de equipo, tramo T3 (C:\dev\informes\vista_equipo_plan.md, prueba 7,
 * U-P2 y U-P3): la sección «Tu equipo esta semana» de Inicio. Se ejecuta la
 * página real (src/app/(app)/page.tsx) con el servidor simulado y el componente
 * real, y se revisa el HTML. Decisiones de Fernando (14/12/2026):
 * - alcance (a): cadena de mando por jefe_id, aunque el ejecutivo esté en otra
 *   sucursal; sin migración;
 * - A2: última versión enviada; A3: el director ve sucursal arriba y gerente
 *   debajo, con «Sin gerente asignado» al final de la sucursal; A4: en Inicio;
 *   A5: compacta, con el desglose plegable; A6: sin enlace para editar;
 * - EJECUTIVO y EXTERNO: sin sección y sin ninguna lectura del equipo;
 * - si una lectura falla, el mensaje fijo de la app, nunca el de la base.
 * Todo sintético.
 */

const s = vi.hoisted(() => ({
  rol: "GERENTE" as string,
  yo: "g1",
  personas: [] as unknown[],
  falla: { equipo: false, plan: false, proyeccion: false },
  llamadasEquipo: [] as { cliente: unknown; yo: { id: string; rol: string } }[],
  llamadasPlan: [] as { cliente: unknown; ids: readonly string[]; lunes: string }[],
  llamadasProyeccion: [] as { cliente: unknown; ids: readonly string[]; lunes: string }[],
  planes: new Map<string, unknown[]>(),
  proyecciones: new Map<string, unknown[]>(),
  admin: 0,
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

const LUNES_ACTUAL = "2026-12-14";
const TEXTO_BASE = 'relation "usuarios" does not exist (detalle interno de la base)';
const MENSAJE_EQUIPO = "No se pudo leer tu equipo. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
const MENSAJE_PLAN = "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
const MENSAJE_PROYECCION = "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("../../../src/servidor/sesion", () => ({
  exigirUsuario: async () => ({ id: s.yo, authId: "a-1", nombre: "Usuaria Sintética", rol: s.rol, sucursal: { id: "suc-a1", nombre: "Sucursal Norte" }, sistemas: false }),
}));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => s.CLIENTE_SESION }));
vi.mock("../../../src/servidor/supabase/administrador", () => ({
  crearClienteAdministrador: () => {
    s.admin++;
    throw new Error("Inicio no debe usar la llave de administrador");
  },
}));
vi.mock("../../../src/servidor/parametros", () => ({
  leerParametrosPipeline: async () => ({ ok: true, valor: { diasAvisoSeguimiento: 60 } }),
}));
vi.mock("../../../src/servidor/pipeline/consultas", () => ({
  listarProspectos: async () => [],
  MENSAJE_ERROR_LECTURA_PIPELINE: "No se pudo leer el pipeline (prueba).",
}));
// Las lecturas propias (rebanada 5) no son el tema aquí: sin versiones.
vi.mock("../../../src/servidor/planSemanal/plan", () => ({
  MENSAJE_ERROR_LECTURA_PLAN: "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
  leerVersionesPlan: async () => [],
}));
vi.mock("../../../src/servidor/planSemanal/proyeccion", () => ({
  MENSAJE_ERROR_LECTURA_PROYECCION: "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
  leerVersiones: async () => [],
}));
vi.mock("../../../src/servidor/inicio/equipo", () => ({
  listarEquipoVisible: async (cliente: unknown, yo: { id: string; rol: string }) => {
    s.llamadasEquipo.push({ cliente, yo });
    if (s.falla.equipo) throw new Error(TEXTO_BASE);
    return s.personas;
  },
}));
vi.mock("../../../src/servidor/inicio/semanaEquipo", () => ({
  leerPlanesDelEquipo: async (cliente: unknown, ids: readonly string[], lunes: string) => {
    s.llamadasPlan.push({ cliente, ids, lunes });
    if (s.falla.plan) throw new Error(MENSAJE_PLAN);
    return s.planes;
  },
  leerProyeccionesDelEquipo: async (cliente: unknown, ids: readonly string[], lunes: string) => {
    s.llamadasProyeccion.push({ cliente, ids, lunes });
    if (s.falla.proyeccion) throw new Error(MENSAJE_PROYECCION);
    return s.proyecciones;
  },
}));

const { default: Home } = await import("../../../src/app/(app)/page");

const MIERCOLES = new Date("2026-12-16T18:00:00Z"); // 12:00 en la Ciudad de México

const NORTE = { sucursalId: "suc-a1", sucursalNombre: "Sucursal Norte" };
const SUR = { sucursalId: "suc-a2", sucursalNombre: "Sucursal Sur" };
const persona = (id: string, nombre: string, rol: string, jefeId: string | null, sucursal: typeof NORTE, activo = true) => ({
  id,
  nombre,
  rol,
  activo,
  jefeId,
  organizacionId: "org-a",
  sistemas: false,
  ...sucursal,
});
// D1 -> G1 (Norte) -> E1 (Norte) y E6 (Sur); D1 -> G2 (Sur) -> E3; D1 -> E7 (Sur, sin gerente).
const PERSONAS = [
  persona("d1", "Dora Directora", "DIRECTOR_REGIONAL", null, NORTE),
  persona("g1", "Gerente Uno", "GERENTE", "d1", NORTE),
  persona("g2", "Gerente Dos", "GERENTE", "d1", SUR),
  persona("e1", "Ana Alfa", "EJECUTIVO", "g1", NORTE),
  persona("e6", "Fer Foxtrot", "EJECUTIVO", "g1", SUR),
  persona("e3", "Carla Charlie", "EJECUTIVO", "g2", SUR),
  persona("e7", "Gil Golf", "EJECUTIVO", "d1", SUR),
];

const bloque = (fecha: string, hora: string, donde: string, que: string) => ({ id: `b-${fecha}-${hora}`, fecha, hora, donde, que });
const fila = (prospectoId: string, inversionista: string, cantidad: string) => ({
  id: `f-${prospectoId}`,
  prospectoId,
  inversionista,
  fecha: "2026-12-15",
  cantidad: new Decimal(cantidad),
  cierre: new Decimal("50"),
  prospectoArchivado: false,
});

async function abrirInicio() {
  vi.setSystemTime(MIERCOLES);
  return renderToStaticMarkup(await Home());
}

/** El HTML de la sección del equipo (va al final de la página), o "" si no está. */
function seccion(html: string): string {
  const i = html.indexOf('aria-labelledby="titulo-equipo"');
  return i === -1 ? "" : html.slice(i);
}

const antes = (texto: string, a: string, b: string) => {
  const ia = texto.indexOf(a);
  const ib = texto.indexOf(b);
  expect(ia, `«${a}» aparece`).toBeGreaterThanOrEqual(0);
  expect(ib, `«${b}» aparece`).toBeGreaterThanOrEqual(0);
  expect(ia, `«${a}» va antes de «${b}»`).toBeLessThan(ib);
};

/** Cada parte aparece después de la anterior. */
const enOrden = (texto: string, partes: readonly string[]) => {
  let desde = 0;
  for (const parte of partes) {
    const i = texto.indexOf(parte, desde);
    expect(i, `«${parte}» aparece después de la posición ${desde}`).toBeGreaterThanOrEqual(0);
    desde = i + parte.length;
  }
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  s.rol = "GERENTE";
  s.yo = "g1";
  s.personas = PERSONAS;
  s.falla = { equipo: false, plan: false, proyeccion: false };
  s.llamadasEquipo = [];
  s.llamadasPlan = [];
  s.llamadasProyeccion = [];
  s.planes = new Map([["e1", [{ numero: 1, estado: "enviada", bloques: [bloque("2026-12-16", "09:00", "SUCURSAL", "LLAMADAS")] }]]]);
  s.proyecciones = new Map([["e1", [{ numero: 1, estado: "enviada", filas: [fila("p-inv", "Inversionista Alfa", "2500.50")] }]]]);
  s.admin = 0;
});
afterEach(() => vi.useRealTimers());

describe("Inicio, «Tu equipo esta semana»: quién la ve (U-P2)", () => {
  it.each([
    ["EJECUTIVO", "e1"],
    ["EXTERNO", "x1"],
  ])("%s no ve la sección y no se lee nada del equipo", async (rol, yo) => {
    s.rol = rol;
    s.yo = yo;
    const html = await abrirInicio();
    expect(html).not.toContain("Tu equipo esta semana");
    expect(s.llamadasEquipo).toEqual([]);
    expect(s.llamadasPlan).toEqual([]);
    expect(s.llamadasProyeccion).toEqual([]);
  });

  it("GERENTE ve la sección con su cadena de mando (E6 en otra sucursal sí; E3 de otra cadena no), leída con la sesión y la semana actual", async () => {
    const html = await abrirInicio();
    const sec = seccion(html);
    expect(sec).toContain("Tu equipo esta semana");
    antes(sec, "Ana Alfa", "Fer Foxtrot");
    expect(sec).not.toContain("Carla Charlie");
    expect(sec).not.toContain("Gil Golf");
    expect(s.llamadasEquipo).toEqual([{ cliente: s.CLIENTE_SESION, yo: expect.objectContaining({ id: "g1", rol: "GERENTE" }) }]);
    expect(s.llamadasPlan).toEqual([{ cliente: s.CLIENTE_SESION, ids: ["e1", "e6"], lunes: LUNES_ACTUAL }]);
    expect(s.llamadasProyeccion).toEqual([{ cliente: s.CLIENTE_SESION, ids: ["e1", "e6"], lunes: LUNES_ACTUAL }]);
    expect(s.admin).toBe(0);
  });

  it("la sección va después del resumen", async () => {
    const html = await abrirInicio();
    antes(html, 'id="titulo-resumen"', 'id="titulo-equipo"');
  });
});

describe("Inicio, «Tu equipo esta semana»: qué muestra", () => {
  it("por ejecutivo, el plan de hoy y la proyección de la semana, con los textos de las tarjetas propias", async () => {
    const sec = seccion(await abrirInicio());
    expect(sec).toContain("Plan de hoy");
    expect(sec).toContain("Proyección de la semana");
    expect(sec).toContain("09:00");
    expect(sec).toContain("LLAMADAS");
    expect(sec).toContain("$2,500.50");
    // Fer no tiene plan ni proyección enviados.
    expect(sec).toContain("No hay plan enviado para esta semana.");
    expect(sec).toContain("Sin datos: no hay una proyección enviada para esta semana.");
  });

  it("A5: el desglose por inversionista va plegado, con «N inversionistas» como resumen", async () => {
    const sec = seccion(await abrirInicio());
    const detalles = sec.match(/<details[\s\S]*?<\/details>/g) ?? [];
    expect(detalles).toHaveLength(1);
    expect(detalles[0]).toMatch(/<summary[^>]*>[\s\S]*1 inversionista[\s\S]*<\/summary>/);
    expect(detalles[0]).toContain("Inversionista Alfa");
    expect(detalles[0]).not.toMatch(/<details[^>]*\sopen/);
  });

  it("A3: el director ve sucursal arriba y gerente debajo, con «Sin gerente asignado» al final de su sucursal", async () => {
    s.rol = "DIRECTOR_REGIONAL";
    s.yo = "d1";
    const sec = seccion(await abrirInicio());
    // «Gerente Uno» aparece dos veces (Norte y Sur): se busca en secuencia.
    enOrden(sec, [
      "Sucursal Norte",
      "Gerente Uno",
      "Ana Alfa",
      "Sucursal Sur",
      "Gerente Dos",
      "Carla Charlie",
      "Gerente Uno",
      "Fer Foxtrot",
      "Sin gerente asignado",
      "Gil Golf",
    ]);
    expect(sec.split("Sin gerente asignado").length - 1).toBe(1);
    expect(s.llamadasPlan[0]?.ids).toEqual(["e1", "e3", "e6", "e7"]);
  });

  it("los encabezados siguen el orden h2 (sección), h3 (sucursal), h4 (gerente) y h5 (ejecutivo) para el director", async () => {
    s.rol = "DIRECTOR_REGIONAL";
    s.yo = "d1";
    const sec = seccion(await abrirInicio());
    expect(sec).toMatch(/<h3[^>]*>Sucursal Norte<\/h3>/);
    expect(sec).toMatch(/<h4[^>]*>Gerente Uno<\/h4>/);
    expect(sec).toMatch(/<h4[^>]*>Sin gerente asignado<\/h4>/);
    expect(sec).toMatch(/<h5[^>]*>Ana Alfa<\/h5>/);
  });

  it("para el gerente, el nombre del ejecutivo es h3", async () => {
    const sec = seccion(await abrirInicio());
    expect(sec).toMatch(/<h3[^>]*>Ana Alfa<\/h3>/);
  });

  it("sin ejecutivos activos en el equipo, el aviso de equipo vacío", async () => {
    s.personas = PERSONAS.filter((p) => p.rol !== "EJECUTIVO");
    const sec = seccion(await abrirInicio());
    expect(sec).toContain("No hay ejecutivos activos en tu equipo.");
    expect(s.llamadasPlan).toEqual([{ cliente: s.CLIENTE_SESION, ids: [], lunes: LUNES_ACTUAL }]);
  });
});

describe("Inicio, «Tu equipo esta semana»: errores con el mensaje fijo de la app", () => {
  it("si falla la lectura del equipo, la sección muestra el mensaje fijo como alerta y el resto de Inicio sigue", async () => {
    s.falla.equipo = true;
    const html = await abrirInicio();
    const sec = seccion(html);
    expect(sec).toContain(MENSAJE_EQUIPO);
    expect(sec).toContain('role="alert"');
    expect(html).not.toContain("detalle interno de la base");
    expect(html).toContain('id="titulo-resumen"');
  });

  it("si falla la lectura del plan, cada ejecutivo muestra el error del plan y la proyección sigue", async () => {
    s.falla.plan = true;
    const sec = seccion(await abrirInicio());
    expect(sec.split("No se pudo leer el plan de hoy").length - 1).toBe(2);
    expect(sec).toContain(MENSAJE_PLAN);
    expect(sec).toContain("$2,500.50");
  });

  it("si falla la lectura de la proyección, cada ejecutivo muestra el error de la proyección y el plan sigue", async () => {
    s.falla.proyeccion = true;
    const sec = seccion(await abrirInicio());
    expect(sec.split("No se pudo leer la proyección de la semana").length - 1).toBe(2);
    expect(sec).toContain(MENSAJE_PROYECCION);
    expect(sec).toContain("LLAMADAS");
  });
});

describe("Inicio, «Tu equipo esta semana»: solo lectura (U-P3, A6)", () => {
  it("la sección no tiene formularios, botones ni enlaces para editar", async () => {
    const sec = seccion(await abrirInicio());
    expect(sec).not.toBe("");
    expect(sec).not.toMatch(/<form\b/);
    expect(sec).not.toMatch(/<button\b/);
    expect(sec).not.toMatch(/<a\b/);
    expect(sec).not.toContain("/plan-semanal");
  });
});

describe("Inicio, decisión 2 (15/12/2026): gerente y directora sin tarjetas personales de plan y proyección", () => {
  /** El HTML del resumen, sin la sección del equipo (que repite «Plan de hoy» por ejecutivo). */
  function resumen(html: string): string {
    const i = html.indexOf('id="titulo-resumen"');
    const f = html.indexOf('aria-labelledby="titulo-equipo"');
    return i === -1 ? "" : html.slice(i, f === -1 ? undefined : f);
  }

  it.each([
    ["GERENTE", "g1"],
    ["DIRECTOR_REGIONAL", "d1"],
  ])("%s: el resumen no tiene «Plan de hoy» ni «Proyección de la semana» propios", async (rol, yo) => {
    s.rol = rol;
    s.yo = yo;
    const r = resumen(await abrirInicio());
    expect(r).not.toBe("");
    expect(r).not.toContain(">Plan de hoy<");
    expect(r).not.toContain(">Proyección de la semana<");
  });

  it.each([
    ["GERENTE", "g1"],
    ["DIRECTOR_REGIONAL", "d1"],
  ])("%s: ve la sección del equipo con el plan y la proyección de su equipo", async (rol, yo) => {
    s.rol = rol;
    s.yo = yo;
    const sec = seccion(await abrirInicio());
    expect(sec).toContain("Tu equipo esta semana");
    expect(sec).toContain("Ana Alfa");
    expect(sec).toContain("LLAMADAS");
    expect(sec).toContain("$2,500.50");
  });

  it("no regresión: el ejecutivo sigue viendo sus dos tarjetas y no la sección del equipo", async () => {
    s.rol = "EJECUTIVO";
    s.yo = "e1";
    const html = await abrirInicio();
    const r = resumen(html);
    expect(r).toContain(">Plan de hoy<");
    expect(r).toContain(">Proyección de la semana<");
    expect(html).not.toContain("Tu equipo esta semana");
  });
});

describe("Inicio, decisión 3 (15/12/2026): el externo no ve la tarjeta «Envío del viernes»", () => {
  it("EXTERNO: sin la tarjeta", async () => {
    s.rol = "EXTERNO";
    s.yo = "x1";
    expect(await abrirInicio()).not.toContain(">Envío del viernes<");
  });

  it.each([
    ["EJECUTIVO", "e1"],
    ["GERENTE", "g1"],
    ["DIRECTOR_REGIONAL", "d1"],
  ])("no regresión: %s sí la ve", async (rol, yo) => {
    s.rol = rol;
    s.yo = yo;
    expect(await abrirInicio()).toContain(">Envío del viernes<");
  });
});

