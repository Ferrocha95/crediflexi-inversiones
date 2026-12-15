import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exigirBaseSeparada, FILTRO_DOCKER_BASE_SEPARADA, PUERTOS_BASE_SEPARADA } from "../../../scripts/barrera-base-separada.mjs";

/*
 * Rebanada 6, T4-0 (C:\dev\informes\vista_equipo_plan.md §13): la prueba de
 * mutación solo corre contra la base separada (API en 55421, base en 55422),
 * nunca contra la compartida (54321 y 54322). Barreras 1 y 2.
 * URLs sintéticas: la credencial de DB_URL es inventada y solo sirve para
 * comprobar que el mensaje de error no la repite.
 */

const API_SEPARADA = "http://127.0.0.1:55421";
const DB_SEPARADA = "postgresql://usuario-prueba:clave-sintetica@127.0.0.1:55422/postgres";

function errorDe(estado: Record<string, unknown>): Error | null {
  try {
    exigirBaseSeparada(estado);
  } catch (e) {
    return e as Error;
  }
  return null;
}

describe("exigirBaseSeparada (barrera 1)", () => {
  it("A1: rechaza la API de la base compartida (54321) y el mensaje nombra 55421", () => {
    expect(() => exigirBaseSeparada({ API_URL: "http://127.0.0.1:54321", DB_URL: DB_SEPARADA })).toThrow(/55421/);
  });

  it("A2: rechaza la base de datos compartida (54322) aunque la API esté bien", () => {
    expect(() =>
      exigirBaseSeparada({ API_URL: API_SEPARADA, DB_URL: "postgresql://usuario-prueba:clave-sintetica@127.0.0.1:54322/postgres" }),
    ).toThrow(/55422/);
  });

  it("A3: rechaza una URL sin puerto", () => {
    expect(() => exigirBaseSeparada({ API_URL: "http://localhost", DB_URL: DB_SEPARADA })).toThrow();
  });

  it("A4: rechaza un host que no es local aunque use 55421", () => {
    expect(() => exigirBaseSeparada({ API_URL: "https://ejemplo.invalid:55421", DB_URL: DB_SEPARADA })).toThrow();
  });

  it("A5: rechaza si falta API_URL o DB_URL, o si no es una URL válida", () => {
    expect(() => exigirBaseSeparada({ DB_URL: DB_SEPARADA })).toThrow();
    expect(() => exigirBaseSeparada({ API_URL: API_SEPARADA })).toThrow();
    expect(() => exigirBaseSeparada({ API_URL: "no es una url", DB_URL: DB_SEPARADA })).toThrow();
  });

  it("A6: el mensaje de error no repite la credencial ni la URL completa", () => {
    const url = "postgresql://usuario-prueba:clave-sintetica@127.0.0.1:54322/postgres";
    const e = errorDe({ API_URL: API_SEPARADA, DB_URL: url });
    expect(e).toBeInstanceOf(Error);
    expect(e?.message).not.toContain("clave-sintetica");
    expect(e?.message).not.toContain("usuario-prueba");
    expect(e?.message).not.toContain(url);
  });

  it("A7 (resguardo): acepta la base separada en 127.0.0.1 y en localhost", () => {
    expect(errorDe({ API_URL: API_SEPARADA, DB_URL: DB_SEPARADA })).toBeNull();
    expect(errorDe({ API_URL: "http://localhost:55421", DB_URL: "postgresql://usuario-prueba:clave-sintetica@localhost:55422/postgres" })).toBeNull();
  });

  it("A8: los puertos esperados son 55421 (API) y 55422 (base)", () => {
    expect(PUERTOS_BASE_SEPARADA).toEqual({ API_URL: "55421", DB_URL: "55422" });
  });
});

describe("filtro de Docker (barrera 2)", () => {
  it("A9: solo mira los contenedores de la base separada", () => {
    expect(FILTRO_DOCKER_BASE_SEPARADA).toBe("name=_crediflexi-linea-base");
  });
});

describe("scripts/mutacion.mjs usa las barreras", () => {
  it("A10: importa el módulo, verifica antes de cualquier consulta o reset y filtra Docker por la base separada", () => {
    const texto = readFileSync("scripts/mutacion.mjs", "utf8").replace(/\r\n/g, "\n");
    expect(texto).toMatch(/import\s*\{[^}]*\bexigirBaseSeparada\b[^}]*\}\s*from\s*"\.\/barrera-base-separada\.mjs"/);
    expect(texto).toMatch(/import\s*\{[^}]*\bFILTRO_DOCKER_BASE_SEPARADA\b[^}]*\}\s*from\s*"\.\/barrera-base-separada\.mjs"/);

    const cuerpo = (inicio: string) => {
      const i = texto.indexOf(inicio);
      expect(i, `existe «${inicio}»`).toBeGreaterThanOrEqual(0);
      return texto.slice(i, texto.indexOf("\n}\n", i));
    };
    expect(cuerpo("async function verificarLocal()")).toContain("exigirBaseSeparada(");
    expect(cuerpo("async function esperarContenedoresSanos()")).toContain("FILTRO_DOCKER_BASE_SEPARADA");
    expect(texto).not.toContain('name=_crediflexi"');

    // A nivel de módulo, la verificación va antes de la primera consulta y del primer reset.
    const modulo = texto.slice(texto.indexOf("const elegidas = elegirMutaciones();"));
    const verificar = modulo.indexOf("await verificarLocal();");
    expect(verificar).toBeGreaterThanOrEqual(0);
    for (const despues of ["comprobarEstadoNormal(", "await consultar(", "await reiniciar("]) {
      expect(modulo.indexOf(despues), `«${despues}» va después de verificarLocal`).toBeGreaterThan(verificar);
    }
  });
});
