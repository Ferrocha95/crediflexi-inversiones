import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Decisión h, UC-9 (plan C:\dev\informes\cartera_propia_tramo7_plan.md §2.2 y
// §3.1): la migración nueva añade cartera_clientes.organizacion_id en tres
// pasos y en este orden:
//   1. add column organizacion_id SIN not null;
//   2. update de relleno con la organización del ejecutivo de cada cliente;
//   3. comprobación que se detiene (raise exception) si quedó alguna fila sin
//      organización;
//   4. y solo al final, set not null.
// Se lee el .sql (sin base). Mientras la migración no exista, falla por
// «archivo de migración no encontrado».

const CARPETA = path.join(process.cwd(), "supabase", "migrations");

function migracionNueva(): string {
  const archivo = readdirSync(CARPETA).find((f) => /^\d{14}_cartera_conversion_folio\.sql$/.test(f));
  if (archivo === undefined) throw new Error("archivo de migración no encontrado: supabase/migrations/<fecha>_cartera_conversion_folio.sql");
  return readFileSync(path.join(CARPETA, archivo), "utf8").replace(/--[^\n]*/g, "");
}

describe("UC-9: relleno de organizacion_id antes del not null", () => {
  it("UC-9: add column sin not null, relleno, comprobación con raise y set not null, en ese orden", () => {
    const sql = migracionNueva();
    const alta = /alter\s+table\s+(?:public\.)?cartera_clientes\s+add\s+column\s+(?:if\s+not\s+exists\s+)?organizacion_id\b([^;]*);/i.exec(sql);
    expect(alta, "add column organizacion_id").not.toBeNull();
    expect(alta![1], "la columna nace nula").not.toMatch(/not\s+null/i);

    const relleno = /update\s+(?:public\.)?cartera_clientes\b[^;]*\bset\s+organizacion_id\b/i.exec(sql);
    expect(relleno, "update de relleno").not.toBeNull();

    const comprobacion = /organizacion_id\s+is\s+null[\s\S]*?raise\s+exception/i.exec(sql.slice(relleno!.index));
    expect(comprobacion, "comprobación que se detiene si queda alguna fila sin organización").not.toBeNull();

    const noNula = /alter\s+table\s+(?:public\.)?cartera_clientes\s+alter\s+column\s+organizacion_id\s+set\s+not\s+null/i.exec(sql);
    expect(noNula, "set not null").not.toBeNull();

    const posComprobacion = relleno!.index + comprobacion!.index;
    expect(alta!.index).toBeLessThan(relleno!.index);
    expect(relleno!.index).toBeLessThan(posComprobacion);
    expect(posComprobacion).toBeLessThan(noNula!.index);
  });
});
