import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Rebanada 2: acciones de servidor del plan semanal (src/app/(app)/plan-semanal/acciones.ts).
// Mismo patrón que acciones.test.ts (rebanada 1): guardia de host, sesión, y todo
// lo que se puede validar sin la base se rechaza antes de llegar a ella.
// Datos sintéticos.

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

const base = vi.hoisted(() => ({ llamadas: 0 }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => {
    base.llamadas += 1;
    throw new Error("Estas pruebas no deben llegar a la base.");
  },
}));

import {
  borrarBloque,
  copiarSemanaAnterior,
  crearVersionNuevaPlan,
  guardarBloque,
} from "../../../src/app/(app)/plan-semanal/acciones";
import { MENSAJES_PLAN } from "../../../src/aplicacion/planSemanal/plan";
import { MENSAJE_SESION_EXPIRADA } from "../../../src/componentes/acceso/textos";
import { MENSAJE_HOST_NO_AUTORIZADO } from "../../../src/servidor/guardiaHost";

const ID = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f";
// Jueves 10/12/2026: la semana del plan es la del lunes 14 al viernes 18.
const valido = { fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" };

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
});
afterAll(() => vi.useRealTimers());

beforeEach(() => {
  encabezados.host = "localhost:3000";
  sesion.activo = true;
  base.llamadas = 0;
});

const llamadas = {
  guardarBloque: () => guardarBloque(valido),
  borrarBloque: () => borrarBloque(ID),
  copiarSemanaAnterior: () => copiarSemanaAnterior(false),
  crearVersionNuevaPlan: () => crearVersionNuevaPlan(),
};

describe.each(Object.entries(llamadas))("acción %s", (_nombre, llamar) => {
  it("con un Host que no es local responde el mensaje del guardia sin tocar la base", async () => {
    encabezados.host = "crediflexi.example";
    expect(await llamar()).toMatchObject({ ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO });
    expect(base.llamadas).toBe(0);
  });

  it("sin usuario activo responde que la sesión expiró", async () => {
    sesion.activo = false;
    expect(await llamar()).toMatchObject({ ok: false, mensaje: MENSAJE_SESION_EXPIRADA });
    expect(base.llamadas).toBe(0);
  });
});

describe("guardarBloque: validación antes de la base", () => {
  it.each([
    ["no es un objeto", "texto"],
    ["con un ejecutivo_id (no se escribe a nombre de otro)", { ...valido, ejecutivo_id: ID }],
    ["con «listo» (fuera por ahora)", { ...valido, listo: true }],
    ["sin un campo", { fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL" }],
  ])("rechaza la forma %s", async (_caso, entrada) => {
    expect(await guardarBloque(entrada)).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.formaInvalida });
    expect(base.llamadas).toBe(0);
  });

  it.each([
    ["fecha de la semana actual (no la del plan)", { fecha: "2026-12-11" }, "fecha", MENSAJES_PLAN.fechaFueraDeSemana],
    ["sábado de la semana del plan", { fecha: "2026-12-19" }, "fecha", MENSAJES_PLAN.fechaFueraDeSemana],
    ["media hora", { hora: "09:30" }, "hora", MENSAJES_PLAN.horaNoPermitida],
    ["hora fuera de la jornada", { hora: "19:00" }, "hora", MENSAJES_PLAN.horaNoPermitida],
    ["¿DÓNDE? fuera de la lista", { donde: "OFICINA" }, "donde", MENSAJES_PLAN.dondeNoPermitido],
    ["QUÉ con texto libre", { que: "CITA CON PROSPECTO SINTETICO" }, "que", MENSAJES_PLAN.queNoPermitido],
    ["¿DÓNDE? sin QUÉ", { que: "" }, "que", MENSAJES_PLAN.queFalta],
    ["QUÉ sin ¿DÓNDE?", { donde: "" }, "donde", MENSAJES_PLAN.dondeFalta],
  ])("rechaza %s con el error de su campo, sin tocar la base", async (_caso, cambio, campo, mensaje) => {
    const r = await guardarBloque({ ...valido, ...cambio });
    expect(r.ok).toBe(false);
    expect((r as { errores?: Record<string, string> }).errores?.[campo]).toBe(mensaje);
    expect(base.llamadas).toBe(0);
  });

  it("un bloque válido sí pasa la validación y llega a la base", async () => {
    expect(await guardarBloque(valido)).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.errorBase });
    expect(base.llamadas).toBe(1);
  });

  it("un bloque vacío (libre) también es válido y llega a la base", async () => {
    await guardarBloque({ ...valido, donde: "", que: "" });
    expect(base.llamadas).toBe(1);
  });
});

describe("borrarBloque y copiarSemanaAnterior: forma antes de la base", () => {
  it("borrar: un id que no es UUID se rechaza sin tocar la base", async () => {
    expect(await borrarBloque("no-es-uuid")).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.formaInvalida });
    expect(base.llamadas).toBe(0);
  });

  it.each([
    ["texto", "sí"],
    ["número", 1],
    ["nada", undefined],
  ])("copiar: la confirmación debe ser verdadero o falso (%s se rechaza sin tocar la base)", async (_caso, valor) => {
    expect(await copiarSemanaAnterior(valor)).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.formaInvalida });
    expect(base.llamadas).toBe(0);
  });
});
