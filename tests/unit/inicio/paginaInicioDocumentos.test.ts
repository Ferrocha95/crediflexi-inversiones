import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Biblioteca, vigencias (C:\dev\informes\biblioteca_versiones_plan.md §3.1,
 * BV-9): la tarjeta «Documentos por vencer» en la página real de Inicio
 * (src/app/(app)/page.tsx), con el servidor simulado y el componente real.
 * Decisiones del 21/12/2026: las alertas van solo en Inicio (3), para cada
 * usuario y solo de los documentos que puede ver (4); los cortes son el
 * parámetro propio de Biblioteca (5). Siempre con la sesión del usuario, nunca
 * con la llave de administrador. Todo sintético.
 */

const s = vi.hoisted(() => ({
  rol: "EJECUTIVO" as string,
  yo: "e1",
  personas: [] as unknown[],
  documentos: [] as { id: string; nombre: string; fecha_vencimiento: string }[],
  falla: false,
  llamadas: [] as unknown[],
  admin: 0,
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

const TEXTO_BASE = 'relation "biblioteca" does not exist (detalle interno de la base)';
const MENSAJE_DOCUMENTOS = "No se pudieron leer los documentos. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";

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
  leerParametrosBiblioteca: async () => ({ ok: true, valor: { cortesVigenciaDias: [30, 60, 90] } }),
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
  MENSAJE_ERROR_LECTURA_CARTERA: "No se pudieron leer los clientes (prueba).",
  listarInversionesVigentes: async () => [],
}));
// Lectura de los documentos con vigencia: con la sesión del usuario, la RLS ya
// deja solo los que puede ver (decisiones 4 y 12).
vi.mock("../../../src/servidor/biblioteca/vigencias", () => ({
  MENSAJE_ERROR_LECTURA_DOCUMENTOS: MENSAJE_DOCUMENTOS,
  listarDocumentosConVigencia: async (cliente: unknown) => {
    s.llamadas.push(cliente);
    if (s.falla) throw new Error(TEXTO_BASE);
    return s.documentos;
  },
}));

const { default: Home } = await import("../../../src/app/(app)/page");

const LUNES = new Date("2026-12-21T18:00:00Z"); // 12:00 en la Ciudad de México

async function abrirInicio() {
  vi.setSystemTime(LUNES);
  return renderToStaticMarkup(await Home());
}

/** HTML de la tarjeta «Documentos por vencer» (hasta la siguiente tarjeta), o "" si no está. */
function tarjeta(html: string): string {
  const i = html.indexOf("Documentos por vencer");
  if (i === -1) return "";
  const fin = html.indexOf("<section", i);
  return html.slice(i, fin === -1 ? undefined : fin);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  s.rol = "EJECUTIVO";
  s.yo = "e1";
  s.personas = [];
  s.documentos = [
    { id: "d-pronto", nombre: "Manual Sintético Pronto", fecha_vencimiento: "2026-12-31" },
    { id: "d-lejos", nombre: "Manual Sintético Lejos", fecha_vencimiento: "2027-01-30" },
  ];
  s.falla = false;
  s.llamadas = [];
  s.admin = 0;
});
afterEach(() => vi.useRealTimers());

describe("BV-9: Inicio, tarjeta «Documentos por vencer»", () => {
  it("muestra el documento que vence dentro del primer corte (30 días), con enlace, y no el de 40 días; ya no dice Próximamente", async () => {
    const t = tarjeta(await abrirInicio());
    expect(t).toContain("30 días");
    expect(t).not.toContain("Próximamente");
    expect(t).toContain("Manual Sintético Pronto");
    expect(t).toContain("31/12/2026");
    expect(t).toMatch(/href="\/biblioteca[^"]*d-pronto/);
    expect(t).not.toContain("Manual Sintético Lejos");
  });

  it("la lectura usa la sesión del usuario y nunca la llave de administrador", async () => {
    await abrirInicio();
    expect(s.llamadas.length).toBeGreaterThan(0);
    expect(s.llamadas.every((c) => c === s.CLIENTE_SESION)).toBe(true);
    expect(s.admin).toBe(0);
  });

  it("si la lectura falla: el mensaje fijo de la app y nada técnico; el resto de Inicio sigue", async () => {
    s.falla = true;
    const html = await abrirInicio();
    expect(tarjeta(html)).toContain(MENSAJE_DOCUMENTOS);
    expect(html).not.toContain("detalle interno");
    expect(html).toContain("Pipeline por estatus");
  });
});
