import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TarjetaPlanHoy, TarjetaProyeccionSemana } from "../../../src/componentes/inicio/TarjetasResumen";

/*
 * Rebanada 5, tramo 2a (§11 de C:\dev\informes\rebanada5_plan.md): cómo se ven
 * las tarjetas «Plan de hoy» y «Proyección de la semana» en cada estado que
 * arma src/aplicacion/inicio/tarjetasPlan.ts. Textos aprobados por Fernando
 * (14/12/2026): Q3, Q4 y Q7. Sin `datos` siguen en «Próximamente» (lo cubre
 * tests/unit/inicio/pagina.test.ts). Todo sintético.
 */

const html = (Componente: unknown, datos: unknown) =>
  renderToStaticMarkup(createElement(Componente as FunctionComponent<{ datos?: unknown }>, { datos }));

describe("TarjetaPlanHoy por estado", () => {
  it("con datos: hora, ¿dónde? y qué tal como los guarda la base (P5), sin «Próximamente»", () => {
    const h = html(TarjetaPlanHoy, {
      estado: "datos",
      bloques: [
        { hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
        { hora: "11:00", donde: "CAMPO", que: "CARTA INVITACION" },
      ],
    });
    expect(h).toMatch(/09:00.*SUCURSAL.*GESTION CARTERA.*11:00.*CAMPO.*CARTA INVITACION/);
    expect(h).not.toContain("Próximamente");
  });

  it("Q4: sin plan enviado: «No hay plan enviado para esta semana.»", () => {
    const h = html(TarjetaPlanHoy, { estado: "sin_plan_enviado" });
    expect(h).toContain("No hay plan enviado para esta semana.");
    expect(h).not.toContain("No hay actividades planeadas para hoy.");
    expect(h).not.toContain("Próximamente");
  });

  it("Q4: con plan enviado y sin bloques hoy: «No hay actividades planeadas para hoy.»", () => {
    const h = html(TarjetaPlanHoy, { estado: "sin_bloques_hoy" });
    expect(h).toContain("No hay actividades planeadas para hoy.");
    expect(h).not.toContain("No hay plan enviado para esta semana.");
    expect(h).not.toContain("Próximamente");
  });

  it("P9/Q7: error: aviso con role=alert, título «No se pudo leer el plan de hoy» y el mensaje", () => {
    const mensaje = "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
    const h = html(TarjetaPlanHoy, { estado: "error", mensaje });
    expect(h).toContain('role="alert"');
    expect(h).toContain("No se pudo leer el plan de hoy");
    expect(h).toContain(mensaje);
    expect(h).not.toContain("Próximamente");
  });
});

describe("TarjetaProyeccionSemana por estado", () => {
  const datos = {
    estado: "datos",
    semana: "Semana del 14/12/2026 al 18/12/2026",
    total: "$2,200.30",
    detalle: "2 inversionistas",
    desglose: [
      { inversionista: "Ana Sintética", cantidad: "$1,500.30" },
      { inversionista: "Beto Sintético", cantidad: "$700.00" },
    ],
  };

  it("con datos: semana visible, total simple, inversionistas y una línea por inversionista con su cantidad (Q2)", () => {
    const h = html(TarjetaProyeccionSemana, datos);
    expect(h).toContain("Semana del 14/12/2026 al 18/12/2026");
    expect(h).toContain("2 inversionistas");
    expect(h).toMatch(/<li[^>]*>(?:(?!<\/li>).)*Ana Sintética(?:(?!<\/li>).)*\$1,500\.30(?:(?!<\/li>).)*<\/li>/);
    expect(h).toMatch(/<li[^>]*>(?:(?!<\/li>).)*Beto Sintético(?:(?!<\/li>).)*\$700\.00(?:(?!<\/li>).)*<\/li>/);
    expect(h).not.toContain("Próximamente");
  });

  it("Q2: sin ponderado (ni %), y sin enlace a /plan-semanal (otra semana)", () => {
    const h = html(TarjetaProyeccionSemana, datos);
    // Solo el texto visible: NumeroAnimado usa translateY(-N%) en su estilo, que no es un ponderado.
    const texto = h.replace(/<[^>]*>/g, " ");
    expect(texto).not.toMatch(/\d+\s*%/);
    expect(h).not.toContain("/plan-semanal");
  });

  it("P13/Q3: sin datos: la semana y «Sin datos: no hay una proyección enviada para esta semana.», sin cifras", () => {
    const h = html(TarjetaProyeccionSemana, { estado: "sin_datos", semana: "Semana del 14/12/2026 al 18/12/2026" });
    expect(h).toContain("Semana del 14/12/2026 al 18/12/2026");
    expect(h).toContain("Sin datos: no hay una proyección enviada para esta semana.");
    expect(h).not.toContain("$");
    expect(h).not.toContain("Próximamente");
  });

  it("P9/Q7: error: aviso con role=alert, título «No se pudo leer la proyección de la semana» y el mensaje", () => {
    const mensaje = "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
    const h = html(TarjetaProyeccionSemana, { estado: "error", mensaje });
    expect(h).toContain('role="alert"');
    expect(h).toContain("No se pudo leer la proyección de la semana");
    expect(h).toContain(mensaje);
    expect(h).not.toContain("$");
    expect(h).not.toContain("Próximamente");
  });
});
