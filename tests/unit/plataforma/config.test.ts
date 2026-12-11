import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  LIMITE_PLATAFORMA_MS,
  resolverFuente,
  type FuentePlataforma,
} from "../../../src/servidor/plataforma/config";

// Conexión a la plataforma (plan_conexion_plataforma.md, versión 4, 10/12/2026).
// Candado D1: fuera de producción la app NUNCA usa la plataforma real; usa la
// fuente sintética por omisión y, si PLATAFORMA_DB_URL apunta a una base real,
// la ignora y avisa. Ningún mensaje repite la URL. Todo simulado: ninguna URL de
// estas pruebas existe (dominio .invalid) ni trae una contraseña real.

const SECRETO = "contrasena-ficticia-de-prueba";
const URL_REAL = `postgresql://lector:${SECRETO}@plataforma.invalid:5432/prueba?sslmode=require`;

function sinUrl(f: FuentePlataforma): void {
  const texto = JSON.stringify(f);
  expect(texto).not.toContain(SECRETO);
  expect(texto).not.toContain("plataforma.invalid");
  expect(texto).not.toContain("lector");
}

describe("LIMITE_PLATAFORMA_MS (D2)", () => {
  it("vale 15 segundos, el límite del usuario de lectura (manual §3)", () => {
    expect(LIMITE_PLATAFORMA_MS).toBe(15_000);
  });

  it("es la única definición del límite: ningún archivo de src/ salvo aplicacion/plataforma/conexion.ts escribe 15000", () => {
    const raiz = path.join(process.cwd(), "src");
    const conexion = path.join(raiz, "aplicacion", "plataforma", "conexion.ts");
    const conLiteral = readdirSync(raiz, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile() && /\.(ts|tsx)$/.test(d.name))
      .map((d) => path.join(d.parentPath, d.name))
      .filter((f) => f !== conexion && /\b15_?000\b/.test(readFileSync(f, "utf8")));
    expect(conLiteral).toEqual([]);
  });
});

describe("resolverFuente fuera de producción (candado D1)", () => {
  const entorno = "prueba";

  it("sin variable, vacía o «sintetica»: fuente sintética sin aviso", () => {
    for (const valor of [undefined, "", "  ", "sintetica"]) {
      expect(resolverFuente(valor, entorno)).toEqual({ tipo: "sintetica", aviso: null });
    }
  });

  it("una URL de postgres se IGNORA: fuente sintética con aviso, nunca «real»", () => {
    for (const valor of [URL_REAL, URL_REAL.replace("postgresql:", "postgres:"), "postgresql://127.0.0.1:5432/local"]) {
      const f = resolverFuente(valor, entorno);
      expect(f.tipo).toBe("sintetica");
      expect(f.tipo === "sintetica" && f.aviso).toMatch(/datos sintéticos/);
      sinUrl(f);
    }
  });

  it("un texto que no se reconoce también se ignora con aviso", () => {
    const f = resolverFuente("cualquier-cosa", entorno);
    expect(f.tipo).toBe("sintetica");
    expect(f.tipo === "sintetica" && f.aviso).toBeTruthy();
    expect(JSON.stringify(f)).not.toContain("cualquier-cosa");
  });

  it("«desactivada»: no lee nada", () => {
    expect(resolverFuente("desactivada", entorno)).toEqual({ tipo: "desactivada" });
  });
});

describe("resolverFuente en producción", () => {
  it("una URL válida con sslmode=require es la fuente real, y el resultado NO trae la URL (db.ts la lee del entorno)", () => {
    const f = resolverFuente(URL_REAL, "produccion");
    expect(f).toEqual({ tipo: "real" });
    sinUrl(f);
    expect(JSON.stringify(f)).not.toContain("postgresql://");
  });

  it("sin variable: error claro de configuración, sin datos sintéticos", () => {
    for (const valor of [undefined, ""]) {
      const f = resolverFuente(valor, "produccion");
      expect(f.tipo).toBe("error");
      expect(f.tipo === "error" && f.mensaje).toMatch(/PLATAFORMA_DB_URL/);
    }
  });

  it("«sintetica» está prohibida en producción", () => {
    const f = resolverFuente("sintetica", "produccion");
    expect(f.tipo).toBe("error");
    expect(f.tipo === "error" && f.mensaje).toMatch(/sintétic/);
  });

  it("«desactivada» NO vale en producción: error claro en español (solo se acepta fuera de producción)", () => {
    for (const valor of ["desactivada", " Desactivada "]) {
      const f = resolverFuente(valor, "produccion");
      expect(f.tipo).toBe("error");
      expect(f.tipo === "error" && f.mensaje).toMatch(/desactivada/);
      expect(f.tipo === "error" && f.mensaje).toMatch(/producción/);
    }
  });

  it("rechaza lo que apaga la verificación del certificado, sin repetir la URL", () => {
    for (const valor of [
      URL_REAL.replace("sslmode=require", "sslmode=disable"),
      URL_REAL.replace("sslmode=require", "sslmode=no-verify"),
      `${URL_REAL}&uselibpqcompat=true`,
    ]) {
      const f = resolverFuente(valor, "produccion");
      expect(f.tipo).toBe("error");
      expect(f.tipo === "error" && f.mensaje).toMatch(/certificado/);
      sinUrl(f);
    }
  });

  it("rechaza lo que no es postgres:// ni postgresql://, sin repetir el valor", () => {
    for (const valor of [`http://lector:${SECRETO}@plataforma.invalid/x`, "no-es-url"]) {
      const f = resolverFuente(valor, "produccion");
      expect(f.tipo).toBe("error");
      sinUrl(f);
      expect(JSON.stringify(f)).not.toContain("no-es-url");
    }
  });
});
