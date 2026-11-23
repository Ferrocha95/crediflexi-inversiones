import { beforeEach, describe, expect, it, vi } from "vitest";

// Orquestación del alta (R5d-1): guardia de host, usuario activo, y el orden
// validar -> invitar (con el amarre) -> registrar -> deshacer si registrar falla.
// Todo lo externo se simula: no se dispara ninguna invitación real.

const encabezados = vi.hoisted(() => ({ host: "localhost:3000" as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(encabezados.host === null ? {} : { host: encabezados.host }),
}));

const sesion = vi.hoisted(() => ({ usuario: null as null | { id: string } }));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => sesion.usuario }));

vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => ({}) }));

const invit = vi.hoisted(() => ({
  resultado: null as unknown,
  llamadas: [] as unknown[],
  deshacer: null as null | (() => Promise<void>),
}));
vi.mock("../../../src/servidor/supabase/invitaciones", () => ({
  invitar: async (...args: unknown[]) => {
    invit.llamadas.push(args);
    return invit.resultado;
  },
}));

const db = vi.hoisted(() => ({
  validar: { ok: true } as { ok: true } | { ok: false; mensaje: string },
  org: { ok: true, organizacionId: "org-1" } as { ok: true; organizacionId: string } | { ok: false; mensaje: string },
  registrar: { ok: true, usuarioId: "u-nuevo" } as { ok: true; usuarioId: string } | { ok: false; mensaje: string },
  validarLlamadas: [] as unknown[],
  registrarLlamadas: [] as unknown[],
}));
vi.mock("../../../src/servidor/cuentas/consultas", () => ({
  validarAlta: async (_c: unknown, a: unknown) => {
    db.validarLlamadas.push(a);
    return db.validar;
  },
  organizacionDeSucursal: async () => db.org,
  registrarCuenta: async (_c: unknown, a: unknown) => {
    db.registrarLlamadas.push(a);
    return db.registrar;
  },
}));

const { darDeAltaCuenta, MENSAJE_SIN_SESION } = await import("../../../src/servidor/cuentas/alta");

const ENTRADA = { correo: "nueva@rls.test", nombre: "Persona Sintética", rol: "EJECUTIVO", sucursalId: "s-1", jefeId: "g-1", nivel: "N1" };

function deshacerEspia() {
  const espia = vi.fn(async () => {});
  invit.resultado = { ok: true, authId: "auth-9", deshacer: espia };
  return espia;
}

beforeEach(() => {
  encabezados.host = "localhost:3000";
  sesion.usuario = { id: "yo-1" };
  invit.resultado = { ok: true, authId: "auth-9", deshacer: async () => {} };
  invit.llamadas = [];
  db.validar = { ok: true };
  db.org = { ok: true, organizacionId: "org-1" };
  db.registrar = { ok: true, usuarioId: "u-nuevo" };
  db.validarLlamadas = [];
  db.registrarLlamadas = [];
});

describe("darDeAltaCuenta", () => {
  it("valida, invita con el amarre y registra, en ese orden, y devuelve el id nuevo", async () => {
    const r = await darDeAltaCuenta(ENTRADA);

    expect(r).toEqual({ ok: true, usuarioId: "u-nuevo" });
    expect(db.validarLlamadas).toHaveLength(1);
    // El amarre lleva el id de quien administra, la organización de la sucursal y la sucursal.
    expect(invit.llamadas[0]).toEqual(["nueva@rls.test", { invitado_por: "yo-1", organizacion_id: "org-1", sucursal_id: "s-1" }]);
    expect(db.registrarLlamadas).toHaveLength(1);
    expect(db.registrarLlamadas[0]).toMatchObject({ authId: "auth-9", nombre: "Persona Sintética", rol: "EJECUTIVO", sucursalId: "s-1", jefeId: "g-1", nivel: "N1" });
  });

  it("si el host no está autorizado, no toca nada", async () => {
    encabezados.host = "evil.example.com";
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r.ok).toBe(false);
    expect(db.validarLlamadas).toHaveLength(0);
    expect(invit.llamadas).toHaveLength(0);
  });

  it("sin sesión activa, no invita", async () => {
    sesion.usuario = null;
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r).toEqual({ ok: false, mensaje: MENSAJE_SIN_SESION });
    expect(invit.llamadas).toHaveLength(0);
  });

  it("si la validación en seco falla, no invita (no se manda correo)", async () => {
    db.validar = { ok: false, mensaje: "Esa sucursal es de otra organización" };
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r).toEqual({ ok: false, mensaje: "Esa sucursal es de otra organización" });
    expect(invit.llamadas).toHaveLength(0);
    expect(db.registrarLlamadas).toHaveLength(0);
  });

  it("si no se encuentra la organización de la sucursal, no invita", async () => {
    db.org = { ok: false, mensaje: "No se encontró la sucursal del alta" };
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r).toEqual({ ok: false, mensaje: "No se encontró la sucursal del alta" });
    expect(invit.llamadas).toHaveLength(0);
  });

  it("si la invitación falla, no registra ni deshace", async () => {
    invit.resultado = { ok: false, mensaje: "No se pudo enviar la invitación" };
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r).toEqual({ ok: false, mensaje: "No se pudo enviar la invitación" });
    expect(db.registrarLlamadas).toHaveLength(0);
  });

  it("si registrar falla, deshace la invitación y devuelve el error de registrar", async () => {
    const deshacer = deshacerEspia();
    db.registrar = { ok: false, mensaje: "Esta invitación no corresponde a esta alta" };
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r).toEqual({ ok: false, mensaje: "Esta invitación no corresponde a esta alta" });
    expect(deshacer).toHaveBeenCalledTimes(1);
  });

  it("si registrar va bien, no deshace", async () => {
    const deshacer = deshacerEspia();
    const r = await darDeAltaCuenta(ENTRADA);
    expect(r).toEqual({ ok: true, usuarioId: "u-nuevo" });
    expect(deshacer).not.toHaveBeenCalled();
  });
});
