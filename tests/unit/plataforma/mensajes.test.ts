import { describe, expect, it } from "vitest";
import { CODIGOS_CONOCIDOS, mensajeDeCodigo, TEXTOS } from "../../../src/servidor/plataforma/mensajes";

// Textos en español de las pantallas de la plataforma (plan v4, commit 4).
// Ningún texto incluye la URL, la contraseña, el host ni postgresql://, ni
// repite lo que recibe: un código desconocido da el mensaje genérico.

const PROHIBIDO = [/postgres(ql)?:\/\//i, /pooler\./i, /supabase\.com/i, /contrase(ñ|n)a/i, /password/i, /@/];

function limpio(texto: string): void {
  for (const re of PROHIBIDO) expect(texto).not.toMatch(re);
}

describe("mensajeDeCodigo", () => {
  it("cada código conocido tiene un mensaje en español, sin datos de conexión", () => {
    for (const codigo of CODIGOS_CONOCIDOS) {
      const m = mensajeDeCodigo(codigo);
      expect(m.length).toBeGreaterThan(20);
      limpio(m);
    }
  });

  it("tiempo agotado: habla de los 15 segundos", () => {
    expect(mensajeDeCodigo("TIEMPO_AGOTADO")).toMatch(/15 segundos/);
    expect(mensajeDeCodigo("57014")).toMatch(/15 segundos/);
  });

  it("acceso rechazado, sin conexión, límite de conexiones, vista cambiada y certificado", () => {
    for (const c of ["28P01", "28000", "42501"]) expect(mensajeDeCodigo(c)).toMatch(/rechazó el acceso/);
    for (const c of ["ECONNREFUSED", "ENOTFOUND", "ECONNRESET", "ETIMEDOUT"]) expect(mensajeDeCodigo(c)).toMatch(/No se pudo conectar/);
    expect(mensajeDeCodigo("53300")).toMatch(/conexiones/);
    for (const c of ["42P01", "42703", "FORMA_INESPERADA"]) expect(mensajeDeCodigo(c)).toMatch(/cambió la forma/);
    for (const c of ["SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "DEPTH_ZERO_SELF_SIGNED_CERT"]) {
      expect(mensajeDeCodigo(c)).toMatch(/certificado/);
    }
  });

  it("un código desconocido da el mensaje genérico y no repite lo recibido", () => {
    const raro = "postgresql://lector:contrasena-ficticia@plataforma.invalid/x";
    const m = mensajeDeCodigo(raro);
    expect(m).toBe(mensajeDeCodigo("DESCONOCIDO"));
    expect(m).not.toContain("plataforma.invalid");
    limpio(m);
  });
});

describe("TEXTOS de pantalla", () => {
  it("ningún texto incluye datos de conexión", () => {
    for (const t of Object.values(TEXTOS)) limpio(typeof t === "function" ? t("2026-12-09", 3) : t);
  });

  it("los dos montos tienen etiquetas distintas: «Saldo al corte» y «Monto de apertura»", () => {
    expect(TEXTOS.saldoAlCorte).toBe("Saldo al corte");
    expect(TEXTOS.montoApertura).toBe("Monto de apertura");
  });
});
