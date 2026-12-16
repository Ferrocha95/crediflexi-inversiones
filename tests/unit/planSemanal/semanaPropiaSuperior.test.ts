import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as equipo from "../../../src/aplicacion/planSemanal/equipo";

/*
 * Decisión 1 de Fernando (15/12/2026, revisión visual E1): en /plan-semanal, al
 * gerente y a la directora no se les ofrece plan propio. Su semana propia
 * muestra el aviso «Cada ejecutivo llena su plan semanal», sin «Copiar la
 * semana anterior» ni rejilla ni formulario. El selector sigue sirviendo para
 * elegir a un ejecutivo del equipo. Es la misma regla que la base
 * (migración 20261215130000: solo el EJECUTIVO crea su propia semana).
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

describe("tieneSemanaPropia: solo el EJECUTIVO tiene plan y proyección propios (decisión 1)", () => {
  it("EJECUTIVO sí", () => {
    expect(tieneSemanaPropia?.("EJECUTIVO")).toBe(true);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s no", (rol) => {
    expect(tieneSemanaPropia?.(rol)).toBe(false);
  });

  it("el aviso dice «Cada ejecutivo llena su plan semanal» y explica cómo ver al equipo", () => {
    expect(AVISO?.titulo).toBe("Cada ejecutivo llena su plan semanal");
    expect(AVISO?.detalle).toMatch(/selector «Ejecutivo»/);
  });
});

describe("/plan-semanal: la semana propia del gerente y la directora muestra el aviso (decisión 1, E1)", () => {
  it.each(["SeccionProyeccion", "SeccionPlan"])("%s revisa el rol antes de decidir si se edita", (nombre) => {
    expect(bloqueAviso(nombre)).not.toBe("");
  });

  it.each(["SeccionProyeccion", "SeccionPlan"])("%s, semana propia sin rol de ejecutivo: el aviso y nada para editar", (nombre) => {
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
