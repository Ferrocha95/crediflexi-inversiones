import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as Tarjetas from "../../../src/componentes/inicio/TarjetasResumen";
import {
  CARTERA_TOTAL_EJEMPLO,
  DOCUMENTOS_POR_VENCER_EJEMPLO,
  ENVIO_EJEMPLO,
  META_EJEMPLO,
  PIPELINE_ESTATUS_EJEMPLO,
  PLAN_HOY_EJEMPLO,
  PROYECCION_SEMANA_EJEMPLO,
  SEGUIMIENTOS_EJEMPLO,
  VENCIMIENTOS_EJEMPLO,
} from "../../../src/app/(app)/diseno/datosEjemplo";

const leer = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");

const TARJETAS = {
  TarjetaMeta: { titulo: "Meta del mes", ejemplo: META_EJEMPLO },
  TarjetaPipelineEstatus: { titulo: "Pipeline por estatus", ejemplo: PIPELINE_ESTATUS_EJEMPLO },
  TarjetaSeguimientos: { titulo: "Seguimientos de hoy", ejemplo: SEGUIMIENTOS_EJEMPLO },
  TarjetaProyeccionSemana: { titulo: "Proyección de la semana", ejemplo: PROYECCION_SEMANA_EJEMPLO },
  TarjetaPlanHoy: { titulo: "Plan de hoy", ejemplo: PLAN_HOY_EJEMPLO },
  TarjetaEnvioViernes: { titulo: "Envío del viernes", ejemplo: ENVIO_EJEMPLO },
  TarjetaCarteraTotal: { titulo: "Cartera total", ejemplo: CARTERA_TOTAL_EJEMPLO },
  TarjetaVencimientos: { titulo: "Vencimientos", ejemplo: VENCIMIENTOS_EJEMPLO },
  TarjetaDocumentosPorVencer: { titulo: "Documentos por vencer", ejemplo: DOCUMENTOS_POR_VENCER_EJEMPLO },
} as const;

const html = (nombre: keyof typeof TARJETAS, datos?: unknown) =>
  renderToStaticMarkup(createElement(Tarjetas[nombre] as FunctionComponent<{ datos?: unknown }>, { datos }));

describe("página de inicio (/): ningún dato inventado", () => {
  // Los datos reales vienen de la base (con la sesión del usuario); nunca de los ejemplos de /diseno.
  const pagina = leer("src/app/(app)/page.tsx");

  it("no importa datos de ejemplo ni nada de /diseno", () => {
    const importaciones = [...pagina.matchAll(/^import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(importaciones.filter((m) => /datosEjemplo|diseno/.test(m))).toEqual([]);
    expect(pagina).not.toMatch(/_EJEMPLO\b/);
  });

  // Sprint 2b, etapa E: pipeline por estatus, seguimientos de hoy y envío del
  // viernes; rebanada 5: proyección de la semana y plan de hoy; tramo 5b de
  // cartera propia: vencimientos; Biblioteca: documentos por vencer. Las otras
  // dos siguen en "Próximamente".
  const CON_DATOS = ["TarjetaPipelineEstatus", "TarjetaSeguimientos", "TarjetaEnvioViernes", "TarjetaProyeccionSemana", "TarjetaPlanHoy", "TarjetaVencimientos", "TarjetaDocumentosPorVencer"];

  it("solo las siete tarjetas reales reciben datos; las tres del pipeline salen de resumenInicio", () => {
    expect([...pagina.matchAll(/<(Tarjeta\w+) datos=/g)].map((m) => m[1]).sort()).toEqual([...CON_DATOS].sort());
    expect(pagina).toMatch(/resumenInicio\(/);
  });

  it("las otras dos tarjetas van sin datos", () => {
    const sinDatos = Object.keys(TARJETAS).filter((n) => !CON_DATOS.includes(n));
    expect(sinDatos).toHaveLength(2);
    for (const nombre of sinDatos) expect(pagina).toContain(`<${nombre} />`);
    expect(pagina.match(/<Tarjeta\w+ \/>/g)).toHaveLength(2);
  });

  it("los accesos a nueva cotización y a nuevo prospecto están activos", () => {
    expect(pagina).toMatch(/href="\/cotizador"/);
    expect(pagina).toContain("Nueva cotización");
    expect(pagina).toMatch(/href="\/pipeline\?nuevo=1"/);
    expect(pagina).toContain("Nuevo prospecto");
    expect(pagina).not.toMatch(/aria-disabled/);
  });
});

describe("tarjetas de resumen", () => {
  for (const [nombre, { titulo, ejemplo }] of Object.entries(TARJETAS) as [keyof typeof TARJETAS, (typeof TARJETAS)[keyof typeof TARJETAS]][]) {
    it(`${titulo}: sin datos dice Próximamente y no muestra cifras`, () => {
      const h = html(nombre);
      expect(h).toContain(titulo);
      expect(h).toContain("Próximamente");
      expect(h).not.toMatch(/\$|\d+%|Ejemplo/);
    });

    it(`${titulo}: con datos de ejemplo ya no dice Próximamente`, () => {
      const h = html(nombre, ejemplo);
      expect(h).toContain(titulo);
      expect(h).not.toContain("Próximamente");
    });
  }

  it("la meta de ejemplo cuadra: 1,550,000 de 2,500,000 es 62 %", () => {
    expect(META_EJEMPLO).toMatchObject({ fraccion: 0.62, porcentaje: "62%", logrado: "$1,550,000.00", meta: "$2,500,000.00" });
  });

  it("Seguimientos de hoy: el título lleva el conteo y los vencidos solo si hay", () => {
    const fila = { id: "s1", nombre: "Prospecto Ejemplo Uno", estatus: "INTERESADO" as const, nota: "" };
    expect(html("TarjetaSeguimientos", { filas: [fila], vencidos: 3 })).toContain("Seguimientos de hoy (1) · 3 vencidos");
    expect(html("TarjetaSeguimientos", { filas: [fila], vencidos: 1 })).toContain("Seguimientos de hoy (1) · 1 vencido");
    const sinVencidos = html("TarjetaSeguimientos", { filas: [], vencidos: 0 });
    expect(sinVencidos).toContain("Seguimientos de hoy (0)");
    expect(sinVencidos).not.toContain("vencido");
  });

  it("Envío del viernes: el pipeline dice Listo o Con avisos; Pendiente solo para plan y proyección", () => {
    const h = html("TarjetaEnvioViernes", {
      fecha: "Viernes 20 de noviembre de 2026",
      archivos: [
        { nombre: "PIPELINE_NOVIEMBRE.xlsx", estado: "con_avisos" },
        { nombre: "Plan y proyección semanal", estado: "pendiente" },
      ],
    });
    expect(h).toMatch(/PIPELINE_NOVIEMBRE\.xlsx.*Con avisos/);
    expect(h.match(/Pendiente/g)).toHaveLength(1);
    expect(h).toMatch(/Plan y proyección semanal.*Pendiente/);
  });

  it("los nombres de los seguimientos de ejemplo dicen «Ejemplo»", () => {
    for (const f of SEGUIMIENTOS_EJEMPLO.filas) expect(f.nombre).toMatch(/Ejemplo/);
  });
});
