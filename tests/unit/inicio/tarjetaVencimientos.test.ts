import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TarjetaVencimientos } from "../../../src/componentes/inicio/TarjetasResumen";

/*
 * Cartera propia, tramo 5b (C:\dev\informes\cartera_propia_tramo5b_plan.md §3,
 * V-10): la tarjeta de vencimientos de Inicio. El número de días llega como
 * prop (`dias`, del primer corte del parámetro); ningún 30 escrito en el
 * componente (regla 4). Para el superior cada fila lleva el ejecutivo, y cada
 * fila enlaza a la ficha del cliente. Todo sintético.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const html = (props: any) => renderToStaticMarkup(createElement(TarjetaVencimientos as any, props));

const FILA = { id: "i1", clienteId: "c1", nombre: "Cliente Sintético Uno", monto: "$25,000.00", fecha: "25/12/2026" };

describe("V-10: TarjetaVencimientos con los días del parámetro", () => {
  it("el título y el texto vacío usan `dias` (15), no 30", () => {
    const h = html({ datos: { filas: [] }, dias: 15 });
    expect(h).toContain("Vencimientos de los próximos 15 días");
    expect(h).toContain("No hay vencimientos en los próximos 15 días");
    expect(h).not.toContain("30 días");
  });

  it("cada fila enlaza a la ficha del cliente", () => {
    const h = html({ datos: { filas: [FILA] }, dias: 30 });
    expect(h).toContain('href="/clientes/c1"');
    expect(h).toContain("Cliente Sintético Uno");
    expect(h).toContain("Vence el 25/12/2026");
  });

  it("para el superior, la fila muestra el nombre del ejecutivo", () => {
    const h = html({ datos: { filas: [{ ...FILA, ejecutivo: "Ana Alfa" }] }, dias: 30 });
    expect(h).toContain("Ana Alfa");
  });

  it("con error, el mensaje fijo y sin Próximamente", () => {
    const mensaje = "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";
    const h = html({ error: mensaje, dias: 30 });
    expect(h).toContain(mensaje);
    expect(h).not.toContain("Próximamente");
  });
});
