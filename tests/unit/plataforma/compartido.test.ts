import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Commit 7b: el SQL, el límite de 15 s y la revisión de la URL viven en dos
// archivos PUROS (sin server-only) que importan la app y el script de
// verificación. Así el script corre exactamente las mismas consultas que la app.

const sql = await import("../../../src/aplicacion/plataforma/sql");
const conexion = await import("../../../src/aplicacion/plataforma/conexion");
const consultas = await import("../../../src/servidor/plataforma/consultas");
const config = await import("../../../src/servidor/plataforma/config");

const leer = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const SCRIPT = "scripts/verificar-plataforma.ts";

describe("sql.ts y conexion.ts son puros", () => {
  it.each(["src/aplicacion/plataforma/sql.ts", "src/aplicacion/plataforma/conexion.ts"])("%s no importa server-only ni nada del servidor", (f) => {
    const texto = leer(f);
    expect(texto).not.toMatch(/["']server-only["']/);
    expect(texto).not.toMatch(/from\s+["'][^"']*servidor/);
  });
});

describe("la app usa el SQL de sql.ts (el mismo objeto, no una copia)", () => {
  it("consultas.ts reexporta las tres consultas, la zona y los grupos de sql.ts", () => {
    expect(consultas.SQL_CORTE).toBe(sql.SQL_CORTE);
    expect(consultas.SQL_VIGENTES).toBe(sql.SQL_VIGENTES);
    expect(consultas.SQL_EVENTOS).toBe(sql.SQL_EVENTOS);
    expect(consultas.ZONA_HORARIA).toBe(sql.ZONA_HORARIA);
    expect(consultas.GRUPOS_EVENTOS).toBe(sql.GRUPOS_EVENTOS);
  });

  it("el texto de la transacción no cambió", () => {
    expect(sql.SQL_INICIO_LECTURA).toBe("begin isolation level repeatable read, read only");
    expect(sql.SQL_COMMIT).toBe("commit");
    expect(sql.SQL_ROLLBACK).toBe("rollback");
    expect(sql.SQL_PRUEBA).toBe("select 1");
  });

  it("db.ts no escribe su propio begin/commit/rollback: los toma de sql.ts", () => {
    const db = leer("src/servidor/plataforma/db.ts");
    expect(db).toMatch(/from\s+["'][^"']*aplicacion\/plataforma\/sql["']/);
    expect(db).not.toMatch(/["'`](begin|commit|rollback)\b/i);
  });

  it("config.ts reexporta el límite y los mensajes de URL de conexion.ts", () => {
    expect(config.LIMITE_PLATAFORMA_MS).toBe(conexion.LIMITE_PLATAFORMA_MS);
    expect(config.MENSAJE_URL_INVALIDA).toBe(conexion.MENSAJE_URL_INVALIDA);
    expect(config.MENSAJE_SSL_INSEGURO).toBe(conexion.MENSAJE_SSL_INSEGURO);
  });
});

describe("revisarUrlPlataforma (la misma regla para la app y el script)", () => {
  const BASE = "postgresql://lector:clave-ficticia@plataforma.invalid:5432/prueba";

  it("acepta sslmode require, verify-ca y verify-full", () => {
    for (const m of ["require", "verify-ca", "verify-full"]) expect(conexion.revisarUrlPlataforma(`${BASE}?sslmode=${m}`)).toBeNull();
  });

  it("rechaza lo inseguro y lo inválido, sin repetir el valor", () => {
    for (const u of [BASE, `${BASE}?sslmode=disable`, `${BASE}?sslmode=no-verify`, `${BASE}?sslmode=require&uselibpqcompat=true`, `${BASE}?sslmode=require&ssl=false`]) {
      expect(conexion.revisarUrlPlataforma(u)).toBe(conexion.MENSAJE_SSL_INSEGURO);
    }
    for (const u of ["no es url", "mysql://x@plataforma.invalid/db?sslmode=require"]) {
      expect(conexion.revisarUrlPlataforma(u)).toBe(conexion.MENSAJE_URL_INVALIDA);
    }
  });
});

describe("el script no tiene SQL propio", () => {
  it("existe y toma todo el SQL de sql.ts", () => {
    expect(existsSync(path.join(process.cwd(), SCRIPT))).toBe(true);
    const texto = leer(SCRIPT);
    expect(texto).toMatch(/from\s+["']\.\.\/src\/aplicacion\/plataforma\/sql["']/);
    expect(texto).toMatch(/from\s+["']\.\.\/src\/aplicacion\/plataforma\/conexion["']/);
  });

  it("ningún texto entre comillas del script es SQL", () => {
    const literales = leer(SCRIPT).match(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g) ?? [];
    const conSql = literales.filter((l) => /\b(select|insert|update|delete|begin|commit|rollback)\b|\bfrom\s+externo\b/i.test(l));
    expect(conSql).toEqual([]);
  });

  it("no importa nada server-only (consultas.ts, db.ts, config.ts)", () => {
    expect(leer(SCRIPT)).not.toMatch(/servidor\/plataforma/);
  });
});
