import Decimal from "decimal.js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Cartera propia, tramo 5b (C:\dev\informes\cartera_propia_tramo5b_plan.md §3,
 * V-6 a V-9; U-11 del plan de cartera propia): la tarjeta de vencimientos en
 * la página real de Inicio (src/app/(app)/page.tsx), con el servidor simulado
 * y el componente real. Regla aprobada por Fernando (21/12/2026): EJECUTIVO y
 * EXTERNO leen solo sus clientes; GERENTE y DIRECTOR_REGIONAL, su cadena (los
 * ids de listarEquipoVisible), con el nombre del ejecutivo. Siempre con la
 * sesión del usuario, nunca con la llave de administrador. Todo sintético.
 */

const s = vi.hoisted(() => ({
  rol: "EJECUTIVO" as string,
  yo: "e1",
  personas: [] as unknown[],
  inversiones: [] as unknown[],
  fallaCartera: false,
  llamadasCartera: [] as { cliente: unknown; ids: readonly string[] }[],
  admin: 0,
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

const TEXTO_BASE = 'relation "cartera_clientes" does not exist (detalle interno de la base)';
const MENSAJE_CARTERA = "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";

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
  leerParametrosCartera: async () => ({ ok: true, valor: { cortesVencimientoDias: [30, 60, 90] } }),
}));
vi.mock("../../../src/servidor/pipeline/consultas", () => ({
  listarProspectos: async () => [],
  MENSAJE_ERROR_LECTURA_PIPELINE: "No se pudo leer el pipeline (prueba).",
}));
vi.mock("../../../src/servidor/planSemanal/plan", () => ({
  MENSAJE_ERROR_LECTURA_PLAN: "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
  leerVersionesPlan: async () => [],
}));
vi.mock("../../../src/servidor/planSemanal/proyeccion", () => ({
  MENSAJE_ERROR_LECTURA_PROYECCION: "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
  leerVersiones: async () => [],
}));
vi.mock("../../../src/servidor/inicio/equipo", () => ({
  listarEquipoVisible: async () => s.personas,
}));
vi.mock("../../../src/servidor/inicio/semanaEquipo", () => ({
  leerPlanesDelEquipo: async () => new Map(),
  leerProyeccionesDelEquipo: async () => new Map(),
}));
vi.mock("../../../src/servidor/carteraPropia/lecturas", () => ({
  MENSAJE_ERROR_LECTURA_CARTERA: MENSAJE_CARTERA,
  listarInversionesVigentes: async (cliente: unknown, ids: readonly string[]) => {
    s.llamadasCartera.push({ cliente, ids: [...ids] });
    if (s.fallaCartera) throw new Error(TEXTO_BASE);
    return (s.inversiones as { ejecutivoId: string }[]).filter((i) => ids.includes(i.ejecutivoId));
  },
}));

const { default: Home } = await import("../../../src/app/(app)/page");

const LUNES = new Date("2026-12-21T18:00:00Z"); // 12:00 en la Ciudad de México

const persona = (id: string, nombre: string, rol: string, jefeId: string | null) => ({
  id,
  nombre,
  rol,
  activo: true,
  jefeId,
  organizacionId: "org-a",
  sistemas: false,
  sucursalId: "suc-a1",
  sucursalNombre: "Sucursal Norte",
});
// G1 -> E1 y X1 (externo).
const PERSONAS = [persona("g1", "Gerente Uno", "GERENTE", null), persona("e1", "Ana Alfa", "EJECUTIVO", "g1"), persona("x1", "Beto Externo", "EXTERNO", "g1")];

const inv = (id: string, ejecutivoId: string, fechaVencimiento: string, monto: string) => ({
  id,
  clienteId: `c-${id}`,
  cliente: `Cliente Sintético ${id}`,
  ejecutivoId,
  monto: new Decimal(monto),
  fechaVencimiento,
  archivada: false,
  clienteArchivado: false,
});

async function abrirInicio() {
  vi.setSystemTime(LUNES);
  return renderToStaticMarkup(await Home());
}

/** HTML de la tarjeta de vencimientos (hasta la siguiente tarjeta), o "" si no está. */
function tarjeta(html: string): string {
  const i = html.indexOf("Vencimientos");
  if (i === -1) return "";
  const fin = html.indexOf("<section", i);
  return html.slice(i, fin === -1 ? undefined : fin);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  s.rol = "EJECUTIVO";
  s.yo = "e1";
  s.personas = PERSONAS;
  s.inversiones = [inv("propia", "e1", "2026-12-28", "25000"), inv("del-externo", "x1", "2026-12-30", "2000"), inv("lejana", "e1", "2027-05-01", "9")];
  s.fallaCartera = false;
  s.llamadasCartera = [];
  s.admin = 0;
});
afterEach(() => vi.useRealTimers());

describe("Inicio, tarjeta de vencimientos (tramo 5b)", () => {
  it("V-6 (U-11): el EJECUTIVO ve sus vencimientos de los próximos 30 días; ya no dice Próximamente", async () => {
    const t = tarjeta(await abrirInicio());
    expect(t).toContain("Vencimientos de los próximos 30 días");
    expect(t).not.toContain("Próximamente");
    expect(t).toContain("Cliente Sintético propia");
    expect(t).toContain("$25,000.00");
    expect(t).not.toContain("Cliente Sintético lejana");
    expect(t).not.toContain("Cliente Sintético del-externo");
    expect(s.llamadasCartera).toEqual([{ cliente: s.CLIENTE_SESION, ids: ["e1"] }]);
  });

  it("V-7: el GERENTE pide solo los ids de su equipo con cartera y ve el nombre del ejecutivo", async () => {
    s.rol = "GERENTE";
    s.yo = "g1";
    const t = tarjeta(await abrirInicio());
    expect(s.llamadasCartera).toHaveLength(1);
    expect([...s.llamadasCartera[0].ids].sort()).toEqual(["e1", "x1"]);
    expect(t).toContain("Cliente Sintético propia");
    expect(t).toContain("Ana Alfa");
    expect(t).toContain("Cliente Sintético del-externo");
    expect(t).toContain("Beto Externo");
  });

  it("V-8: si la lectura falla, el mensaje fijo de la app y nada técnico; el resto de Inicio sigue", async () => {
    s.fallaCartera = true;
    const html = await abrirInicio();
    const t = tarjeta(html);
    expect(t).toContain(MENSAJE_CARTERA);
    expect(html).not.toContain("relation");
    expect(html).not.toContain("detalle interno");
    expect(html).toContain("Pipeline por estatus");
  });

  it("V-9: la lectura usa la sesión del usuario y nunca la llave de administrador", async () => {
    await abrirInicio();
    expect(s.llamadasCartera.length).toBeGreaterThan(0);
    expect(s.llamadasCartera.every((l) => l.cliente === s.CLIENTE_SESION)).toBe(true);
    expect(s.admin).toBe(0);
  });
});
