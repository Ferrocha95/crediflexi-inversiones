import { describe, expect, it } from "vitest";
import { MENSAJES_SEGUNDO_FACTOR, mensajeDeErrorMfa, modoSegundoFactor, validarCodigo } from "../../../src/aplicacion/acceso/segundoFactor";

describe("validarCodigo: 6 dígitos de la app de autenticación", () => {
  it.each([
    ["123456", "123456"],
    [" 123 456 ", "123456"],
    ["123-456", "123456"],
    ["012345", "012345"],
  ])("acepta %j como %j", (entrada, limpio) => {
    expect(validarCodigo(entrada)).toEqual({ ok: true, codigo: limpio });
  });

  it.each(["", "12345", "1234567", "12345a", "１２３４５６", "123 45"])("rechaza %j con un mensaje que dice qué escribir", (entrada) => {
    expect(validarCodigo(entrada)).toEqual({ ok: false, mensaje: MENSAJES_SEGUNDO_FACTOR.formato });
  });

  it("rechaza lo que no es texto", () => {
    expect(validarCodigo(null)).toEqual({ ok: false, mensaje: MENSAJES_SEGUNDO_FACTOR.formato });
  });
});

describe("modoSegundoFactor", () => {
  it("sin factores, o solo con factores sin verificar: registrar", () => {
    expect(modoSegundoFactor([])).toBe("registrar");
    expect(modoSegundoFactor([{ factor_type: "totp", status: "unverified" }])).toBe("registrar");
  });

  it("con un TOTP verificado: verificar", () => {
    expect(modoSegundoFactor([{ factor_type: "totp", status: "unverified" }, { factor_type: "totp", status: "verified" }])).toBe("verificar");
  });

  it("un factor verificado de otro tipo no cuenta: la app solo maneja TOTP", () => {
    expect(modoSegundoFactor([{ factor_type: "phone", status: "verified" }])).toBe("registrar");
  });
});

describe("mensajeDeErrorMfa", () => {
  it("código equivocado o vencido", () => {
    expect(mensajeDeErrorMfa({ code: "mfa_verification_failed", status: 422 })).toBe(MENSAJES_SEGUNDO_FACTOR.incorrecto);
    expect(mensajeDeErrorMfa({ code: "mfa_challenge_expired", status: 422 })).toBe(MENSAJES_SEGUNDO_FACTOR.incorrecto);
  });

  it("demasiados intentos", () => {
    expect(mensajeDeErrorMfa({ status: 429 })).toBe(MENSAJES_SEGUNDO_FACTOR.demasiadosIntentos);
    expect(mensajeDeErrorMfa({ code: "over_request_rate_limit", status: 400 })).toBe(MENSAJES_SEGUNDO_FACTOR.demasiadosIntentos);
  });

  it("sin servicio o error del servidor", () => {
    expect(mensajeDeErrorMfa({ status: 0 })).toBe(MENSAJES_SEGUNDO_FACTOR.sinServicio);
    expect(mensajeDeErrorMfa({ status: 503 })).toBe(MENSAJES_SEGUNDO_FACTOR.sinServicio);
    expect(mensajeDeErrorMfa({})).toBe(MENSAJES_SEGUNDO_FACTOR.sinServicio);
  });

  it("MFA apagado en el servidor: dice qué falló y a quién avisar", () => {
    expect(mensajeDeErrorMfa({ code: "mfa_totp_enroll_not_enabled", status: 422 })).toBe(MENSAJES_SEGUNDO_FACTOR.apagado);
    expect(mensajeDeErrorMfa({ code: "mfa_totp_verify_not_enabled", status: 422 })).toBe(MENSAJES_SEGUNDO_FACTOR.apagado);
  });

  it("cualquier otro error del cliente: genérico, sin detalles internos", () => {
    expect(mensajeDeErrorMfa({ code: "algo_nuevo", status: 400 })).toBe(MENSAJES_SEGUNDO_FACTOR.noSePudo);
  });

  it("los mensajes están en español y dicen qué hacer", () => {
    for (const m of Object.values(MENSAJES_SEGUNDO_FACTOR)) expect(m).toMatch(/[.]$/);
    expect(MENSAJES_SEGUNDO_FACTOR.formato).toMatch(/6 dígitos/);
  });
});
