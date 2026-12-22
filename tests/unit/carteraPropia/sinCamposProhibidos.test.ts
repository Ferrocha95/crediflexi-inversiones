import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Rebanada 7, U-12 del plan (C:\dev\informes\cartera_propia_plan.md §2.2 y §6.2):
// la migración de la cartera propia no crea columnas con nombres de datos
// sensibles. Se lee el .sql: no hace falta la base (R-23 lo revisa en la base).
// Una columna se marca si alguna parte de su nombre, separada por «_», está en
// la lista; así «ine» no marca «inversiones».

const MIGRACION = path.join(process.cwd(), "supabase", "migrations", "20261216120000_cartera_propia.sql");

/** §2.2 del plan: identidad, bancarios, domicilio, nacimiento, correo, actividad económica y PEP. */
const PROHIBIDAS = ["rfc", "curp", "clabe", "cuenta", "tarjeta", "ine", "domicilio", "nacimiento", "correo", "email", "actividad", "pep"];

const PALABRAS_NO_COLUMNA = new Set(["constraint", "primary", "unique", "check", "foreign", "exclude"]);

/** Columnas de cada `create table` (y de cada `alter table ... add column`), como «tabla.columna». */
function columnasDeMigracion(sql: string): string[] {
  const sinComentarios = sql.replace(/--[^\n]*/g, "");
  const columnas: string[] = [];
  for (const m of sinComentarios.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/gi)) {
    const [, tabla, cuerpo] = m;
    let nivel = 0;
    let actual = "";
    const partes: string[] = [];
    for (const ch of cuerpo) {
      if (ch === "(") nivel += 1;
      if (ch === ")") nivel -= 1;
      if (ch === "," && nivel === 0) {
        partes.push(actual);
        actual = "";
      } else actual += ch;
    }
    partes.push(actual);
    for (const parte of partes) {
      const nombre = /^\s*"?(\w+)"?/.exec(parte)?.[1]?.toLowerCase();
      if (nombre && !PALABRAS_NO_COLUMNA.has(nombre)) columnas.push(`${tabla.toLowerCase()}.${nombre}`);
    }
  }
  for (const m of sinComentarios.matchAll(/alter\s+table\s+(?:only\s+)?(?:public\.)?(\w+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?"?(\w+)"?/gi)) {
    columnas.push(`${m[1].toLowerCase()}.${m[2].toLowerCase()}`);
  }
  return columnas;
}

const prohibidasEn = (columnas: readonly string[]) =>
  columnas.filter((c) => c.split(".")[1].split("_").some((parte) => PROHIBIDAS.includes(parte)));

describe("U-12: la migración de la cartera propia no crea columnas prohibidas", () => {
  const columnas = columnasDeMigracion(readFileSync(MIGRACION, "utf8"));

  it("lee las tres tablas con sus columnas (la lectura del .sql funciona)", () => {
    expect(columnas).toEqual(
      expect.arrayContaining([
        "cartera_clientes.folio",
        "cartera_clientes.nombre",
        "cartera_clientes.telefono",
        "cartera_clientes.notas",
        "cartera_inversiones.monto",
        "cartera_inversiones.fecha_deposito",
        "cartera_historial_ejecutivo.cambiado_por",
        "cartera_historial_ejecutivo.motivo",
      ]),
    );
    expect(columnas.some((c) => c.endsWith(".constraint"))).toBe(false);
  });

  it("ninguna columna tiene un nombre prohibido", () => {
    expect(prohibidasEn(columnas)).toEqual([]);
  });

  it("la revisión sí detecta una columna prohibida (control: la prueba no es vacía)", () => {
    const sql = "create table public.x (\n  id uuid primary key,\n  rfc text,\n  cuenta_bancaria text,\n  inversiones int,\n  constraint x_c check (id is not null)\n);\nalter table public.x add column correo text;";
    expect(prohibidasEn(columnasDeMigracion(sql))).toEqual(["x.rfc", "x.cuenta_bancaria", "x.correo"]);
  });
});

// Decisión h, UC-6 (plan C:\dev\informes\cartera_propia_tramo7_plan.md §3.1): la
// migración nueva (<fecha>_cartera_conversion_folio.sql) tampoco crea columnas
// prohibidas. Añade cartera_clientes.organizacion_id y prospectos.convertido_en
// y cliente_id.
describe("UC-6: la migración de la decisión h no crea columnas prohibidas", () => {
  it("UC-6: existe, añade sus columnas y ninguna tiene un nombre prohibido", () => {
    const carpeta = path.join(process.cwd(), "supabase", "migrations");
    const archivo = readdirSync(carpeta).find((f) => /^\d{14}_cartera_conversion_folio\.sql$/.test(f));
    if (archivo === undefined) throw new Error("archivo de migración no encontrado: supabase/migrations/<fecha>_cartera_conversion_folio.sql");
    const columnas = columnasDeMigracion(readFileSync(path.join(carpeta, archivo), "utf8"));
    expect(columnas).toEqual(expect.arrayContaining(["cartera_clientes.organizacion_id", "prospectos.convertido_en", "prospectos.cliente_id"]));
    expect(prohibidasEn(columnas)).toEqual([]);
  });
});
