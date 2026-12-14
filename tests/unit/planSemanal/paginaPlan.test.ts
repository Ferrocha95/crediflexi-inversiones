import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { armarRejilla, type BloqueGuardado } from "../../../src/aplicacion/planSemanal/plan";
import { RejillaPlanEditable } from "../../../src/componentes/planSemanal/RejillaPlanEditable";
import { TablaPlanGuardado } from "../../../src/componentes/planSemanal/TablaPlanGuardado";

// Rebanada 2: /plan-semanal muestra el plan GUARDADO (de la base, semana del plan)
// en la sección «Plan de lunes a viernes». Solo el dueño de un borrador edita la
// rejilla; gerente, director y versiones anteriores la ven sin controles.
// Datos sintéticos; las listas de prueba son las de la semilla 0.9.6.

const leer = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const PAGINA = "src/app/(app)/plan-semanal/page.tsx";

const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" };
const HORAS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];
const LUGARES = ["SUCURSAL", "CAMPO", "COMIDA"];
const TAREAS = ["GESTION CARTERA", "CARTA INVITACION", "COMIDA", "LLAMADAS"];
const bloques: BloqueGuardado[] = [
  { id: "b1", fecha: "2026-12-14", hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
  { id: "b2", fecha: "2026-12-18", hora: "18:00", donde: "CAMPO", que: "LLAMADAS" },
];

describe("página /plan-semanal: sección del plan", () => {
  const pagina = leer(PAGINA);

  it("tiene la sección «Plan de lunes a viernes» con id plan", () => {
    expect(pagina).toMatch(/id=["']plan["']/);
    expect(pagina).toContain("Plan de lunes a viernes");
  });

  it("lee el plan de la base para la semana del plan, no del archivo de ejemplo", () => {
    expect(pagina).toMatch(/from\s+["'][^"']*servidor\/planSemanal\/plan["']/);
    expect(pagina).toMatch(/leerVersionesPlan\(/);
    expect(pagina).toMatch(/leerParametrosPlan\(/);
    expect(pagina).not.toMatch(/plan\.horas\b/);
  });

  it("el dueño o su superior, en un borrador, ven la rejilla editable y el botón de copiar; los demás, la tabla", () => {
    expect(pagina).toMatch(/<RejillaPlanEditable\b/);
    expect(pagina).toMatch(/<BotonCopiarSemana\b/);
    expect(pagina).toMatch(/<TablaPlanGuardado\b/);
    // editable sale SOLO de puedeEditarSeccion, en las dos secciones, con el estado de la última versión.
    expect(pagina.match(/const editable = puedeEditarSeccion\(\{ propia, enEquipo, estado: ultima\?\.estado \?\? null \}\);/g) ?? []).toHaveLength(2);
    expect(pagina).not.toMatch(/const editable = (?!puedeEditarSeccion\()/);
    // La rejilla y el botón de copiar solo se pintan cuando editable es verdadero.
    expect(pagina).toMatch(/\{editable \? \(\s*<>\s*<BotonCopiarSemana\b[^>]*\/>\s*<RejillaPlanEditable\b/);
  });

  it("el aviso de datos de ejemplo ya no dice que el plan de lunes a viernes sale del archivo", () => {
    expect(pagina).toContain("La meta mensual y lo captado salen de un archivo de ejemplo");
  });

  it("no hay una ruta nueva para el plan (sin entrada aparte en el menú)", () => {
    const rutas = readFileSync(path.join(process.cwd(), "src/componentes/estructura/navegacion.ts"), "utf8");
    expect(rutas).not.toContain("/plan-semanal#plan");
  });
});

describe("TablaPlanGuardado (solo lectura)", () => {
  const html = renderToStaticMarkup(createElement(TablaPlanGuardado, { rejilla: armarRejilla(SEMANA, HORAS, bloques) }));

  it("pinta días por horas: 5 encabezados de día y 10 de hora", () => {
    expect(html.match(/<th scope="col"/g)).toHaveLength(6);
    expect(html.match(/<th scope="row"/g)).toHaveLength(10);
    expect(html).toContain("9:00");
    expect(html).toContain("18:00");
  });

  it("muestra QUÉ y ¿DÓNDE? de cada bloque, y «Libre» en las demás celdas", () => {
    expect(html).toContain("GESTION CARTERA");
    expect(html).toContain("LLAMADAS");
    expect(html.match(/Libre/g)).toHaveLength(48);
  });

  it("no tiene botones ni controles", () => {
    expect(html).not.toMatch(/<button|<select|<input/);
  });
});

describe("RejillaPlanEditable (dueño)", () => {
  const html = renderToStaticMarkup(
    createElement(RejillaPlanEditable, { rejilla: armarRejilla(SEMANA, HORAS, bloques), lugares: LUGARES, tareas: TAREAS }),
  );

  it("dos selectores por bloque (¿dónde? y qué), más el selector de día del celular", () => {
    expect(html.match(/<select/g)).toHaveLength(50 * 2 + 1);
  });

  it("cada selector tiene su etiqueta accesible con día y hora", () => {
    expect(html).toContain('aria-label="Lunes 9:00, ¿dónde?"');
    expect(html).toContain('aria-label="Viernes 18:00, qué"');
  });

  it("las opciones salen de las listas recibidas (la semilla), más la opción libre", () => {
    for (const l of LUGARES) expect(html).toContain(`<option value="${l}">`);
    for (const t of TAREAS) expect(html).toContain(`<option value="${t}">`);
    expect(html).toContain("¿Dónde? (libre)");
    expect(html).not.toContain("OFICINA");
  });

  it("los bloques guardados vienen elegidos", () => {
    expect(html).toMatch(/<option value="GESTION CARTERA" selected="">/);
    expect(html).toMatch(/<option value="CAMPO" selected="">/);
  });

  it("anuncia lo que pasa en una región aria-live", () => {
    expect(html).toMatch(/role="status" aria-live="polite"/);
  });
});
