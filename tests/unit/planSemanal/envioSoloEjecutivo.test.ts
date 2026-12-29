import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * No regresión de A1 en la app (P-DG-3, decisión de Fernando del 28/12/2026):
 * aunque el gerente y el director ya editan su propia semana (migración
 * 20261227120000), solo el EJECUTIVO envía su plan y su proyección. En la app,
 * el botón «Enviar» vive en el Envío del viernes (TarjetaPlanProyeccion) y solo
 * aparece con `propio`, que la página calcula para el EJECUTIVO dueño. La pantalla
 * /plan-semanal no tiene botón de envío. Lectura del código fuente; sin base.
 */

const leer = (ruta: string) => readFileSync(path.join(process.cwd(), ruta), "utf8").replace(/\r/g, "");
const ENVIO = leer("src/app/(app)/pipeline/envio/page.tsx");
const TARJETA = leer("src/app/(app)/pipeline/envio/TarjetaPlanProyeccion.tsx");
const PLAN = leer("src/app/(app)/plan-semanal/page.tsx");

describe("A1 en la app: el gerente y el director no ven «Enviar» (no regresión)", () => {
  it("el Envío del viernes marca como propio solo al EJECUTIVO dueño de la semana elegida", () => {
    expect(ENVIO).toContain('propio: usuario.rol === "EJECUTIVO" && eleccion.ejecutivo.id === usuario.id,');
  });

  it("el botón «Enviar» de la tarjeta solo aparece con propio", () => {
    expect(TARJETA).toMatch(/\{propio && estado\.puedeEnviar && !confirmando && \(/);
  });

  it("/plan-semanal no envía: no importa enviarPlanYProyeccion ni la tarjeta de envío", () => {
    expect(PLAN).not.toContain("enviarPlanYProyeccion");
    expect(PLAN).not.toContain("TarjetaPlanProyeccion");
  });
});
