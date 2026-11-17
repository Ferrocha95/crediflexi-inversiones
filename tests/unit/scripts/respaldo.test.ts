import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  armarManifiesto,
  CONSULTA_HUELLAS,
  DESTINO_POR_OMISION,
  leerProjectId,
  nombreCarpeta,
  parsearArgumentos,
  validarDestino,
} from "../../../scripts/respaldo.mjs";

const RAIZ = "C:\\dev\\crediflexi";

describe("respaldo: argumentos y destino", () => {
  it("por omisión va a D:\\respaldos\\crediflexi (fuera del repositorio y de C:)", () => {
    expect(DESTINO_POR_OMISION).toBe("D:\\respaldos\\crediflexi");
    expect(parsearArgumentos([], {})).toEqual({ destino: DESTINO_POR_OMISION });
  });

  it("--destino gana sobre RESPALDO_DIR, y RESPALDO_DIR sobre el valor por omisión", () => {
    expect(parsearArgumentos(["--destino", "E:\\copias"], { RESPALDO_DIR: "F:\\otro" })).toEqual({ destino: "E:\\copias" });
    expect(parsearArgumentos([], { RESPALDO_DIR: "F:\\otro" })).toEqual({ destino: "F:\\otro" });
  });

  it("rechaza argumentos desconocidos o --destino sin valor, con un mensaje claro", () => {
    expect(() => parsearArgumentos(["--cifrar"], {})).toThrow(/no se reconoce/);
    expect(() => parsearArgumentos(["--destino"], {})).toThrow(/--destino necesita una carpeta/);
  });

  it("acepta una carpeta absoluta fuera del repositorio", () => {
    expect(validarDestino("D:\\respaldos\\crediflexi", RAIZ)).toBe(path.resolve("D:\\respaldos\\crediflexi"));
  });

  it("rechaza una ruta relativa", () => {
    expect(() => validarDestino("respaldos", RAIZ)).toThrow(/ruta completa/);
  });

  it("rechaza el repositorio o una carpeta dentro de él (un respaldo nunca debe acabar en git)", () => {
    expect(() => validarDestino(RAIZ, RAIZ)).toThrow(/fuera del repositorio/);
    expect(() => validarDestino("C:\\dev\\crediflexi\\backups", RAIZ)).toThrow(/fuera del repositorio/);
    expect(() => validarDestino("c:\\DEV\\Crediflexi\\x", RAIZ)).toThrow(/fuera del repositorio/);
  });

  it("acepta una carpeta hermana que solo empieza igual que el repositorio", () => {
    expect(() => validarDestino("C:\\dev\\crediflexi-respaldos", RAIZ)).not.toThrow();
  });
});

describe("respaldo: nombre de la carpeta en la Ciudad de México", () => {
  it("2026-11-18T02:05:09Z es el 17 de noviembre a las 20:05:09 en la Ciudad de México", () => {
    expect(nombreCarpeta(new Date("2026-11-18T02:05:09Z"))).toBe("2026-11-17_200509");
  });

  it("rellena con ceros", () => {
    expect(nombreCarpeta(new Date("2027-01-02T09:03:04Z"))).toBe("2027-01-02_030304");
  });
});

describe("respaldo: project_id de supabase/config.toml", () => {
  it("lee el del repositorio", () => {
    expect(leerProjectId(readFileSync(path.join(process.cwd(), "supabase", "config.toml"), "utf8"))).toBe("crediflexi");
  });

  it("ignora los project_id comentados y rechaza si no hay uno válido", () => {
    expect(leerProjectId('# project_id = "otro"\nproject_id = "abc_1"\n')).toBe("abc_1");
    expect(() => leerProjectId('# project_id = "otro"\n')).toThrow(/project_id/);
    expect(() => leerProjectId('project_id = "a b"\n')).toThrow(/project_id/);
  });
});

describe("respaldo: manifiesto", () => {
  it("lista cada archivo con bytes y sha256, ordenado, y dice que va sin cifrar", () => {
    const m = armarManifiesto({
      creado: "2026-11-17T20:05:09-06:00",
      commit: "f8078c8",
      proyecto: "crediflexi",
      postgres: "PostgreSQL 17.11",
      huellasTablas: { "public.prospectos": "p1", "auth.users": "u1" },
      archivos: [
        { ruta: "base.dump", bytes: 10, sha256: "b".repeat(64) },
        { ruta: "almacenamiento/x.pdf", bytes: 3, sha256: "a".repeat(64) },
      ],
    });
    expect(m.archivos.map((a: { ruta: string }) => a.ruta)).toEqual(["almacenamiento/x.pdf", "base.dump"]);
    expect(m.totalBytes).toBe(13);
    expect(m.cifrado).toBe(false);
    expect(m.nota).toMatch(/sin cifrar/i);
    expect(m.nota).toMatch(/sintétic/);
    expect(m.huellasTablas).toEqual({ "auth.users": "u1", "public.prospectos": "p1" });
  });

  it("la consulta de huellas cubre las tablas de public, las cuentas y los objetos del almacenamiento", () => {
    expect(CONSULTA_HUELLAS).toMatch(/nspname\s*=\s*'public'/);
    expect(CONSULTA_HUELLAS).toMatch(/from auth\.users/);
    expect(CONSULTA_HUELLAS).toMatch(/from storage\.objects/);
    expect(CONSULTA_HUELLAS).toMatch(/encrypted_password/);
  });

  it("package.json tiene npm run respaldo", () => {
    const pkg = JSON.parse(readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts.respaldo).toBe("node scripts/respaldo.mjs");
  });
});
