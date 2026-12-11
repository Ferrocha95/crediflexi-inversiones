import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Rebanada 3: la tarjeta «Plan y proyección semanal» del Envío del viernes
// (src/app/(app)/pipeline/envio/TarjetaPlanProyeccion.tsx). Solo el dueño
// envía (un botón, pregunta 1); se descarga cuando todo está enviado
// (pregunta 2); gerente y director solo ven y descargan lo enviado (pregunta 3);
// meta y captado van con el aviso de datos de ejemplo (pregunta 8).
// La confirmación del envío se prueba en la e2e. Datos sintéticos.

vi.mock("../../../src/app/(app)/plan-semanal/acciones", () => ({
  enviarPlanYProyeccion: async () => ({ ok: true, enviados: [] }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

import { TarjetaPlanProyeccion } from "../../../src/app/(app)/pipeline/envio/TarjetaPlanProyeccion";
import { MENSAJES_ENVIO_PLAN, estadoEnvioPlanYProyeccion } from "../../../src/aplicacion/envio/planYProyeccion";

const plan = (numero: number, estado: "borrador" | "enviada", bloques = 2) => ({
  id: `p${numero}`,
  numero,
  estado,
  bloques: Array.from({ length: bloques }, (_, i) => ({ id: `b${i}` })),
});
const proyeccion = (numero: number, estado: "borrador" | "enviada", filas = 3) => ({
  id: `q${numero}`,
  numero,
  estado,
  filas: Array.from({ length: filas }, (_, i) => ({ id: `f${i}` })),
});

type Versiones = { plan: ReturnType<typeof plan>[]; proyeccion: ReturnType<typeof proyeccion>[] };

function pintar(versiones: Versiones, opciones: { propio?: boolean; ejemplo?: { meta: string; captado: string } | null } = {}) {
  const ultima = <T extends { numero: number }>(vs: readonly T[]) => [...vs].sort((a, b) => b.numero - a.numero)[0] ?? null;
  const p = ultima(versiones.plan);
  const q = ultima(versiones.proyeccion);
  return renderToStaticMarkup(
    createElement(TarjetaPlanProyeccion, {
      semana: { lunes: "2026-12-14", texto: "14 DE DICIEMBRE A 18 DE DICIEMBRE 2026" },
      nombreArchivo: "PLAN Y PROYECCION SEMANAL DEL 14 AL 18 DE DICIEMBRE DEL 2026.xlsx",
      estado: estadoEnvioPlanYProyeccion(versiones),
      plan: p && { numero: p.numero, estado: p.estado, bloques: p.bloques.length },
      proyeccion: q && { numero: q.numero, estado: q.estado, filas: q.filas.length },
      propio: opciones.propio ?? true,
      ejecutivoId: "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e51",
      ejemplo: opciones.ejemplo === undefined ? { meta: "$500,000.00", captado: "$125,000.00" } : opciones.ejemplo,
    }),
  );
}

/** Botones como [texto visible, deshabilitado]. */
function botones(html: string): [string, boolean][] {
  return [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => [m[2].replace(/<[^>]+>/g, "").trim(), /\sdisabled(=|\s|>|$)/.test(m[1])]);
}
const activo = (html: string, texto: string) => botones(html).some(([t, d]) => t.includes(texto) && !d);
const existe = (html: string, texto: string) => botones(html).some(([t]) => t.includes(texto));

describe("TarjetaPlanProyeccion: el dueño", () => {
  it("con los dos en borrador: ve «Enviar plan y proyección» y no puede descargar todavía", () => {
    const html = pintar({ plan: [plan(1, "borrador")], proyeccion: [proyeccion(1, "borrador")] });
    expect(activo(html, "Enviar plan y proyección")).toBe(true);
    expect(activo(html, "Descargar")).toBe(false);
  });

  it("con todo enviado: ve «Descargar» activo y ya no ve el botón de envío", () => {
    const html = pintar({ plan: [plan(1, "enviada")], proyeccion: [proyeccion(1, "enviada")] });
    expect(activo(html, "Descargar")).toBe(true);
    expect(existe(html, "Enviar")).toBe(false);
  });

  it("con el plan vacío: no puede enviar y la tarjeta dice por qué", () => {
    const html = pintar({ plan: [plan(1, "borrador", 0)], proyeccion: [proyeccion(1, "borrador")] });
    expect(activo(html, "Enviar")).toBe(false);
    expect(html).toContain(MENSAJES_ENVIO_PLAN.planVacio);
  });

  it("con la proyección vacía: puede enviar y ve el aviso «va vacía»", () => {
    const html = pintar({ plan: [plan(1, "borrador")], proyeccion: [proyeccion(1, "borrador", 0)] });
    expect(activo(html, "Enviar plan y proyección")).toBe(true);
    expect(html).toContain(MENSAJES_ENVIO_PLAN.proyeccionVacia);
  });

  it("enviado con un borrador más nuevo: descarga lo enviado y ve el aviso", () => {
    const html = pintar({ plan: [plan(1, "enviada"), plan(2, "borrador")], proyeccion: [proyeccion(1, "enviada")] });
    expect(activo(html, "Descargar")).toBe(true);
    expect(html).toContain(MENSAJES_ENVIO_PLAN.borradorMasNuevo);
  });

  it("sin nada capturado: manda a capturarlo en Plan semanal", () => {
    const html = pintar({ plan: [], proyeccion: [] });
    expect(existe(html, "Enviar")).toBe(false);
    expect(html).toContain(MENSAJES_ENVIO_PLAN.planSinCapturar);
    expect(html).toMatch(/href="\/plan-semanal"/);
  });
});

describe("TarjetaPlanProyeccion: gerente o director (no es el dueño)", () => {
  it("nunca ve el botón de envío, aunque haya borradores", () => {
    const html = pintar({ plan: [plan(1, "borrador")], proyeccion: [proyeccion(1, "borrador")] }, { propio: false });
    expect(existe(html, "Enviar")).toBe(false);
  });

  it("descarga lo enviado", () => {
    const html = pintar({ plan: [plan(1, "enviada")], proyeccion: [proyeccion(1, "enviada")] }, { propio: false });
    expect(activo(html, "Descargar")).toBe(true);
  });
});

describe("TarjetaPlanProyeccion: contenido", () => {
  it("muestra el nombre del archivo y la semana del plan", () => {
    const html = pintar({ plan: [plan(1, "borrador")], proyeccion: [proyeccion(1, "borrador")] });
    expect(html).toContain("PLAN Y PROYECCION SEMANAL DEL 14 AL 18 DE DICIEMBRE DEL 2026.xlsx");
    expect(html).toContain("14 DE DICIEMBRE A 18 DE DICIEMBRE 2026");
  });

  it("el estado de cada uno va en texto, no solo en color: versión, borrador o enviada, y cuántos bloques o filas", () => {
    const html = pintar({ plan: [plan(2, "enviada", 5)], proyeccion: [proyeccion(1, "borrador", 3)] });
    expect(html).toMatch(/Plan[^<]*versión 2[^<]*enviada[^<]*5 bloques/i);
    expect(html).toMatch(/Proyección[^<]*versión 1[^<]*borrador[^<]*3 filas/i);
  });

  it("meta y captado con el aviso de datos de ejemplo (pregunta 8)", () => {
    const html = pintar({ plan: [plan(1, "borrador")], proyeccion: [proyeccion(1, "borrador")] });
    expect(html).toContain("Datos de ejemplo");
    expect(html).toContain("$500,000.00");
    expect(html).toContain("$125,000.00");
  });

  it("si no hay meta ni captado, no inventa números", () => {
    const html = pintar({ plan: [plan(1, "borrador")], proyeccion: [proyeccion(1, "borrador")] }, { ejemplo: null });
    expect(html).not.toContain("$");
  });
});
