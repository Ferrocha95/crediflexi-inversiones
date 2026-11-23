import { beforeEach, describe, expect, it, vi } from "vitest";

// cancelarInvitacion (R5d-2): guardia de host, usuario activo, lee el amarre de
// la invitación (cliente de administrador), pregunta a la base si quien llama
// puede cancelarla (regla A∪B) y, si sí, borra la cuenta con el borrado guardado.
// Todo lo externo se simula.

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
  revisar: { ok: true, alta: { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" } } as
    | { ok: true; alta: { invitado_por: string; organizacion_id: string; sucursal_id: string } }
    | { ok: false },
  borrados: [] as string[],
}));
vi.mock("../../../src/servidor/supabase/invitaciones", () => ({
  revisarInvitacionPendiente: async () => invit.revisar,
  borrarInvitacion: async (authId: string) => {
    invit.borrados.push(authId);
  },
}));

const { cancelarInvitacion, MENSAJE_NO_PENDIENTE, MENSAJE_SIN_PERMISO_CANCELAR } = await import(
  "../../../src/servidor/cuentas/cancelar"
);

beforeEach(() => {
  encabezados.host = "localhost:3000";
  sesion.usuario = { id: "yo-1" };
  rpc.resultado = { data: true, error: null };
  rpc.llamadas = [];
  invit.revisar = { ok: true, alta: { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" } };
  invit.borrados = [];
});

describe("cancelarInvitacion", () => {
  it("si puede (base dice true), borra la cuenta y confirma", async () => {
    const r = await cancelarInvitacion("auth-9");
    expect(r).toEqual({ ok: true });
    expect(rpc.llamadas[0]).toEqual(["puede_cancelar_invitacion", { p_organizacion: "o-1", p_invitado_por: "u-1" }]);
    expect(invit.borrados).toEqual(["auth-9"]);
  });

  it("si el host no está autorizado, no borra", async () => {
    encabezados.host = "evil.example.com";
    const r = await cancelarInvitacion("auth-9");
    expect(r.ok).toBe(false);
    expect(invit.borrados).toEqual([]);
  });

  it("sin sesión activa, no borra", async () => {
    sesion.usuario = null;
    const r = await cancelarInvitacion("auth-9");
    expect(r.ok).toBe(false);
    expect(invit.borrados).toEqual([]);
  });

  it("si no hay invitación pendiente, no pregunta ni borra", async () => {
    invit.revisar = { ok: false };
    const r = await cancelarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: MENSAJE_NO_PENDIENTE });
    expect(rpc.llamadas).toHaveLength(0);
    expect(invit.borrados).toEqual([]);
  });

  it("si la base dice que no puede, no borra", async () => {
    rpc.resultado = { data: false, error: null };
    const r = await cancelarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: MENSAJE_SIN_PERMISO_CANCELAR });
    expect(invit.borrados).toEqual([]);
  });

  it("si la autorización da error, lo surte y no borra", async () => {
    rpc.resultado = { data: null, error: { message: "Necesitas tu segundo factor" } };
    const r = await cancelarInvitacion("auth-9");
    expect(r).toEqual({ ok: false, mensaje: "Necesitas tu segundo factor" });
    expect(invit.borrados).toEqual([]);
  });
});
