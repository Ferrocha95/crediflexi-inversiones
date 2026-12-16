import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  estadoTarjetaPlan,
  estadoTarjetaProyeccion,
  puedeVerPlanEnInicio,
  semanaDeInicio,
} from "../../../src/aplicacion/inicio/tarjetasPlan";
import type { BloqueGuardado } from "../../../src/aplicacion/planSemanal/plan";
import type { FilaGuardada } from "../../../src/aplicacion/planSemanal/proyeccion";

/*
 * Rebanada 5, tramo 2a (§11 de C:\dev\informes\rebanada5_plan.md): quién ve las
 * tarjetas «Plan de hoy» y «Proyección de la semana» de Inicio y qué estado
 * muestra cada una. Pura: recibe el resultado de Promise.allSettled de las
 * lecturas (que hace page.tsx con la sesión, en T2b) y el instante actual.
 * Decisiones de Fernando (14/12/2026):
 * - P7/Q1: EXTERNO no ve las tarjetas (lista permitida, como puedeVerPlataforma);
 * - P1: última versión ENVIADA; P2/Q5: semana ACTUAL en la Ciudad de México
 *   (en sábado y domingo, la que acaba de terminar);
 * - Q2: el desglose de la proyección va en la tarjeta: una línea por
 *   inversionista (P6: por prospecto) con su cantidad, más el total simple;
 * - Q4: «sin plan enviado» y «sin bloques hoy» son estados distintos;
 * - P9/Q7: si la lectura falla, estado de error con el mensaje fijo de la app,
 *   nunca el texto de la base.
 * Todo sintético.
 */

// Miércoles 16 de diciembre de 2026, 12:00 en la Ciudad de México (UTC−6).
const MIERCOLES = new Date("2026-12-16T18:00:00Z");
// Sábado 19 y domingo 20 de diciembre: la semana que acaba de terminar es la del 14 al 18.
const SABADO = new Date("2026-12-19T18:00:00Z");
const DOMINGO_NOCHE = new Date("2026-12-21T05:30:00Z"); // domingo 20, 23:30 en la Ciudad de México
const LUNES = new Date("2026-12-21T18:00:00Z");

const MENSAJE_PLAN = "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
const MENSAJE_PROYECCION = "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";

const bloque = (fecha: string, hora: string, donde = "SUCURSAL", que = "GESTION CARTERA"): BloqueGuardado => ({
  id: `b-${fecha}-${hora}`,
  fecha,
  hora,
  donde,
  que,
});

const fila = (id: string, prospectoId: string, inversionista: string, cantidad: string): FilaGuardada => ({
  id,
  prospectoId,
  inversionista,
  fecha: "2026-12-15",
  cantidad: new Decimal(cantidad),
  cierre: new Decimal("50"),
  prospectoArchivado: false,
});

type Estado = "borrador" | "enviada";
const vPlan = (numero: number, estado: Estado, bloques: BloqueGuardado[]) => ({ id: `vp-${numero}`, numero, estado, bloques });
const vProy = (numero: number, estado: Estado, filas: FilaGuardada[]) => ({ id: `vy-${numero}`, numero, estado, filas });

const ok = <T,>(value: T): PromiseFulfilledResult<T> => ({ status: "fulfilled", value });
const falla = (reason: unknown): PromiseRejectedResult => ({ status: "rejected", reason });

describe("puedeVerPlanEnInicio: lista permitida (P7, Q1)", () => {
  it("EJECUTIVO ve las tarjetas", () => {
    expect(puedeVerPlanEnInicio({ rol: "EJECUTIVO" })).toBe(true);
  });

  // Decisión 2 (15/12/2026): sin plan propio; en Inicio ven la sección de su equipo.
  it("GERENTE y DIRECTOR_REGIONAL no ven las tarjetas personales", () => {
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) expect(puedeVerPlanEnInicio({ rol }), rol).toBe(false);
  });

  it("EXTERNO, el texto vacío y un rol desconocido no las ven", () => {
    for (const rol of ["EXTERNO", "", "ADMIN", "ejecutivo"]) expect(puedeVerPlanEnInicio({ rol }), `«${rol}»`).toBe(false);
  });

  it("la bandera Sistemas no cambia nada", () => {
    expect(puedeVerPlanEnInicio({ rol: "EXTERNO", sistemas: true })).toBe(false);
    expect(puedeVerPlanEnInicio({ rol: "EJECUTIVO", sistemas: false })).toBe(true);
  });
});

describe("semanaDeInicio: siempre la semana actual en la Ciudad de México (P2, Q5)", () => {
  it("entre semana, la semana de hoy", () => {
    expect(semanaDeInicio(MIERCOLES)).toEqual({ lunes: "2026-12-14", viernes: "2026-12-18" });
  });

  it("en sábado y domingo, la que acaba de terminar (no la siguiente)", () => {
    expect(semanaDeInicio(SABADO)).toEqual({ lunes: "2026-12-14", viernes: "2026-12-18" });
    expect(semanaDeInicio(DOMINGO_NOCHE)).toEqual({ lunes: "2026-12-14", viernes: "2026-12-18" });
  });

  it("el lunes ya es la semana nueva", () => {
    expect(semanaDeInicio(LUNES)).toEqual({ lunes: "2026-12-21", viernes: "2026-12-25" });
  });
});

describe("estadoTarjetaPlan", () => {
  it("con datos: los bloques de hoy de la última versión enviada, en orden y tal como los guarda la base", () => {
    const r = estadoTarjetaPlan(
      ok([
        vPlan(1, "enviada", [
          bloque("2026-12-16", "11:00", "CAMPO", "CARTA INVITACION"),
          bloque("2026-12-16", "09:00", "SUCURSAL", "GESTION CARTERA"),
          bloque("2026-12-17", "10:00", "COMIDA", "COMIDA"),
        ]),
        vPlan(2, "borrador", [bloque("2026-12-16", "15:00", "COMIDA", "LLAMADAS")]),
      ]),
      MIERCOLES,
    );
    expect(r).toEqual({
      estado: "datos",
      bloques: [
        { hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
        { hora: "11:00", donde: "CAMPO", que: "CARTA INVITACION" },
      ],
    });
  });

  it("«hoy» es el día en la Ciudad de México, no en UTC (miércoles 23:00 sigue siendo miércoles)", () => {
    const r = estadoTarjetaPlan(
      ok([vPlan(1, "enviada", [bloque("2026-12-16", "09:00"), bloque("2026-12-17", "10:00", "CAMPO", "LLAMADAS")])]),
      new Date("2026-12-17T05:00:00Z"),
    );
    expect(r).toEqual({ estado: "datos", bloques: [{ hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" }] });
  });

  it("Q4: sin versión enviada (solo borrador, aunque tenga bloques hoy, o ninguna): «sin_plan_enviado»", () => {
    expect(estadoTarjetaPlan(ok([vPlan(1, "borrador", [bloque("2026-12-16", "09:00")])]), MIERCOLES)).toEqual({ estado: "sin_plan_enviado" });
    expect(estadoTarjetaPlan(ok([]), MIERCOLES)).toEqual({ estado: "sin_plan_enviado" });
  });

  it("Q4: con plan enviado pero sin bloques hoy: «sin_bloques_hoy»", () => {
    expect(estadoTarjetaPlan(ok([vPlan(1, "enviada", [bloque("2026-12-15", "09:00")])]), MIERCOLES)).toEqual({ estado: "sin_bloques_hoy" });
  });

  it("Q5: en sábado, con plan enviado de la semana que terminó, no hay bloques hoy", () => {
    expect(estadoTarjetaPlan(ok([vPlan(1, "enviada", [bloque("2026-12-18", "09:00")])]), SABADO)).toEqual({ estado: "sin_bloques_hoy" });
  });

  it("P9: si la lectura falla, error con el mensaje fijo de la app, nunca el texto de la base", () => {
    const r = estadoTarjetaPlan(falla(new Error('relation "plan_bloques" does not exist')), MIERCOLES);
    expect(r).toEqual({ estado: "error", mensaje: MENSAJE_PLAN });
    expect(JSON.stringify(r)).not.toContain("relation");
  });
});

describe("estadoTarjetaProyeccion", () => {
  it("con datos: semana actual visible, total simple, inversionistas distintos y desglose por inversionista (Q2)", () => {
    const r = estadoTarjetaProyeccion(
      ok([
        vProy(1, "enviada", [
          fila("f1", "p-beto", "Beto Sintético", "700"),
          fila("f2", "p-ana", "Ana Sintética", "1000.10"),
          fila("f3", "p-ana", "Ana Sintética", "500.20"),
        ]),
      ]),
      MIERCOLES,
    );
    expect(r).toEqual({
      estado: "datos",
      semana: "Semana del 14/12/2026 al 18/12/2026",
      total: "$2,200.30",
      detalle: "2 inversionistas",
      desglose: [
        { inversionista: "Ana Sintética", cantidad: "$1,500.30" },
        { inversionista: "Beto Sintético", cantidad: "$700.00" },
      ],
    });
  });

  it("Q2/P6: dos prospectos distintos con el mismo nombre son dos líneas del desglose", () => {
    const r = estadoTarjetaProyeccion(
      ok([vProy(1, "enviada", [fila("f1", "p-1", "Ana Sintética", "100"), fila("f2", "p-2", "Ana Sintética", "200")])]),
      MIERCOLES,
    );
    expect(r).toMatchObject({ estado: "datos", detalle: "2 inversionistas", total: "$300.00" });
    expect(r.estado === "datos" && r.desglose).toHaveLength(2);
  });

  it("P1: un borrador más nuevo no se cuela en el total ni en el desglose", () => {
    const r = estadoTarjetaProyeccion(
      ok([vProy(1, "enviada", [fila("f1", "p-ana", "Ana Sintética", "100")]), vProy(2, "borrador", [fila("f2", "p-x", "Borrador Sintético", "999999")])]),
      MIERCOLES,
    );
    expect(r).toMatchObject({ estado: "datos", total: "$100.00" });
    expect(JSON.stringify(r)).not.toContain("Borrador Sintético");
  });

  it("P13/Q3: sin versión enviada, «sin_datos» con la semana visible y sin cifras", () => {
    const r = estadoTarjetaProyeccion(ok([vProy(1, "borrador", [fila("f1", "p-ana", "Ana Sintética", "100")])]), MIERCOLES);
    expect(r).toEqual({ estado: "sin_datos", semana: "Semana del 14/12/2026 al 18/12/2026" });
    expect(JSON.stringify(r)).not.toContain("$");
  });

  it("Q5: en sábado y domingo, la semana que acaba de terminar; el lunes, la nueva (nunca otra semana)", () => {
    expect(estadoTarjetaProyeccion(ok([]), SABADO)).toEqual({ estado: "sin_datos", semana: "Semana del 14/12/2026 al 18/12/2026" });
    expect(estadoTarjetaProyeccion(ok([]), DOMINGO_NOCHE)).toEqual({ estado: "sin_datos", semana: "Semana del 14/12/2026 al 18/12/2026" });
    expect(estadoTarjetaProyeccion(ok([]), LUNES)).toEqual({ estado: "sin_datos", semana: "Semana del 21/12/2026 al 25/12/2026" });
  });

  it("P9: si la lectura falla, error con el mensaje fijo de la app, nunca el texto de la base", () => {
    const r = estadoTarjetaProyeccion(falla(new Error("permission denied for table proyeccion_filas")), MIERCOLES);
    expect(r).toEqual({ estado: "error", mensaje: MENSAJE_PROYECCION });
    expect(JSON.stringify(r)).not.toContain("permission");
  });
});
