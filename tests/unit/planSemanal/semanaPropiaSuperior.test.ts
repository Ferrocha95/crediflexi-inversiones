import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as equipo from "../../../src/aplicacion/planSemanal/equipo";

/*
 * Decisión de Fernando del 27/12/2026 (revierte la decisión 1 del 15/12/2026 en
 * la base, migración 20261227120000): el EJECUTIVO, el gerente y el director
 * activos tienen semana propia y la editan en /plan-semanal. Enviar sigue siendo
 * solo del EJECUTIVO (A1, P-DG-3). Las guardias y AVISO_SEMANA_PROPIA se quedan
 * (P-C-2, 28/12/2026): solo las alcanza un rol sin semana propia, que muestra el
 * aviso «Cada ejecutivo llena su plan semanal», sin «Copiar la semana anterior»
 * ni rejilla ni formulario.
 * Las funciones se leen del módulo con un acceso que no falla si todavía no
 * existen, para que la prueba falle por la aserción. Datos sintéticos.
 */

type TieneSemanaPropia = (rol: string) => boolean;
const tieneSemanaPropia = (equipo as Record<string, unknown>).tieneSemanaPropia as TieneSemanaPropia | undefined;
const AVISO = (equipo as Record<string, unknown>).AVISO_SEMANA_PROPIA as { titulo: string; detalle: string } | undefined;

const PAGINA = readFileSync(path.join(process.cwd(), "src/app/(app)/plan-semanal/page.tsx"), "utf8").replace(/\r/g, "");

/** Texto de la función de la sección (desde su declaración hasta la siguiente función de nivel superior). */
function seccion(nombre: string): string {
  const inicio = PAGINA.indexOf(`async function ${nombre}(`);
  if (inicio < 0) return "";
  const fin = PAGINA.indexOf("\nasync function ", inicio + 1);
  const fin2 = PAGINA.indexOf("\nexport default", inicio + 1);
  const cortes = [fin, fin2].filter((i) => i > 0);
  return PAGINA.slice(inicio, cortes.length > 0 ? Math.min(...cortes) : undefined);
}

/** El bloque del aviso: desde la revisión del rol hasta `const editable`. "" si no hay revisión antes de editable. */
function bloqueAviso(nombre: string): string {
  const s = seccion(nombre);
  const guarda = s.search(/if \(propia && !tieneSemanaPropia\(usuario\.rol\)\)/);
  const editable = s.indexOf("const editable =");
  if (guarda < 0 || editable < 0 || guarda > editable) return "";
  return s.slice(guarda, editable);
}

describe("tieneSemanaPropia: el EJECUTIVO, el gerente y el director tienen plan y proyección propios (27/12/2026)", () => {
  it("EJECUTIVO sí", () => {
    expect(tieneSemanaPropia?.("EJECUTIVO")).toBe(true);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s sí", (rol) => {
    expect(tieneSemanaPropia?.(rol)).toBe(true);
  });

  it.each(["EXTERNO", "OTRO"])("%s no (el externo no tiene plan ni proyección)", (rol) => {
    expect(tieneSemanaPropia?.(rol)).toBe(false);
  });

  it("el aviso dice «Cada ejecutivo llena su plan semanal» y explica cómo ver al equipo", () => {
    expect(AVISO?.titulo).toBe("Cada ejecutivo llena su plan semanal");
    expect(AVISO?.detalle).toMatch(/selector «Ejecutivo»/);
  });
});

describe("/plan-semanal: la guardia y el aviso se quedan para un rol sin semana propia (P-C-2)", () => {
  it.each(["SeccionProyeccion", "SeccionPlan"])("%s revisa el rol antes de decidir si se edita", (nombre) => {
    expect(bloqueAviso(nombre)).not.toBe("");
  });

  it.each(["SeccionProyeccion", "SeccionPlan"])("%s, semana propia de un rol sin semana propia: el aviso y nada para editar", (nombre) => {
    const b = bloqueAviso(nombre);
    expect(b).toMatch(/AVISO_SEMANA_PROPIA\.titulo/);
    expect(b).toMatch(/return\s*\(/);
    for (const componente of ["BotonCopiarSemana", "RejillaPlanEditable", "FormularioProyeccion", "TablaProyeccionGuardada", "BotonVersionNueva"]) {
      expect(b, componente).not.toContain(`<${componente}`);
    }
  });

  it("en la proyección, el aviso deja el selector «Ejecutivo» para elegir a alguien del equipo", () => {
    expect(bloqueAviso("SeccionProyeccion")).toMatch(/revisa && <SelectorDuenoProyeccion opciones=\{opciones\} actual=""/);
  });

  it("no regresión: la semana del equipo y la del ejecutivo siguen con puedeEditarSeccion", () => {
    expect(PAGINA.match(/const editable = puedeEditarSeccion\(\{ propia, enEquipo, estado: ultima\?\.estado \?\? null \}\);/g) ?? []).toHaveLength(2);
  });
});
