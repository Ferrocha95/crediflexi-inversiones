import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Rebanada 1: acciones de servidor de la proyección (src/app/(app)/plan-semanal/acciones.ts).
// Mismo patrón que tests/unit/pipeline/acciones.test.ts: guardia de host, sesión,
// y todo lo que se puede validar sin la base se rechaza antes de llegar a ella.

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

import { borrarFilaProyeccion, crearFilaProyeccion, crearVersionNueva, editarFilaProyeccion } from "../../../src/app/(app)/plan-semanal/acciones";
import { MENSAJES_PROYECCION } from "../../../src/aplicacion/planSemanal/proyeccion";
import { MENSAJE_SESION_EXPIRADA } from "../../../src/componentes/acceso/textos";
import { MENSAJE_HOST_NO_AUTORIZADO } from "../../../src/servidor/guardiaHost";

const ID = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f";
const PROSPECTO = "1c7d8e3f-2a4b-4c6d-9e0f-1b2c3d4e5f60";
// Jueves 10/12/2026: la semana del plan es la del lunes 14 al viernes 18.
const valida = { prospectoId: PROSPECTO, fecha: "2026-12-15", cantidad: "150000.50", cierre: "40" };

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
  crearFila: () => crearFilaProyeccion(valida),
  editarFila: () => editarFilaProyeccion(ID, valida),
  borrarFila: () => borrarFilaProyeccion(ID),
  crearVersionNueva: () => crearVersionNueva(),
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

describe("validación antes de la base", () => {
  it.each([
    ["no es un objeto", "texto"],
    ["con un nombre de inversionista escrito a mano", { ...valida, inversionista: "Nombre Sintético" }],
    ["con un ejecutivo_id (no se escribe a nombre de otro)", { ...valida, ejecutivo_id: ID }],
    ["sin un campo", { prospectoId: PROSPECTO, fecha: "2026-12-15", cantidad: "1" }],
  ])("crear: rechaza la forma %s", async (_caso, entrada) => {
    expect(await crearFilaProyeccion(entrada)).toMatchObject({ ok: false, mensaje: MENSAJES_PROYECCION.formaInvalida });
    expect(base.llamadas).toBe(0);
  });

  it.each([
    ["fecha fuera de la semana del plan (la actual)", { fecha: "2026-12-11" }, "fecha", MENSAJES_PROYECCION.fechaFueraDeSemana],
    ["sábado de la semana del plan", { fecha: "2026-12-19" }, "fecha", MENSAJES_PROYECCION.fechaFueraDeSemana],
    ["% que no es de 10 en 10", { cierre: "35" }, "cierre", MENSAJES_PROYECCION.cierreNoPermitido],
    ["cantidad 0", { cantidad: "0" }, "cantidad", MENSAJES_PROYECCION.cantidadNoPositiva],
  ])("crear: rechaza %s con el error de su campo, sin tocar la base", async (_caso, cambio, campo, mensaje) => {
    const r = await crearFilaProyeccion({ ...valida, ...cambio });
    expect(r.ok).toBe(false);
    expect((r as { errores?: Record<string, string> }).errores?.[campo]).toBe(mensaje);
    expect(base.llamadas).toBe(0);
  });

  it("editar: rechaza los mismos errores de campo sin tocar la base", async () => {
    const r = await editarFilaProyeccion(ID, { ...valida, cierre: "110" });
    expect(r.ok).toBe(false);
    expect((r as { errores?: Record<string, string> }).errores?.cierre).toBe(MENSAJES_PROYECCION.cierreNoPermitido);
    expect(base.llamadas).toBe(0);
  });

  it.each([
    ["editar", () => editarFilaProyeccion("no-es-uuid", valida)],
    ["borrar", () => borrarFilaProyeccion("no-es-uuid")],
  ])("%s: un id que no es UUID se rechaza sin tocar la base", async (_n, llamar) => {
    expect(await llamar()).toMatchObject({ ok: false, mensaje: MENSAJES_PROYECCION.formaInvalida });
    expect(base.llamadas).toBe(0);
  });
});
