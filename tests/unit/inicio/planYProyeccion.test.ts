import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { planDeHoy, proyeccionDeLaSemana } from "../../../src/aplicacion/inicio/planYProyeccion";
import type { BloqueGuardado } from "../../../src/aplicacion/planSemanal/plan";
import type { FilaGuardada } from "../../../src/aplicacion/planSemanal/proyeccion";

/*
 * Rebanada 5, tramo 1 (C:\dev\informes\rebanada5_plan.md): cálculo de las
 * tarjetas «Plan de hoy» y «Proyección de la semana» de Inicio. Decisiones de
 * Fernando (14/12/2026):
 * - P1: se usa la última versión ENVIADA (no el borrador);
 * - P2: plan y proyección son de la SEMANA ACTUAL (quien llama pasa sus versiones);
 * - P3: la tarjeta lleva solo el total SIMPLE;
 * - P5: «¿Dónde?» como en /plan-semanal, es decir, el valor de la base (SUCURSAL…);
 * - P6: «N inversionistas» cuenta inversionistas DISTINTOS, no filas.
 * Hoy: miércoles 16 de diciembre de 2026; semana del 14 al 18. Todo sintético.
 */
const HOY = "2026-12-16";
const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" } as const;

const bloque = (fecha: string, hora: string, donde: string, que: string): BloqueGuardado => ({
  id: `b-${fecha}-${hora}`,
  fecha,
  hora,
  donde,
  que,
});

const fila = (id: string, prospectoId: string, inversionista: string, cantidad: string, cierre = "50"): FilaGuardada => ({
  id,
  prospectoId,
  inversionista,
  fecha: "2026-12-15",
  cantidad: new Decimal(cantidad),
  cierre: new Decimal(cierre),
  prospectoArchivado: false,
});

type Estado = "borrador" | "enviada";
const vPlan = (numero: number, estado: Estado, bloques: BloqueGuardado[]) => ({ id: `vp-${numero}`, numero, estado, bloques });
const vProy = (numero: number, estado: Estado, filas: FilaGuardada[]) => ({ id: `vy-${numero}`, numero, estado, filas });

describe("planDeHoy: bloques de hoy de la última versión enviada", () => {
  it("solo los bloques con la fecha de hoy, en orden de hora, con «¿Dónde?» y «Qué» como los guarda la base", () => {
    const r = planDeHoy(
      [
        vPlan(1, "enviada", [
          bloque("2026-12-15", "09:00", "CAMPO", "LLAMADAS"),
          bloque(HOY, "13:00", "COMIDA", "COMIDA"),
          bloque(HOY, "09:00", "SUCURSAL", "GESTION CARTERA"),
          bloque("2026-12-17", "10:00", "SUCURSAL", "CARTA INVITACION"),
          bloque(HOY, "11:00", "CAMPO", "CARTA INVITACION"),
        ]),
      ],
      HOY,
    );
    expect(r).toEqual({
      bloques: [
        { hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
        { hora: "11:00", donde: "CAMPO", que: "CARTA INVITACION" },
        { hora: "13:00", donde: "COMIDA", que: "COMIDA" },
      ],
    });
  });

  it("P1: usa la última versión ENVIADA aunque después haya un borrador más nuevo", () => {
    const r = planDeHoy(
      [
        vPlan(1, "enviada", [bloque(HOY, "09:00", "SUCURSAL", "GESTION CARTERA")]),
        vPlan(2, "enviada", [bloque(HOY, "10:00", "CAMPO", "LLAMADAS")]),
        vPlan(3, "borrador", [bloque(HOY, "12:00", "COMIDA", "COMIDA")]),
      ],
      HOY,
    );
    expect(r.bloques).toEqual([{ hora: "10:00", donde: "CAMPO", que: "LLAMADAS" }]);
  });

  it("P1: no depende del orden en que lleguen las versiones (elige la enviada de número mayor)", () => {
    const r = planDeHoy(
      [
        vPlan(2, "enviada", [bloque(HOY, "10:00", "CAMPO", "LLAMADAS")]),
        vPlan(1, "enviada", [bloque(HOY, "09:00", "SUCURSAL", "GESTION CARTERA")]),
      ],
      HOY,
    );
    expect(r.bloques).toEqual([{ hora: "10:00", donde: "CAMPO", que: "LLAMADAS" }]);
  });

  it("sin versión enviada (solo borrador, o ninguna): lista vacía", () => {
    expect(planDeHoy([vPlan(1, "borrador", [bloque(HOY, "09:00", "SUCURSAL", "LLAMADAS")])], HOY)).toEqual({ bloques: [] });
    expect(planDeHoy([], HOY)).toEqual({ bloques: [] });
  });

  it("sin bloques hoy, y en sábado o domingo (el plan es de lunes a viernes): lista vacía", () => {
    const versiones = [vPlan(1, "enviada", [bloque("2026-12-15", "09:00", "SUCURSAL", "LLAMADAS")])];
    expect(planDeHoy(versiones, HOY)).toEqual({ bloques: [] });
    expect(planDeHoy(versiones, "2026-12-19")).toEqual({ bloques: [] });
    expect(planDeHoy(versiones, "2026-12-20")).toEqual({ bloques: [] });
  });
});

describe("proyeccionDeLaSemana: total simple de la última versión enviada", () => {
  it("total simple con decimal.js y centavos exactos (0.10 + 0.20 + 1,000,000.07 en number daría error de redondeo)", () => {
    const r = proyeccionDeLaSemana(
      [vProy(1, "enviada", [fila("f1", "p1", "Ana Sintética", "0.10"), fila("f2", "p2", "Beto Sintético", "0.20"), fila("f3", "p3", "Carla Sintética", "1000000.07")])],
      SEMANA,
    );
    expect(r?.total).toBe("$1,000,000.37");
  });

  it("P3: el total es el SIMPLE (suma de cantidades), no el ponderado por % de cierre", () => {
    const r = proyeccionDeLaSemana(
      [vProy(1, "enviada", [fila("f1", "p1", "Ana Sintética", "2000", "30"), fila("f2", "p2", "Beto Sintético", "1000", "50")])],
      SEMANA,
    );
    expect(r?.total).toBe("$3,000.00");
  });

  it("P6: cuenta inversionistas DISTINTOS, no filas (un prospecto con dos filas cuenta una vez)", () => {
    const r = proyeccionDeLaSemana(
      [
        vProy(1, "enviada", [
          fila("f1", "p1", "Ana Sintética", "1000"),
          fila("f2", "p1", "Ana Sintética", "500"),
          fila("f3", "p2", "Beto Sintético", "700"),
        ]),
      ],
      SEMANA,
    );
    expect(r?.detalle).toBe("2 inversionistas");
    expect(r?.total).toBe("$2,200.00");
  });

  it("un solo inversionista: «1 inversionista», en singular", () => {
    const r = proyeccionDeLaSemana([vProy(1, "enviada", [fila("f1", "p1", "Ana Sintética", "1000"), fila("f2", "p1", "Ana Sintética", "1")])], SEMANA);
    expect(r?.detalle).toBe("1 inversionista");
  });

  it("P1: usa la última versión ENVIADA, no el borrador más nuevo", () => {
    const r = proyeccionDeLaSemana(
      [
        vProy(2, "enviada", [fila("f2", "p2", "Beto Sintético", "200")]),
        vProy(1, "enviada", [fila("f1", "p1", "Ana Sintética", "100")]),
        vProy(3, "borrador", [fila("f3", "p3", "Carla Sintética", "999999")]),
      ],
      SEMANA,
    );
    expect(r).toMatchObject({ total: "$200.00", detalle: "1 inversionista" });
  });

  it("la semana se escribe como en /plan-semanal: «Semana del DD/MM/AAAA al DD/MM/AAAA»", () => {
    const r = proyeccionDeLaSemana([vProy(1, "enviada", [fila("f1", "p1", "Ana Sintética", "1000")])], SEMANA);
    expect(r?.semana).toBe("Semana del 14/12/2026 al 18/12/2026");
  });

  it("sin versión enviada (solo borrador, o ninguna): null, sin cifras inventadas", () => {
    expect(proyeccionDeLaSemana([vProy(1, "borrador", [fila("f1", "p1", "Ana Sintética", "1000")])], SEMANA)).toBeNull();
    expect(proyeccionDeLaSemana([], SEMANA)).toBeNull();
  });

  it("versión enviada sin filas: total $0.00 y «0 inversionistas»", () => {
    expect(proyeccionDeLaSemana([vProy(1, "enviada", [])], SEMANA)).toEqual({
      total: "$0.00",
      detalle: "0 inversionistas",
      semana: "Semana del 14/12/2026 al 18/12/2026",
    });
  });
});
