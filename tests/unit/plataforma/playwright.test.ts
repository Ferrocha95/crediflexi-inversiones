import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { entornoParaNext } from "../../../scripts/con-entorno.mjs";
import configuracion from "../../../playwright.config";

// Commit 7 (decisión del 10/12/2026): el servidor de las pruebas de navegador
// usa PLATAFORMA_DB_URL=sintetica (nunca se conecta a la plataforma ni usa datos
// reales) y no reutiliza un servidor ya abierto. La cadena es:
//   Playwright (env = {...process.env, ...webServer.env}) → npm run start →
//   scripts/con-entorno.mjs (pasa el entorno tal cual) → next start (@next/env
//   carga .env.local SIN pisar lo que ya trae el proceso).
// Aquí se prueban la configuración, con-entorno y la precedencia de @next/env con
// un .env.local FICTICIO en una carpeta temporal (nunca el .env.local real).

const URL_FICTICIA = "postgresql://lector:clave-ficticia@plataforma.invalid:5432/prueba?sslmode=require";

describe("playwright.config.ts", () => {
  const servidor = configuracion.webServer;
  const ws = Array.isArray(servidor) ? servidor[0] : servidor;

  it("el servidor de pruebas recibe PLATAFORMA_DB_URL=sintetica", () => {
    expect(ws?.env?.PLATAFORMA_DB_URL).toBe("sintetica");
  });

  it("no reutiliza un servidor ya abierto (reuseExistingServer: false)", () => {
    expect(ws?.reuseExistingServer).toBe(false);
  });
});

describe("con-entorno.mjs no pisa PLATAFORMA_DB_URL", () => {
  it("pasa la variable del proceso tal cual a next", () => {
    const env = entornoParaNext({ PLATAFORMA_DB_URL: "sintetica" }, "http://127.0.0.1:54321", "publicable", "secreta");
    expect(env.PLATAFORMA_DB_URL).toBe("sintetica");
  });
});

describe("@next/env: la variable del proceso gana sobre .env.local", () => {
  // Cada caso corre en un proceso Node NUEVO con NODE_ENV=production, como next
  // start: dentro de vitest (NODE_ENV=test) @next/env no carga .env.local, y al
  // recargar restaura el entorno que vio la primera vez. El hijo solo imprime
  // una palabra, nunca la URL.
  let dir = "";
  afterEach(() => {
    if (dir !== "") rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  function cargarEnHijo(variable: string | undefined): string {
    dir = mkdtempSync(path.join(tmpdir(), "crediflexi-env-"));
    writeFileSync(path.join(dir, ".env.local"), `PLATAFORMA_DB_URL=${URL_FICTICIA}\n`);
    const codigo = [
      'const { loadEnvConfig } = require("@next/env");',
      "loadEnvConfig(process.argv[1], false, { info() {}, error() {} });",
      "const v = process.env.PLATAFORMA_DB_URL;",
      `process.stdout.write(v === "sintetica" ? "sintetica" : v === ${JSON.stringify(URL_FICTICIA)} ? "archivo" : "otra");`,
    ].join("\n");
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: "production" };
    if (variable !== undefined) env.PLATAFORMA_DB_URL = variable;
    return execFileSync(process.execPath, ["-e", codigo, dir], { env, cwd: process.cwd(), encoding: "utf8" });
  }

  it("control: sin la variable en el proceso, se carga la de .env.local (el archivo sí se lee)", () => {
    expect(cargarEnHijo(undefined)).toBe("archivo");
  });

  it("con PLATAFORMA_DB_URL=sintetica en el proceso, .env.local no la cambia (como en next start)", () => {
    expect(cargarEnHijo("sintetica")).toBe("sintetica");
  });
});
