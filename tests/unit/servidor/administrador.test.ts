import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MENSAJE_SIN_LLAVE_SECRETA, crearClienteAdministrador } from "../../../src/servidor/supabase/administrador";

// Valores sintéticos: ninguno es una llave real. El prefijo de la llave secreta
// se arma por partes para que ningún literal de llave quede en el repositorio.
const URL_SINTETICA = "http://127.0.0.1:54321";
const LLAVE_PUBLICABLE = "llave-publicable-sintetica-0000";
const LLAVE_SECRETA = "sb_" + "secret_" + "SinteticaInventada0000";

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", URL_SINTETICA);
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", LLAVE_PUBLICABLE);
  vi.stubEnv("SUPABASE_SECRET_KEY", LLAVE_SECRETA);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("crearClienteAdministrador", () => {
  it("con la llave secreta devuelve un cliente de Supabase", () => {
    const cliente = crearClienteAdministrador();
    expect(cliente).toBeTypeOf("object");
    expect(cliente.auth).toBeDefined();
  });

  it("sin la llave secreta lanza un error en español que dice qué hacer, sin imprimir la llave", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
    let mensaje = "";
    try {
      crearClienteAdministrador();
    } catch (e) {
      mensaje = (e as Error).message;
    }
    expect(mensaje).toBe(MENSAJE_SIN_LLAVE_SECRETA);
    expect(mensaje).toMatch(/npm run dev/);
    expect(mensaje).toMatch(/variables de entorno/);
    expect(mensaje).not.toContain(LLAVE_SECRETA);
  });

  it("vacía cuenta como faltante", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(() => crearClienteAdministrador()).toThrow(MENSAJE_SIN_LLAVE_SECRETA);
  });
});
