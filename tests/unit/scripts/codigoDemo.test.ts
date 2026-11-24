import { describe, expect, it } from "vitest";
import { base32ABytes, totp } from "../../../scripts/codigo-demo.mjs";
import { DEMO_TOTP } from "../../../scripts/generar-seed-dev.mjs";

// El helper calcula el mismo código de 6 dígitos que una app de autenticador,
// para la demo local sin teléfono. Se valida contra los vectores oficiales de
// RFC 6238 (secreto ASCII "12345678901234567890", SHA1, paso 30 s).
const SECRETO_RFC = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // base32 de "12345678901234567890"

describe("base32ABytes", () => {
  it("decodifica el secreto de RFC 6238 a los 20 bytes ASCII", () => {
    expect(base32ABytes(SECRETO_RFC).toString("utf8")).toBe("12345678901234567890");
  });

  it("rechaza caracteres fuera del alfabeto base32", () => {
    expect(() => base32ABytes("0189")).toThrow(/base32/i);
  });
});

describe("totp", () => {
  // Vectores RFC 6238 (los 8 dígitos oficiales, recortados a los 6 de la app).
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("en epoch %i da el código %s", (epoch, esperado) => {
    expect(totp(SECRETO_RFC, epoch)).toBe(esperado);
  });

  it("el mismo paso de 30 s da el mismo código", () => {
    expect(totp(SECRETO_RFC, 30)).toBe(totp(SECRETO_RFC, 59));
    expect(totp(SECRETO_RFC, 59)).not.toBe(totp(SECRETO_RFC, 60));
  });

  it("el secreto sembrado de director produce 6 dígitos", () => {
    expect(totp(DEMO_TOTP.director, 59)).toMatch(/^\d{6}$/u);
  });
});
