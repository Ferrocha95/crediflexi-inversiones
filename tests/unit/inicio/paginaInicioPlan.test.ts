import Decimal from "decimal.js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Rebanada 5, tramo 2b (§11.5 de C:\dev\informes\rebanada5_plan.md): la página
 * de Inicio (src/app/(app)/page.tsx) lee el plan y la proyección de la SEMANA
 * ACTUAL con la sesión del usuario, cada lectura por separado, y pasa a las
 * tarjetas el estado que arma src/aplicacion/inicio/tarjetasPlan.ts. Se
 * ejecuta la página de verdad con el servidor simulado y se capturan los
 * `datos` que reciben las dos tarjetas. Todo sintético.
 */

const s = vi.hoisted(() => ({
  rol: "EJECUTIVO" as string,
  falla: { plan: false, proyeccion: false },
  capturas: {} as Record<string, { llamada: boolean; datos?: unknown }>,
  llamadasPlan: [] as { cliente: unknown; ejecutivoId: string; lunes: string }[],
  llamadasProyeccion: [] as { cliente: unknown; ejecutivoId: string; lunes: string }[],
  admin: 0,
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

const YO = "11111111-1111-4111-8111-111111111111";
// Semana actual del miércoles 16/12/2026; la del envío del viernes (la siguiente) empieza el 21/12.
const LUNES_ACTUAL = "2026-12-14";
const TEXTO_BASE = 'relation "plan_bloques" does not exist (detalle interno de la base)';

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("../../../src/servidor/sesion", () => ({
  exigirUsuario: async () => ({ id: YO, authId: "a-1", nombre: "Usuaria Sintética", rol: s.rol, sucursal: { id: "s-1", nombre: "Sucursal Sintética" }, sistemas: false }),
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

vi.mock("../../../src/servidor/planSemanal/plan", () => ({
  MENSAJE_ERROR_LECTURA_PLAN: "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
  leerVersionesPlan: async (cliente: unknown, ejecutivoId: string, lunes: string) => {
    s.llamadasPlan.push({ cliente, ejecutivoId, lunes });
    if (lunes === LUNES_ACTUAL) {
      if (s.falla.plan) throw new Error(TEXTO_BASE);
      return [{ id: "vp-actual", numero: 1, estado: "enviada", enviadaEn: null, bloques: [bloque("2026-12-16", "09:00", "SUCURSAL", "GESTION CARTERA")] }];
    }
    // Cualquier otra semana (la del envío): datos que NO deben llegar a la tarjeta.
    return [{ id: "vp-otra", numero: 1, estado: "enviada", enviadaEn: null, bloques: [bloque("2026-12-16", "10:00", "OTRA SEMANA", "OTRA SEMANA")] }];
  },
}));
vi.mock("../../../src/servidor/planSemanal/proyeccion", () => ({
  MENSAJE_ERROR_LECTURA_PROYECCION: "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
  leerVersiones: async (cliente: unknown, ejecutivoId: string, lunes: string) => {
    s.llamadasProyeccion.push({ cliente, ejecutivoId, lunes });
    if (lunes === LUNES_ACTUAL) {
      if (s.falla.proyeccion) throw new Error(TEXTO_BASE);
      return [{ id: "vy-actual", numero: 1, estado: "enviada", enviadaEn: null, filas: [fila("p-ana", "Ana Sintética", "1000")] }];
    }
    return [{ id: "vy-otra", numero: 1, estado: "enviada", enviadaEn: null, filas: [fila("p-otra", "Otra Semana Sintética", "999999")] }];
  },
}));

// Las tarjetas reales se cambian por espías que guardan sus `datos`.
vi.mock("../../../src/componentes/inicio/TarjetasResumen", async (original) => {
  const real = await original<Record<string, unknown>>();
  const espia = (nombre: string) => (props: { datos?: unknown }) => {
    s.capturas[nombre] = { llamada: true, datos: props.datos };
    return null;
  };
  return { ...real, TarjetaPlanHoy: espia("plan"), TarjetaProyeccionSemana: espia("proyeccion") };
});

const { default: Home } = await import("../../../src/app/(app)/page");

const MIERCOLES = new Date("2026-12-16T18:00:00Z"); // 12:00 en la Ciudad de México
const SABADO = new Date("2026-12-19T18:00:00Z");

async function abrirInicio(ahora: Date) {
  vi.setSystemTime(ahora);
  return renderToStaticMarkup(await Home());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  s.rol = "EJECUTIVO";
  s.falla = { plan: false, proyeccion: false };
  s.capturas = {};
  s.llamadasPlan = [];
  s.llamadasProyeccion = [];
  s.admin = 0;
});
afterEach(() => vi.useRealTimers());

describe("Inicio: quién recibe las tarjetas de plan y proyección (P7, Q1)", () => {
  it.each(["EJECUTIVO"])("%s recibe el estado de las dos tarjetas, con sus propios datos", async (rol) => {
    s.rol = rol;
    await abrirInicio(MIERCOLES);
    expect(s.capturas.plan?.datos).toMatchObject({ estado: "datos" });
    expect(s.capturas.proyeccion?.datos).toMatchObject({ estado: "datos" });
    expect(s.llamadasPlan.filter((l) => l.lunes === LUNES_ACTUAL).map((l) => l.ejecutivoId)).toEqual([YO]);
    expect(s.llamadasProyeccion.filter((l) => l.lunes === LUNES_ACTUAL).map((l) => l.ejecutivoId)).toEqual([YO]);
  });

  // Decisión 2 (15/12/2026): sin plan propio, sin tarjetas personales; ven la sección de su equipo.
  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s no recibe las tarjetas personales y no se lee su propia semana actual", async (rol) => {
    s.rol = rol;
    await abrirInicio(MIERCOLES);
    expect(s.capturas.plan).toBeUndefined();
    expect(s.capturas.proyeccion).toBeUndefined();
    expect(s.llamadasPlan.filter((l) => l.lunes === LUNES_ACTUAL)).toEqual([]);
    expect(s.llamadasProyeccion.filter((l) => l.lunes === LUNES_ACTUAL)).toEqual([]);
  });

  it("EXTERNO no recibe ninguna de las dos tarjetas y no se lee su semana actual", async () => {
    s.rol = "EXTERNO";
    await abrirInicio(MIERCOLES);
    expect(s.capturas.plan).toBeUndefined();
    expect(s.capturas.proyeccion).toBeUndefined();
    expect(s.llamadasPlan.filter((l) => l.lunes === LUNES_ACTUAL)).toEqual([]);
    expect(s.llamadasProyeccion.filter((l) => l.lunes === LUNES_ACTUAL)).toEqual([]);
  });
});

describe("Inicio: siempre la semana ACTUAL, no la del envío del viernes (P2, Q5)", () => {
  it("entre semana, las tarjetas muestran la semana actual y nada de la siguiente", async () => {
    const html = await abrirInicio(MIERCOLES);
    expect(s.capturas.plan?.datos).toEqual({ estado: "datos", bloques: [{ hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" }] });
    expect(s.capturas.proyeccion?.datos).toMatchObject({
      estado: "datos",
      semana: "Semana del 14/12/2026 al 18/12/2026",
      total: "$1,000.00",
      desglose: [{ inversionista: "Ana Sintética", cantidad: "$1,000.00" }],
    });
    expect(JSON.stringify(s.capturas)).not.toMatch(/OTRA SEMANA|Otra Semana Sintética/);
    expect(html).not.toMatch(/OTRA SEMANA|Otra Semana Sintética/);
  });

  it("en sábado, la semana que acaba de terminar (14 al 18), no la que empieza el lunes", async () => {
    await abrirInicio(SABADO);
    expect(s.capturas.proyeccion?.datos).toMatchObject({ estado: "datos", semana: "Semana del 14/12/2026 al 18/12/2026" });
    expect(s.llamadasProyeccion.some((l) => l.lunes === LUNES_ACTUAL)).toBe(true);
    expect(JSON.stringify(s.capturas)).not.toMatch(/Otra Semana Sintética/);
  });
});

describe("Inicio: lecturas por separado, con la sesión, y errores con el mensaje fijo (P9)", () => {
  it("si falla el plan, su tarjeta recibe el error y la proyección sigue con datos", async () => {
    s.falla.plan = true;
    const html = await abrirInicio(MIERCOLES);
    expect(s.capturas.plan?.datos).toEqual({
      estado: "error",
      mensaje: "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
    });
    expect(s.capturas.proyeccion?.datos).toMatchObject({ estado: "datos", total: "$1,000.00" });
    expect(JSON.stringify(s.capturas)).not.toContain("relation");
    expect(html).not.toContain("relation");
  });

  it("si falla la proyección, su tarjeta recibe el error y el plan sigue con datos", async () => {
    s.falla.proyeccion = true;
    await abrirInicio(MIERCOLES);
    expect(s.capturas.proyeccion?.datos).toEqual({
      estado: "error",
      mensaje: "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.",
    });
    expect(s.capturas.plan?.datos).toMatchObject({ estado: "datos" });
    expect(JSON.stringify(s.capturas)).not.toContain("relation");
  });

  it("las lecturas de la semana actual usan el cliente de la sesión, nunca la llave de administrador", async () => {
    await abrirInicio(MIERCOLES);
    const actuales = [...s.llamadasPlan, ...s.llamadasProyeccion].filter((l) => l.lunes === LUNES_ACTUAL);
    expect(actuales).toHaveLength(2);
    for (const l of actuales) expect(l.cliente).toBe(s.CLIENTE_SESION);
    expect(s.admin).toBe(0);
  });
});
