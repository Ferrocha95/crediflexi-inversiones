import { beforeEach, describe, expect, it, vi } from "vitest";

// Acción activarCuenta (R5e): guardia de host, valida tipo/token/contraseña,
// verifyOtp para crear la sesión, updateUser para fijar la contraseña y, si todo
// salió bien, redirige al segundo factor (modo registrar automático). Si
// verifyOtp falla, no hay sesión; si updateUser falla, cierra la sesión para no
// dejarla a medias. Todo lo externo se simula.

const estado = vi.hoisted(() => ({
  host: "127.0.0.1:3000" as string | null,
  errorVerify: null as null | { code?: string; status?: number },
  errorUpdate: null as null | { code?: string; status?: number },
  llamadas: [] as string[],
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(estado.host === null ? {} : { host: estado.host }),
}));

vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Error(`REDIRECCION:${destino}`);
  },
}));

vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => ({
    auth: {
      verifyOtp: async (args: unknown) => {
        estado.llamadas.push("verifyOtp");
        return { data: {}, error: estado.errorVerify, _args: args };
      },
      updateUser: async () => {
        estado.llamadas.push("updateUser");
        return { data: {}, error: estado.errorUpdate };
      },
      signOut: async () => {
        estado.llamadas.push("signOut");
        return { error: null };
      },
    },
  }),
}));

const { activarCuenta } = await import("../../../src/app/acceso/invitacion/acciones");
const { MENSAJES_INVITACION } = await import("../../../src/aplicacion/acceso/invitacion");
const { MENSAJE_HOST_NO_AUTORIZADO } = await import("../../../src/servidor/guardiaHost");

const TOKEN = "pkce_7f3c9a2b1d4e5f60718293a4b5c6d7e8";
const CONTRASENA = "Sintetica123Prueba";

function formulario(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}
const DATOS = { token_hash: TOKEN, type: "invite", contrasena: CONTRASENA, confirmacion: CONTRASENA };

beforeEach(() => {
  estado.host = "127.0.0.1:3000";
  estado.errorVerify = null;
  estado.errorUpdate = null;
  estado.llamadas = [];
});

describe("activarCuenta", () => {
  it("con Host no permitido no verifica nada", async () => {
    estado.host = "ejemplo.com";
    const r = await activarCuenta({ error: null }, formulario(DATOS));
    expect(r.error).toBe(MENSAJE_HOST_NO_AUTORIZADO);
    expect(estado.llamadas).toEqual([]);
  });

  it("con type que no es invite no verifica nada: enlace inválido (estado terminal)", async () => {
    const r = await activarCuenta({ error: null }, formulario({ ...DATOS, type: "recovery" }));
    expect(r).toEqual({ error: MENSAJES_INVITACION.enlaceInvalido, terminal: true });
    expect(estado.llamadas).toEqual([]);
  });

  it("con token_hash de forma inválida no verifica nada: enlace inválido (estado terminal)", async () => {
    const r = await activarCuenta({ error: null }, formulario({ ...DATOS, token_hash: "corto" }));
    expect(r).toEqual({ error: MENSAJES_INVITACION.enlaceInvalido, terminal: true });
    expect(estado.llamadas).toEqual([]);
  });

  it("con contraseña inválida no verifica nada, y NO es terminal (se puede corregir)", async () => {
    const r = await activarCuenta({ error: null }, formulario({ ...DATOS, contrasena: "corta", confirmacion: "corta" }));
    expect(r.error).toBe(MENSAJES_INVITACION.contrasenaCorta);
    expect(r.terminal).toBeFalsy();
    expect(estado.llamadas).toEqual([]);
  });

  it("si las dos contraseñas no coinciden no verifica nada ni crea sesión: lo dice", async () => {
    const r = await activarCuenta({ error: null }, formulario({ ...DATOS, confirmacion: "Otra123Distinta456" }));
    expect(r.error).toBe(MENSAJES_INVITACION.noCoinciden);
    expect(estado.llamadas).toEqual([]);
  });

  it("feliz: verifica, fija la contraseña y redirige al segundo factor (en ese orden)", async () => {
    await expect(activarCuenta({ error: null }, formulario(DATOS))).rejects.toThrow("REDIRECCION:/acceso/segundo-factor");
    expect(estado.llamadas).toEqual(["verifyOtp", "updateUser"]);
  });

  it("si verifyOtp falla, no fija contraseña ni cierra sesión (no hubo sesión): enlace vencido (terminal)", async () => {
    estado.errorVerify = { code: "otp_expired", status: 403 };
    const r = await activarCuenta({ error: null }, formulario(DATOS));
    expect(r).toEqual({ error: MENSAJES_INVITACION.enlaceVencido, terminal: true });
    expect(estado.llamadas).toEqual(["verifyOtp"]);
  });

  it("si verifyOtp falla por servicio caído (sinServicio), NO es terminal: se puede reintentar con el mismo enlace", async () => {
    estado.errorVerify = { status: 503 };
    const r = await activarCuenta({ error: null }, formulario(DATOS));
    expect(r.error).toBe(MENSAJES_INVITACION.sinServicio);
    expect(r.terminal).toBeFalsy();
    expect(estado.llamadas).toEqual(["verifyOtp"]);
  });

  it("si updateUser falla, cierra la sesión y no redirige (no deja sesión a medias); NO es terminal", async () => {
    estado.errorUpdate = { status: 400 };
    const r = await activarCuenta({ error: null }, formulario(DATOS));
    expect(r.error).toBe(MENSAJES_INVITACION.noSePudo);
    expect(r.terminal).toBeFalsy();
    expect(estado.llamadas).toEqual(["verifyOtp", "updateUser", "signOut"]);
  });

  it("si updateUser rechaza por contraseña débil, lo dice y cierra la sesión", async () => {
    estado.errorUpdate = { code: "weak_password", status: 422 };
    const r = await activarCuenta({ error: null }, formulario(DATOS));
    expect(r.error).toBe(MENSAJES_INVITACION.contrasenaDebil);
    expect(estado.llamadas).toContain("signOut");
  });
});
