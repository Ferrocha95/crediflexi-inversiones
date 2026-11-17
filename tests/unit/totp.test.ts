import { describe, expect, it } from "vitest";
import { base32Decodificar, codigoTotp } from "../totp";

// Valores independientes: RFC 6238, apéndice B (SHA-1, semilla ASCII
// "12345678901234567890", paso de 30 s). El RFC da 8 dígitos; con 6 dígitos el
// código es el mismo número módulo 10^6 (los 6 de la derecha).
const SEMILLA = "12345678901234567890";
// La misma semilla en base32 (RFC 4648), como la entrega Supabase en totp.secret.
const SEMILLA_BASE32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("base32Decodificar (RFC 4648)", () => {
  it("decodifica la semilla del RFC 6238", () => {
    expect(Buffer.from(base32Decodificar(SEMILLA_BASE32)).toString("ascii")).toBe(SEMILLA);
  });

  it("ignora espacios, guiones y relleno, y acepta minúsculas", () => {
    expect(Buffer.from(base32Decodificar("gezd gnbv-gy3t qojq gezd gnbv gy3t qojq====")).toString("ascii")).toBe(SEMILLA);
  });

  it("rechaza caracteres fuera del alfabeto", () => {
    expect(() => base32Decodificar("GEZD1")).toThrow(/base32/);
  });
});

describe("codigoTotp: vectores del RFC 6238, apéndice B (SHA-1)", () => {
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])("T = %i s -> %s (8 dígitos)", (segundos, esperado) => {
    expect(codigoTotp(SEMILLA_BASE32, segundos * 1000, 8)).toBe(esperado);
  });

  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
  ])("T = %i s -> %s (6 dígitos, como Supabase)", (segundos, esperado) => {
    expect(codigoTotp(SEMILLA_BASE32, segundos * 1000)).toBe(esperado);
  });
});
