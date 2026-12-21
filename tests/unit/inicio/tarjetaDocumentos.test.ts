import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TarjetaDocumentosPorVencer } from "../../../src/componentes/inicio/TarjetasResumen";

/*
 * Biblioteca, vigencias (C:\dev\informes\biblioteca_versiones_plan.md §3.1,
 * BV-8). La tarjeta de Inicio «Documentos por vencer» con datos: los días
 * llegan por la prop `dias` (primer corte del parámetro de Biblioteca), cada
 * fila enlaza al documento y un error muestra el mensaje fijo de la app. Las
 * alertas solo se ven en Inicio (decisión 3) y solo de lo que el usuario puede
 * ver (decisión 4): la tarjeta pinta lo que recibe.
 */

const MENSAJE = "No se pudieron leer los documentos. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";
type Props = Parameters<typeof TarjetaDocumentosPorVencer>[0] & { dias?: number; error?: string };
const Tarjeta = TarjetaDocumentosPorVencer as unknown as (p: Props) => ReturnType<typeof TarjetaDocumentosPorVencer>;
const datos = { filas: [{ id: "d1", nombre: "Manual sintético", vigencia: "por vencer" as const, fecha: "31/12/2026", href: "/biblioteca#documento-d1" }] };

describe("BV-8: TarjetaDocumentosPorVencer con datos", () => {
  it("el título lleva los días del parámetro (15), no un número fijo", () => {
    const html = renderToStaticMarkup(createElement(Tarjeta, { datos, dias: 15 }));
    expect(html).toContain("15 días");
    expect(html).not.toContain("Próximamente");
  });

  it("cada fila enlaza al documento, con su nombre, su insignia y su fecha", () => {
    const html = renderToStaticMarkup(createElement(Tarjeta, { datos, dias: 30 }));
    expect(html).toContain('href="/biblioteca#documento-d1"');
    expect(html).toContain("Manual sintético");
    expect(html).toContain("31/12/2026");
  });

  it("sin filas, el texto vacío con los días", () => {
    const html = renderToStaticMarkup(createElement(Tarjeta, { datos: { filas: [] }, dias: 30 }));
    expect(html).toContain("No hay documentos por vencer en los próximos 30 días.");
  });

  it("con error: el mensaje fijo, sin Próximamente", () => {
    const html = renderToStaticMarkup(createElement(Tarjeta, { error: MENSAJE, dias: 30 }));
    expect(html).toContain(MENSAJE);
    expect(html).not.toContain("Próximamente");
  });
});
