import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { envioDeLaSemana } from "../../../src/aplicacion/envio/envio";
import * as vista from "../../../src/aplicacion/envio/vista";
import { destinosVisibles } from "../../../src/componentes/estructura/navegacion";

/*
 * Decisión 3 de Fernando (15/12/2026, revisión visual E2 y E3): al externo se
 * le quita el Envío del viernes. Sin entrada de menú, la ruta /pipeline/envio
 * lo manda a Inicio y no se le pasa ningún archivo del plan ni de la
 * proyección. Las funciones nuevas se leen del módulo con un acceso que no
 * falla si todavía no existen, para que la prueba falle por la aserción.
 * Datos sintéticos.
 */

const v = vista as Record<string, unknown>;
const puedeVerEnvioViernes = v.puedeVerEnvioViernes as ((u: { rol: string }) => boolean) | undefined;
const MENSAJE = v.MENSAJE_SIN_ENVIO_VIERNES as string | undefined;
const estadoArchivos = vista.estadoArchivos as unknown as (...a: unknown[]) => { clave: string }[];

const EXTERNO = { id: "x-1", nombre: "Externo Sintético", rol: "EXTERNO" };
const PAGINA = readFileSync(path.join(process.cwd(), "src/app/(app)/pipeline/envio/page.tsx"), "utf8").replace(/\r/g, "");

describe("puedeVerEnvioViernes: el externo no tiene Envío del viernes (decisión 3)", () => {
  it("EXTERNO no", () => {
    expect(puedeVerEnvioViernes?.({ rol: "EXTERNO" })).toBe(false);
  });

  it.each(["EJECUTIVO", "GERENTE", "DIRECTOR_REGIONAL"])("no regresión: %s sí", (rol) => {
    expect(puedeVerEnvioViernes?.({ rol })).toBe(true);
  });
});

describe("elegirEjecutivo con el externo (E2)", () => {
  it("el mensaje dice que su cuenta no tiene envío del viernes, en español claro", () => {
    expect(MENSAJE).toBe("Tu cuenta no tiene envío del viernes. Si crees que es un error, avisa a tu gerente.");
  });

  it.each([null, "x-1", "e-1"])("con pedido %s, no elige a nadie y da ese mensaje (no «Elige un ejecutivo»)", (pedido) => {
    expect(vista.elegirEjecutivo(EXTERNO, [{ id: "e-1", nombre: "Ejecutiva Sintética" }], pedido)).toEqual({ ok: false, mensaje: MENSAJE ?? "falta el mensaje" });
  });
});

describe("estadoArchivos sin el archivo del plan y la proyección (E3)", () => {
  const envio = envioDeLaSemana("2026-12-16");

  it("con conPlanSemanal = false, solo queda el pipeline", () => {
    expect(estadoArchivos(envio, null, null, false).map((a) => a.clave)).toEqual(["pipeline"]);
  });

  it("no regresión: por omisión siguen los dos archivos", () => {
    expect(estadoArchivos(envio, null, null).map((a) => a.clave)).toEqual(["pipeline", "plan_y_proyeccion"]);
  });
});

describe("/pipeline/envio: el externo va a Inicio y no recibe archivos del plan (E2, E3)", () => {
  it("revisa el rol justo después de exigirUsuario y redirige a Inicio", () => {
    expect(PAGINA).toMatch(/import \{ redirect \} from "next\/navigation";/);
    expect(PAGINA).toMatch(/const usuario = await exigirUsuario\(\);\n\s*(\/\/[^\n]*\n\s*)*if \(!puedeVerEnvioViernes\(usuario\)\) redirect\("\/"\);/);
  });

  it("la redirección va antes de cualquier lectura (lista de ejecutivos o prospectos)", () => {
    const i = PAGINA.indexOf("redirect(\"/\")");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(PAGINA.indexOf("leerParametrosPipeline()"));
    expect(i).toBeLessThan(PAGINA.indexOf("esSuperiorEnPipeline(usuario.rol)"));
  });

  it("los archivos y la tarjeta del plan dependen de puedeVerPlanSemanal", () => {
    expect(PAGINA).toMatch(/const conPlanSemanal = puedeVerPlanSemanal\(usuario\);/);
    expect(PAGINA).toMatch(/archivos=\{estadoArchivos\(envio, revision, estadoPlan, conPlanSemanal\)\}/);
    expect(PAGINA).toMatch(/planProyeccion=\{\s*conPlanSemanal && eleccion\.ok && estadoPlan !== null/);
  });

  it("menú: el externo no tiene ninguna entrada hacia /pipeline/envio", () => {
    expect(destinosVisibles({ rol: "EXTERNO", sistemas: false }).map((d) => d.ruta).filter((r) => r.startsWith("/pipeline/envio"))).toEqual([]);
  });
});

describe("decisión 3: el externo no ve accesos al Envío del viernes", () => {
  const leer = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8").replace(/\r/g, "");

  it("Pipeline: el botón «Envío del viernes» depende de la prop conEnvio", () => {
    const pipeline = leer("src/app/(app)/pipeline/Pipeline.tsx");
    expect(pipeline).toMatch(/readonly conEnvio: boolean;/);
    expect(pipeline).toMatch(/\{conEnvio && \(\s*<Link\s+href="\/pipeline\/envio"/);
  });

  it("la página del pipeline pasa conEnvio con puedeVerEnvioViernes", () => {
    expect(leer("src/app/(app)/pipeline/page.tsx")).toMatch(/conEnvio=\{puedeVerEnvioViernes\(usuario\)\}/);
  });
});

