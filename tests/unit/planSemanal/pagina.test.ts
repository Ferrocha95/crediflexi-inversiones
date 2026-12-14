import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { armarProyeccion, type FilaGuardada } from "../../../src/aplicacion/planSemanal/proyeccion";
import { TablaProyeccionGuardada } from "../../../src/componentes/planSemanal/TablaProyeccionGuardada";
import { Decimal } from "../../../src/domain/comun/decimal";

// Rebanada 1: /plan-semanal muestra la proyección GUARDADA (de la base, semana del
// plan) en la sección «Proyección»; la rejilla, la meta y lo captado siguen con el
// aviso de datos de ejemplo. Datos sintéticos.

const leer = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const PAGINA = "src/app/(app)/plan-semanal/page.tsx";

describe("página /plan-semanal", () => {
  const pagina = leer(PAGINA);

  it("tiene la sección «Proyección» con id proyeccion (destino del menú)", () => {
    expect(pagina).toMatch(/id=["']proyeccion["']/);
  });

  it("lee la proyección de la base para la semana del plan, no del archivo de ejemplo", () => {
    expect(pagina).toMatch(/from\s+["'][^"']*servidor\/planSemanal\/proyeccion["']/);
    expect(pagina).toMatch(/semanaDelPlan\(/);
    expect(pagina).not.toMatch(/plan\.proyeccion\b/);
    expect(pagina).not.toMatch(/totalesProyeccion\(\s*plan\./);
  });

  it("la meta y lo captado siguen con el aviso de datos de ejemplo", () => {
    expect(pagina).toContain("Datos de ejemplo (sintéticos)");
    expect(pagina).toMatch(/Meta mensual de captación/);
  });

  it("la tabla se pinta editable solo para el dueño o su superior, en un borrador", () => {
    expect(pagina).toMatch(/editable=\{[^}]*\}/);
    expect(pagina).toMatch(/<TablaProyeccionGuardada\b/);
  });
});

const P1 = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f";
const fila = (id: string, cantidad: string, cierre: number, archivado = false): FilaGuardada => ({
  id,
  prospectoId: P1,
  inversionista: `Prospecto Sintético ${id}`,
  fecha: "2026-12-15",
  cantidad: new Decimal(cantidad),
  cierre: new Decimal(cierre),
  prospectoArchivado: archivado,
});

const html = (filas: FilaGuardada[], editable: boolean) =>
  renderToStaticMarkup(createElement(TablaProyeccionGuardada, { vista: armarProyeccion(filas), editable }));

describe("TablaProyeccionGuardada", () => {
  const filas = [fila("a", "10000.05", 50), fila("b", "10000.05", 50)];

  it("muestra el total simple, el ponderado y el desglose de cada fila", () => {
    const h = html(filas, true);
    expect(h).toContain("Total simple");
    expect(h).toContain("$20,000.10");
    expect(h).toContain("Total ponderado");
    expect(h).toContain("$10,000.05");
    expect(h).toContain("$10,000.05 × 50% = $5,000.03");
  });

  it("explica cómo se calcula el ponderado (redondeo una sola vez)", () => {
    expect(html(filas, false)).toMatch(/cantidad × % de cierre/i);
  });

  it("editable: un botón Editar y uno Borrar por fila, con el nombre de la fila", () => {
    const h = html(filas, true);
    expect(h.match(/<button[^>]*>[^<]*Editar/g)).toHaveLength(2);
    expect(h.match(/<button[^>]*>[^<]*Borrar/g)).toHaveLength(2);
    expect(h).toMatch(/aria-label="Editar la fila de Prospecto Sintético a"/);
  });

  it("sin editar (fuera del equipo o versión enviada): no hay botones", () => {
    const h = html(filas, false);
    expect(h).not.toMatch(/<button/);
  });

  it("un prospecto archivado se queda y se marca", () => {
    expect(html([fila("c", "1", 10, true)], false)).toContain("(prospecto archivado)");
  });

  it("sin filas: lo dice, y los totales en $0.00", () => {
    const h = html([], true);
    expect(h).toContain("Todavía no hay filas en la proyección de esta semana.");
    expect(h).toContain("$0.00");
  });

  it("no inventa cifras: no aparece ningún monto del archivo de ejemplo", () => {
    expect(html(filas, false)).not.toContain("$1,000,000.00");
  });
});
