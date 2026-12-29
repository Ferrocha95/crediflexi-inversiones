import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as equipo from "../../../src/aplicacion/planSemanal/equipo";

/*
 * P-C-3 (decisión de Fernando del 28/12/2026): el encabezado de /plan-semanal dice
 * «Semana del plan: del … al … (la que se manda el viernes).». El gerente y el
 * director editan su propia semana pero no la envían (A1), así que para ellos esa
 * nota deja de decir «la que se manda el viernes». El EJECUTIVO sigue viendo el
 * texto de hoy. La función se lee del módulo con un acceso que no falla si todavía
 * no existe, para que la prueba falle por la aserción. Datos sintéticos.
 */

type NotaSemanaDelPlan = (rol: string) => string;
const notaSemanaDelPlan = (equipo as Record<string, unknown>).notaSemanaDelPlan as NotaSemanaDelPlan | undefined;

const PAGINA = readFileSync(path.join(process.cwd(), "src/app/(app)/plan-semanal/page.tsx"), "utf8").replace(/\r/g, "");

describe("notaSemanaDelPlan: la nota del encabezado según el rol (P-C-3)", () => {
  it("EJECUTIVO: «(la que se manda el viernes)», como hoy", () => {
    expect(notaSemanaDelPlan?.("EJECUTIVO")).toBe("(la que se manda el viernes)");
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s: una nota que no dice «la que se manda el viernes»", (rol) => {
    const nota = notaSemanaDelPlan?.(rol);
    expect(typeof nota).toBe("string");
    expect((nota ?? "").trim()).not.toBe("");
    expect(nota).not.toContain("la que se manda el viernes");
  });
});

describe("/plan-semanal: el encabezado usa la nota según el rol (P-C-3)", () => {
  it("la página ya no fija «(la que se manda el viernes)» para todos", () => {
    expect(PAGINA).not.toContain("(la que se manda el viernes).");
  });

  it("el encabezado pide la nota con el rol de la sesión", () => {
    expect(PAGINA).toMatch(/\{notaSemanaDelPlan\(usuario\.rol\)\}/);
  });
});
