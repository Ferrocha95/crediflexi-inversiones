import { beforeEach, describe, expect, it, vi } from "vitest";

// reenviarInvitacion (R5f): guardia de host, usuario activo, lee el amarre y el
// correo de la invitación pendiente, pregunta a la base si quien llama tiene
// autoridad VIGENTE para reenviar (puede_reenviar_invitacion, solo p_organizacion)
// y, si sí, vuelve a invitar (token y correo nuevos, con el mismo amarre). Todo lo
// externo se simula. La autorización va SIEMPRE antes del reenvío.

const encabezados = vi.hoisted(() => ({ host: "localhost:3000" as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(encabezados.host === null ? {} : { host: encabezados.host }),
}));

const sesion = vi.hoisted(() => ({ usuario: null as null | { id: string } }));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => sesion.usuario }));

const rpc = vi.hoisted(() => ({ resultado: { data: true, error: null } as { data: unknown; error: { message: string } | null }, llamadas: [] as unknown[] }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => ({
    rpc: async (nombre: string, args: unknown) => {
      rpc.llamadas.push([nombre, args]);
      return rpc.resultado;
    },
  }),
}));

const invit = vi.hoisted(() => ({
  revisar: { ok: true, alta: { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" }, correo: "nuevo@rls.test" } as
    | { ok: true; alta: { invitado_por: string; organizacion_id: string; sucursal_id: string }; correo: string }
    | { ok: false },
  invitarResultado: { ok: true, authId: "auth-9", deshacer: async () => {} } as
    | { ok: true; authId: string; deshacer: () => Promise<void> }
    | { ok: false; mensaje: string },
  invitarLlamadas: [] as unknown[],
}));
vi.mock("../../../src/servidor/supabase/invitaciones", () => ({
  revisarInvitacionPendiente: async () => invit.revisar,
  invitar: async (correo: string, alta: unknown) => {
    invit.invitarLlamadas.push([correo, alta]);
    return invit.invitarResultado;
  },
}));

const { reenviarInvitacion, MENSAJE_SIN_PERMISO_REENVIAR } = await import("../../../src/servidor/cuentas/reenviar");
const { MENSAJE_NO_PENDIENTE } = await import("../../../src/servidor/cuentas/cancelar");

beforeEach(() => {
  encabezados.host = "localhost:3000";
  sesion.usuario = { id: "yo-1" };
  rpc.resultado = { data: true, error: null };
  rpc.llamadas = [];
  invit.revisar = { ok: true, alta: { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" }, correo: "nuevo@rls.test" };
  invit.invitarResultado = { ok: true, authId: "auth-9", deshacer: async () => {} };
  invit.invitarLlamadas = [];
});

describe("reenviarInvitacion", () => {
  it("si puede (base dice true), reenvía con el correo y el mismo amarre", async () => {
    const r = await reenviarInvitacion("auth-9");
    expect(r).toEqual({ ok: true });
    expect(rpc.llamadas[0]).toEqual(["puede_reenviar_invitacion", { p_organizacion: "o-1" }]);
    expect(invit.invitarLlamadas).toEqual([["nuevo@rls.test", { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" }]]);
  });

  it("si el host no está autorizado, no reenvía", async () => {
    encabezados.host = "evil.example.com";
    const r = await reenviarInvitacion("auth-9");
    expect(r.ok).toBe(false);
    expect(invit.invitarLlamadas).toEqual([]);
  });

  it("sin sesión activa, no reenvía", async () => {
    sesion.usuario = null;
    const r = await reenviarInvitacion("auth-9");
    expect(r.ok).toBe(false);
    expect(invit.invitarLlamadas).toEqual([]);
  });

  it("si no hay invitación pendiente, no pregunta ni reenvía", async () => {
    invit.revisar = { ok: false };
    const r = await reenviarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: MENSAJE_NO_PENDIENTE });
    expect(rpc.llamadas).toHaveLength(0);
    expect(invit.invitarLlamadas).toEqual([]);
  });

  it("si la base dice que no puede, no reenvía", async () => {
    rpc.resultado = { data: false, error: null };
    const r = await reenviarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: MENSAJE_SIN_PERMISO_REENVIAR });
    expect(invit.invitarLlamadas).toEqual([]);
  });

  it("si la autorización da error, lo surte y no reenvía", async () => {
    rpc.resultado = { data: null, error: { message: "Necesitas tu segundo factor" } };
    const r = await reenviarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: "Necesitas tu segundo factor" });
    expect(invit.invitarLlamadas).toEqual([]);
  });

  it("si el reenvío falla, propaga el mensaje", async () => {
    invit.invitarResultado = { ok: false, mensaje: "No se pudo enviar la invitación" };
    const r = await reenviarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: "No se pudo enviar la invitación" });
  });
});
