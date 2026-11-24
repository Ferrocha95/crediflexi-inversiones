import { describe, expect, it } from "vitest";
import {
  MENSAJES_INVITACION,
  mensajeDeErrorInvitacion,
  TIPO_INVITACION,
  tokenHashValido,
  validarContrasena,
  validarContrasenaConfirmada,
} from "../../../src/aplicacion/acceso/invitacion";

// Lógica pura de /acceso/invitacion (R5e): valida la contraseña y el token_hash
// de la URL, y traduce los errores de verifyOtp/updateUser a mensajes claros,
// sin consumir nada ni filtrar detalles internos.

describe("TIPO_INVITACION", () => {
  it("es el tipo de verifyOtp para una invitación", () => {
    expect(TIPO_INVITACION).toBe("invite");
  });
});

describe("validarContrasena", () => {
  it("vacía o no texto pide escribir una contraseña", () => {
    expect(validarContrasena("")).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.faltaContrasena });
    expect(validarContrasena(undefined)).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.faltaContrasena });
    expect(validarContrasena(123)).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.faltaContrasena });
  });

  it("de menos de 12 caracteres la rechaza por corta", () => {
    expect(validarContrasena("Aa1aaaa")).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.contrasenaCorta });
  });

  it.each([
    ["sinmayusculas1234", "sin mayúscula"],
    ["SINMINUSCULAS1234", "sin minúscula"],
    ["SinDigitosNiNada", "sin dígito"],
  ])("sin minúscula, mayúscula o dígito la rechaza por débil (%s)", (contrasena) => {
    expect(validarContrasena(contrasena)).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.contrasenaDebil });
  });

  it("una contraseña con las tres clases y 12+ caracteres es válida", () => {
    expect(validarContrasena("Sintetica123Prueba")).toEqual({ ok: true, contrasena: "Sintetica123Prueba" });
  });
});

describe("validarContrasenaConfirmada", () => {
  it("arrastra el error de la contraseña (la confirmación no se compara si ya falla)", () => {
    expect(validarContrasenaConfirmada("corta", "corta")).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.contrasenaCorta });
    expect(validarContrasenaConfirmada("", "")).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.faltaContrasena });
  });

  it("válida pero con confirmación distinta: no coinciden", () => {
    expect(validarContrasenaConfirmada("Sintetica123Prueba", "Otra123Distinta")).toEqual({ ok: false, mensaje: MENSAJES_INVITACION.noCoinciden });
  });

  it("válida y confirmación igual: ok con la contraseña", () => {
    expect(validarContrasenaConfirmada("Sintetica123Prueba", "Sintetica123Prueba")).toEqual({ ok: true, contrasena: "Sintetica123Prueba" });
  });
});

describe("tokenHashValido", () => {
  it("acepta un token_hash con forma normal", () => {
    expect(tokenHashValido("pkce_7f3c9a2b1d4e5f60718293a4b5c6d7e8")).toBe(true);
    expect(tokenHashValido("a".repeat(40))).toBe(true);
  });

  it("rechaza vacío, no texto, corto o con espacios", () => {
    expect(tokenHashValido("")).toBe(false);
    expect(tokenHashValido(undefined)).toBe(false);
    expect(tokenHashValido("abc")).toBe(false);
    expect(tokenHashValido("con espacio dentro del token aaaa")).toBe(false);
  });
});

describe("mensajeDeErrorInvitacion", () => {
  it("sin respuesta o 5xx del servicio: sinServicio (en cualquier fase)", () => {
    expect(mensajeDeErrorInvitacion({ status: 0 }, "enlace")).toBe(MENSAJES_INVITACION.sinServicio);
    expect(mensajeDeErrorInvitacion({ status: 503 }, "contrasena")).toBe(MENSAJES_INVITACION.sinServicio);
    expect(mensajeDeErrorInvitacion({}, "enlace")).toBe(MENSAJES_INVITACION.sinServicio);
  });

  it("demasiados intentos (429 o límite): sinServicio", () => {
    expect(mensajeDeErrorInvitacion({ status: 429 }, "enlace")).toBe(MENSAJES_INVITACION.sinServicio);
    expect(mensajeDeErrorInvitacion({ code: "over_email_send_rate_limit", status: 429 }, "enlace")).toBe(MENSAJES_INVITACION.sinServicio);
  });

  it("fase enlace: token vencido, usado o malo da el mensaje de enlace vencido", () => {
    expect(mensajeDeErrorInvitacion({ code: "otp_expired", status: 403 }, "enlace")).toBe(MENSAJES_INVITACION.enlaceVencido);
    expect(mensajeDeErrorInvitacion({ code: "otp_disabled", status: 403 }, "enlace")).toBe(MENSAJES_INVITACION.enlaceVencido);
    expect(mensajeDeErrorInvitacion({ status: 401 }, "enlace")).toBe(MENSAJES_INVITACION.enlaceVencido);
    expect(mensajeDeErrorInvitacion({ status: 400 }, "enlace")).toBe(MENSAJES_INVITACION.enlaceVencido);
  });

  it("fase contraseña: contraseña débil da contrasenaDebil; otro error, noSePudo", () => {
    expect(mensajeDeErrorInvitacion({ code: "weak_password", status: 422 }, "contrasena")).toBe(MENSAJES_INVITACION.contrasenaDebil);
    expect(mensajeDeErrorInvitacion({ status: 400 }, "contrasena")).toBe(MENSAJES_INVITACION.noSePudo);
  });
});
