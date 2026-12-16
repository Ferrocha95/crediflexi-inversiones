import { beforeEach, describe, expect, it, vi } from "vitest";

// Rebanada 3: la acción que envía el plan y la proyección desde el Envío del
// viernes (src/app/(app)/plan-semanal/acciones.ts). Pregunta 1: un solo botón,
// que envía lo que siga en borrador; si falla uno, dice cuál y el otro queda
// enviado. La base (enviar_proyeccion / enviar_plan) revisa segundo factor,
// dueño, borrador y semana: aquí se prueba lo que la app valida ANTES y cómo
// traduce lo que responde la base. Datos sintéticos.

const encabezados = vi.hoisted(() => ({ host: "localhost:3000" as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(encabezados.host === null ? {} : { host: encabezados.host }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const sesion = vi.hoisted(() => ({ activo: true }));
vi.mock("../../../src/servidor/sesion", () => ({
  usuarioActual: async () =>
    sesion.activo
      ? { id: "u-1", authId: "a-1", nombre: "Ejecutivo Sintético", rol: "EJECUTIVO", sucursal: { id: "s-1", nombre: "Sucursal Sintética" }, sistemas: false }
      : null,
}));

type ErrorBase = { code: string; message: string } | null;
const base = vi.hoisted(() => ({
  llamadas: [] as { fn: string; args: unknown }[],
  errores: {} as Record<string, { code: string; message: string } | null>,
}));
vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => ({
    rpc: async (fn: string, args: unknown) => {
      base.llamadas.push({ fn, args });
      return { data: null, error: base.errores[fn] ?? null };
    },
  }),
}));

import { enviarPlanYProyeccion } from "../../../src/app/(app)/plan-semanal/acciones";
import { MENSAJES_ENVIO_PLAN, mensajeDeErrorEnvio } from "../../../src/aplicacion/envio/planYProyeccion";
import { MENSAJES_PLAN } from "../../../src/aplicacion/planSemanal/plan";
import { MENSAJE_SESION_EXPIRADA } from "../../../src/componentes/acceso/textos";
import { MENSAJE_HOST_NO_AUTORIZADO } from "../../../src/servidor/guardiaHost";

const PLAN = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e51";
const PROY = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e52";

beforeEach(() => {
  encabezados.host = "localhost:3000";
  sesion.activo = true;
  base.llamadas = [];
  base.errores = {};
});

describe("enviarPlanYProyeccion: guardias", () => {
  it("con un Host que no es local responde el mensaje del guardia sin tocar la base", async () => {
    encabezados.host = "crediflexi.example";
    expect(await enviarPlanYProyeccion({ plan: PLAN, proyeccion: PROY })).toMatchObject({ ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO });
    expect(base.llamadas).toEqual([]);
  });

  it("sin usuario activo responde que la sesión expiró", async () => {
    sesion.activo = false;
    expect(await enviarPlanYProyeccion({ plan: PLAN, proyeccion: PROY })).toMatchObject({ ok: false, mensaje: MENSAJE_SESION_EXPIRADA });
    expect(base.llamadas).toEqual([]);
  });
});

describe("enviarPlanYProyeccion: forma antes de la base", () => {
  it.each([
    ["no es un objeto", "texto"],
    ["sin nada que enviar", { plan: null, proyeccion: null }],
    ["un id que no es UUID", { plan: "no-es-uuid", proyeccion: null }],
    ["un campo de más (no se envía a nombre de otro)", { plan: PLAN, proyeccion: PROY, ejecutivo_id: PLAN }],
    ["sin el campo proyeccion", { plan: PLAN }],
  ])("rechaza %s sin tocar la base", async (_caso, entrada) => {
    expect(await enviarPlanYProyeccion(entrada)).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.formaInvalida });
    expect(base.llamadas).toEqual([]);
  });
});

describe("enviarPlanYProyeccion: llamadas a la base", () => {
  it("envía la proyección y luego el plan, con las funciones que ya existen", async () => {
    expect(await enviarPlanYProyeccion({ plan: PLAN, proyeccion: PROY })).toEqual({ ok: true, enviados: ["proyeccion", "plan"] });
    expect(base.llamadas).toEqual([
      { fn: "enviar_proyeccion", args: { p_version: PROY } },
      { fn: "enviar_plan", args: { p_version: PLAN } },
    ]);
  });

  it("solo envía lo que llega (el plan ya se había enviado)", async () => {
    expect(await enviarPlanYProyeccion({ plan: null, proyeccion: PROY })).toEqual({ ok: true, enviados: ["proyeccion"] });
    expect(base.llamadas.map((l) => l.fn)).toEqual(["enviar_proyeccion"]);
  });

  it("si falla el plan, la proyección queda enviada y el mensaje dice que faltó el plan", async () => {
    base.errores.enviar_plan = { code: "23514", message: "plan_semana_fuera_del_plan: solo se envía el plan de la semana del plan." };
    const r = await enviarPlanYProyeccion({ plan: PLAN, proyeccion: PROY });
    expect(r).toEqual({ ok: false, enviados: ["proyeccion"], fallo: "plan", mensaje: MENSAJES_ENVIO_PLAN.planSemanaVencida });
  });

  it("si falla la proyección, no intenta el plan (nada queda a medias del lado del plan)", async () => {
    base.errores.enviar_proyeccion = { code: "42501", message: "Para enviar la proyección hace falta una sesión con segundo factor." };
    const r = await enviarPlanYProyeccion({ plan: PLAN, proyeccion: PROY });
    expect(r).toEqual({ ok: false, enviados: [], fallo: "proyeccion", mensaje: MENSAJES_ENVIO_PLAN.segundoFactor });
    expect(base.llamadas.map((l) => l.fn)).toEqual(["enviar_proyeccion"]);
  });
});

describe("mensajeDeErrorEnvio: nunca el texto de la base", () => {
  const casos: [string, "plan" | "proyeccion", ErrorBase, string][] = [
    ["plan ya enviado", "plan", { code: "23514", message: "plan_version_enviada: esta versión ya se envió y no se puede cambiar." }, MENSAJES_ENVIO_PLAN.planYaEnviado],
    ["proyección ya enviada", "proyeccion", { code: "23514", message: "proyeccion_version_enviada: esta versión ya se envió y no se puede cambiar." }, MENSAJES_ENVIO_PLAN.proyeccionYaEnviada],
    ["plan de otra semana (pregunta 11)", "plan", { code: "23514", message: "plan_semana_fuera_del_plan: solo se envía el plan de la semana del plan." }, MENSAJES_ENVIO_PLAN.planSemanaVencida],
    ["proyección de otra semana (pregunta 11)", "proyeccion", { code: "23514", message: "proyeccion_semana_fuera_del_plan: solo se envía la proyección de la semana del plan." }, MENSAJES_ENVIO_PLAN.proyeccionSemanaVencida],
    ["sin segundo factor", "plan", { code: "42501", message: "Para enviar el plan hace falta una sesión con segundo factor." }, MENSAJES_ENVIO_PLAN.segundoFactor],
    ["no es el dueño", "plan", { code: "42501", message: "Solo el dueño puede enviar su plan." }, MENSAJES_ENVIO_PLAN.soloElDueno],
    ["otro error", "proyeccion", { code: "XX000", message: "algo interno" }, MENSAJES_ENVIO_PLAN.errorBase],
  ];

  it.each(casos)("%s", (_caso, cual, error, esperado) => {
    expect(mensajeDeErrorEnvio(cual, error ?? {})).toBe(esperado);
  });

  it("el mensaje de la semana vencida dice que ya no se puede enviar", () => {
    expect(MENSAJES_ENVIO_PLAN.planSemanaVencida).toMatch(/semana pasada/);
    expect(MENSAJES_ENVIO_PLAN.planSemanaVencida).toMatch(/ya no se puede enviar/);
  });
});

// Decisión 3 de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md §15):
// si alguien que no es ejecutivo intenta enviar (la base responde 42501 «Solo un
// ejecutivo envía…», migración 20261215120000_solo_ejecutivos_envian.sql), la
// app muestra un mensaje claro, no el genérico.
describe("mensajeDeErrorEnvio: enviar sin ser ejecutivo (decisión 3)", () => {
  const CLARO = "Solo un ejecutivo envía su plan y su proyección. Si eres gerente o director, revisa los de tu equipo: cada ejecutivo envía los suyos.";

  it.each([
    ["plan", "Solo un ejecutivo envía su plan semanal."],
    ["proyeccion", "Solo un ejecutivo envía su proyección."],
  ] as const)("%s: el 42501 de «Solo un ejecutivo…» da el mensaje claro", (cual, texto) => {
    expect(mensajeDeErrorEnvio(cual, { code: "42501", message: texto })).toBe(CLARO);
  });

  it("(no regresión) «Solo el dueño…» sigue dando su propio mensaje", () => {
    expect(mensajeDeErrorEnvio("plan", { code: "42501", message: "Solo el dueño puede enviar su plan." })).toBe(MENSAJES_ENVIO_PLAN.soloElDueno);
  });
});
