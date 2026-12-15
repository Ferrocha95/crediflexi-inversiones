import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  MENSAJE_EQUIPO_VACIO,
  MENSAJE_ERROR_LECTURA_EQUIPO,
  agruparPorSucursalYGerente,
  equipoVisible,
  puedeVerEquipoEnInicio,
  seccionEquipo,
  type PersonaConSucursal,
} from "../../../src/aplicacion/inicio/equipoSemana";
import { MENSAJE_ERROR_LECTURA_PLAN, MENSAJE_ERROR_LECTURA_PROYECCION } from "../../../src/aplicacion/inicio/tarjetasPlan";
import type { BloqueGuardado } from "../../../src/aplicacion/planSemanal/plan";
import type { FilaGuardada } from "../../../src/aplicacion/planSemanal/proyeccion";
import { MENSAJE_ERROR_LECTURA_EQUIPO as MENSAJE_EQUIPO_SERVIDOR } from "../../../src/servidor/planSemanal/equipo";

/*
 * Vista de equipo, tramo T1 (C:\dev\informes\vista_equipo_plan.md). Funciones
 * PURAS de la sección «Tu equipo esta semana» de Inicio. Decisiones de Fernando
 * (14/12/2026):
 * - alcance (a): cadena de mando por jefe_id, aunque el ejecutivo esté en otra
 *   sucursal; el director, su organización. Sin migración;
 * - solo GERENTE y DIRECTOR_REGIONAL ven la sección; EJECUTIVO, EXTERNO y
 *   cualquier otro, no; la bandera Sistemas no concede nada;
 * - A2: última versión ENVIADA (reutiliza estadoTarjetaPlan y
 *   estadoTarjetaProyeccion);
 * - A3: el director ve sucursal arriba y gerente debajo; el ejecutivo sin
 *   gerente activo como jefe directo va en «Sin gerente asignado», al final de
 *   su sucursal;
 * - si una lectura falla, el mensaje fijo de la app, nunca el de la base.
 * Todo sintético.
 */

// Miércoles 16 de diciembre de 2026, 12:00 en la Ciudad de México (UTC−6). Semana del 14 al 18.
const MIERCOLES = new Date("2026-12-16T18:00:00Z");

const NORTE = { sucursalId: "suc-a1", sucursalNombre: "Sucursal Norte" };
const SUR = { sucursalId: "suc-a2", sucursalNombre: "Sucursal Sur" };
const OTRA = { sucursalId: "suc-b1", sucursalNombre: "Sucursal Bosque" };

const persona = (
  id: string,
  nombre: string,
  rol: string,
  jefeId: string | null,
  sucursal: { sucursalId: string; sucursalNombre: string },
  extra: Partial<PersonaConSucursal> = {},
): PersonaConSucursal => ({
  id,
  nombre,
  rol,
  activo: true,
  jefeId,
  organizacionId: sucursal === OTRA ? "org-b" : "org-a",
  sistemas: false,
  ...sucursal,
  ...extra,
});

// Organización A (forma de tests/rls/fixtures.ts, con nombres sintéticos):
//   D1 director -> G1 (Norte) -> E1, E2, E5 (inactivo) y E6 (Sur: otra sucursal, misma cadena)
//               -> G2 (Sur)   -> E3
//               -> E7 (Sur, su jefe directo es el director: sin gerente)
//               -> G3 (Norte, INACTIVO) -> E8 (sin gerente activo)
//   X1 externo, patrocinado por E1.
// Organización B: D2 -> E4.
const D1 = persona("d1", "Dora Directora", "DIRECTOR_REGIONAL", null, NORTE);
const G1 = persona("g1", "Gerente Uno", "GERENTE", "d1", NORTE);
const G2 = persona("g2", "Gerente Dos", "GERENTE", "d1", SUR);
const G3 = persona("g3", "Gerente Tres", "GERENTE", "d1", NORTE, { activo: false });
const E1 = persona("e1", "Ana Alfa", "EJECUTIVO", "g1", NORTE);
const E2 = persona("e2", "Beto Beta", "EJECUTIVO", "g1", NORTE);
const E5 = persona("e5", "Eli Eco", "EJECUTIVO", "g1", NORTE, { activo: false });
const E6 = persona("e6", "Fer Foxtrot", "EJECUTIVO", "g1", SUR);
const E3 = persona("e3", "Carla Charlie", "EJECUTIVO", "g2", SUR);
const E7 = persona("e7", "Gil Golf", "EJECUTIVO", "d1", SUR);
const E8 = persona("e8", "Hugo Hotel", "EJECUTIVO", "g3", NORTE);
const X1 = persona("x1", "Xavi Externo", "EXTERNO", "e1", NORTE);
const D2 = persona("d2", "Dino Director", "DIRECTOR_REGIONAL", null, OTRA);
const E4 = persona("e4", "Iris India", "EJECUTIVO", "d2", OTRA);
const TODAS: readonly PersonaConSucursal[] = [D1, G1, G2, G3, E1, E2, E5, E6, E3, E7, E8, X1, D2, E4];

const ids = (lista: readonly { id: string }[]) => lista.map((p) => p.id);

const bloque = (fecha: string, hora: string): BloqueGuardado => ({ id: `b-${fecha}-${hora}`, fecha, hora, donde: "SUCURSAL", que: "LLAMADAS" });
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

const SIN_LECTURAS = { plan: ok(new Map()), proyeccion: ok(new Map()) };

describe("puedeVerEquipoEnInicio: lista permitida (U-P1)", () => {
  it("GERENTE y DIRECTOR_REGIONAL ven la sección", () => {
    for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) expect(puedeVerEquipoEnInicio({ rol }), rol).toBe(true);
  });

  it("EJECUTIVO, EXTERNO, el texto vacío y un rol desconocido no la ven", () => {
    for (const rol of ["EJECUTIVO", "EXTERNO", "", "ADMIN", "gerente"]) expect(puedeVerEquipoEnInicio({ rol }), `«${rol}»`).toBe(false);
  });

  it("la bandera Sistemas no concede nada", () => {
    expect(puedeVerEquipoEnInicio({ rol: "EJECUTIVO", sistemas: true })).toBe(false);
    expect(puedeVerEquipoEnInicio({ rol: "EXTERNO", sistemas: true })).toBe(false);
  });
});

describe("equipoVisible: cadena de mando por jefe_id, no la sucursal", () => {
  it("G1 ve a E1, E2 y a E6 (otra sucursal, su cadena), sin el inactivo E5, sin E3 (otra cadena) ni al externo", () => {
    expect(ids(equipoVisible("g1", TODAS))).toEqual(["e1", "e2", "e6"]);
  });

  it("G2 ve solo a E3 y no a E6, aunque comparten sucursal", () => {
    expect(ids(equipoVisible("g2", TODAS))).toEqual(["e3"]);
  });

  it("el director ve a los ejecutivos activos de su organización, de cualquier cadena, y no a los de otra organización", () => {
    expect(ids(equipoVisible("d1", TODAS))).toEqual(["e1", "e2", "e3", "e6", "e7", "e8"]);
  });

  it("un ejecutivo y un externo no ven a nadie", () => {
    expect(equipoVisible("e1", TODAS)).toEqual([]);
    expect(equipoVisible("x1", TODAS)).toEqual([]);
  });

  it("si quien consulta no está en la lista o está inactivo, nadie", () => {
    expect(equipoVisible("no-existe", TODAS)).toEqual([]);
    expect(equipoVisible("g3", TODAS)).toEqual([]);
  });
});

describe("agruparPorSucursalYGerente: sucursal arriba, gerente debajo (A3)", () => {
  it("agrupa por la sucursal del ejecutivo y por su jefe directo si es un gerente activo", () => {
    const grupos = agruparPorSucursalYGerente(equipoVisible("d1", TODAS), TODAS);
    const forma = grupos.map((s) => ({
      sucursal: s.nombre,
      gerentes: s.gerentes.map((g) => ({ gerente: g.gerente?.nombre ?? null, ejecutivos: ids(g.ejecutivos) })),
    }));
    expect(forma).toEqual([
      {
        sucursal: "Sucursal Norte",
        gerentes: [
          { gerente: "Gerente Uno", ejecutivos: ["e1", "e2"] },
          { gerente: null, ejecutivos: ["e8"] },
        ],
      },
      {
        sucursal: "Sucursal Sur",
        gerentes: [
          { gerente: "Gerente Dos", ejecutivos: ["e3"] },
          { gerente: "Gerente Uno", ejecutivos: ["e6"] },
          { gerente: null, ejecutivos: ["e7"] },
        ],
      },
    ]);
  });

  it("guarda el id de la sucursal y del gerente", () => {
    const grupos = agruparPorSucursalYGerente(equipoVisible("d1", TODAS), TODAS);
    expect(grupos).toHaveLength(2);
    const [norte] = grupos;
    expect(norte.id).toBe("suc-a1");
    expect(norte.gerentes[0].gerente).toEqual({ id: "g1", nombre: "Gerente Uno" });
  });

  it("nombres repetidos se ordenan por id", () => {
    const gemeloB = persona("e-b", "Mismo Nombre", "EJECUTIVO", "g1", NORTE);
    const gemeloA = persona("e-a", "Mismo Nombre", "EJECUTIVO", "g1", NORTE);
    const grupos = agruparPorSucursalYGerente([gemeloB, gemeloA], [G1, gemeloB, gemeloA]);
    expect(grupos).toHaveLength(1);
    expect(ids(grupos[0].gerentes[0].ejecutivos)).toEqual(["e-a", "e-b"]);
  });

  it("sin ejecutivos, sin grupos", () => {
    expect(agruparPorSucursalYGerente([], TODAS)).toEqual([]);
  });
});

describe("seccionEquipo: quién la ve y qué muestra", () => {
  it("EJECUTIVO y EXTERNO: no hay sección (null), aunque la lectura traiga personas", () => {
    for (const [yoId, rol] of [["e1", "EJECUTIVO"], ["x1", "EXTERNO"]] as const) {
      expect(seccionEquipo({ yoId, rol, personas: ok(TODAS), ...SIN_LECTURAS, ahora: MIERCOLES }), rol).toBeNull();
    }
  });

  it("si falla la lectura del equipo, error con el mensaje fijo de la app", () => {
    const s = seccionEquipo({ yoId: "g1", rol: "GERENTE", personas: falla(new Error("texto de la base")), ...SIN_LECTURAS, ahora: MIERCOLES });
    expect(s).toEqual({ estado: "error", mensaje: MENSAJE_ERROR_LECTURA_EQUIPO });
  });

  it("sin ejecutivos activos en el equipo, el aviso de equipo vacío", () => {
    const s = seccionEquipo({ yoId: "g1", rol: "GERENTE", personas: ok([G1, E5]), ...SIN_LECTURAS, ahora: MIERCOLES });
    expect(s).toEqual({ estado: "vacio", mensaje: MENSAJE_EQUIPO_VACIO });
    expect(MENSAJE_EQUIPO_VACIO).toBe("No hay ejecutivos activos en tu equipo.");
  });

  it("gerente: lista plana de su cadena, con plan de hoy y proyección de la semana de cada uno (última enviada)", () => {
    const plan = new Map([
      ["e1", [vPlan(1, "enviada", [bloque("2026-12-16", "10:00"), bloque("2026-12-17", "11:00")]), vPlan(2, "borrador", [bloque("2026-12-16", "12:00")])]],
      ["e6", [vPlan(1, "enviada", [bloque("2026-12-15", "09:00")])]],
    ]);
    const proyeccion = new Map([["e1", [vProy(1, "enviada", [fila("f1", "p1", "Inversionista Alfa", "2500.50")])]]]);
    const s = seccionEquipo({ yoId: "g1", rol: "GERENTE", personas: ok(TODAS), plan: ok(plan), proyeccion: ok(proyeccion), ahora: MIERCOLES });

    expect(s?.estado).toBe("gerente");
    if (s?.estado !== "gerente") return;
    expect(s.ejecutivos.map((e) => [e.id, e.nombre])).toEqual([
      ["e1", "Ana Alfa"],
      ["e2", "Beto Beta"],
      ["e6", "Fer Foxtrot"],
    ]);
    const [ana, beto, fer] = s.ejecutivos;
    expect(ana.plan).toEqual({ estado: "datos", bloques: [{ hora: "10:00", donde: "SUCURSAL", que: "LLAMADAS" }] });
    expect(ana.proyeccion.estado).toBe("datos");
    if (ana.proyeccion.estado === "datos") expect(ana.proyeccion.total).toBe("$2,500.50");
    expect(beto.plan).toEqual({ estado: "sin_plan_enviado" });
    expect(beto.proyeccion.estado).toBe("sin_datos");
    expect(fer.plan).toEqual({ estado: "sin_bloques_hoy" });
  });

  it("si falla la lectura del plan, solo el plan de cada ejecutivo muestra el error; la proyección sigue", () => {
    const proyeccion = new Map([["e1", [vProy(1, "enviada", [fila("f1", "p1", "Inversionista Alfa", "100.00")])]]]);
    const s = seccionEquipo({
      yoId: "g1",
      rol: "GERENTE",
      personas: ok(TODAS),
      plan: falla(new Error("texto de la base")),
      proyeccion: ok(proyeccion),
      ahora: MIERCOLES,
    });
    if (s?.estado !== "gerente") throw new Error(`se esperaba la sección del gerente, llegó ${JSON.stringify(s)}`);
    for (const e of s.ejecutivos) expect(e.plan, e.id).toEqual({ estado: "error", mensaje: MENSAJE_ERROR_LECTURA_PLAN });
    expect(s.ejecutivos[0].proyeccion.estado).toBe("datos");
  });

  it("si falla la lectura de la proyección, solo la proyección muestra el error", () => {
    const s = seccionEquipo({ yoId: "g1", rol: "GERENTE", personas: ok(TODAS), plan: ok(new Map()), proyeccion: falla(new Error("x")), ahora: MIERCOLES });
    if (s?.estado !== "gerente") throw new Error(`se esperaba la sección del gerente, llegó ${JSON.stringify(s)}`);
    for (const e of s.ejecutivos) {
      expect(e.proyeccion, e.id).toEqual({ estado: "error", mensaje: MENSAJE_ERROR_LECTURA_PROYECCION });
      expect(e.plan, e.id).toEqual({ estado: "sin_plan_enviado" });
    }
  });

  it("director: sucursal arriba y gerente debajo, cada ejecutivo con sus tarjetas", () => {
    const plan = new Map([["e6", [vPlan(1, "enviada", [bloque("2026-12-16", "09:00")])]]]);
    const s = seccionEquipo({ yoId: "d1", rol: "DIRECTOR_REGIONAL", personas: ok(TODAS), plan: ok(plan), proyeccion: ok(new Map()), ahora: MIERCOLES });
    expect(s?.estado).toBe("director");
    if (s?.estado !== "director") return;
    expect(s.sucursales.map((x) => x.nombre)).toEqual(["Sucursal Norte", "Sucursal Sur"]);
    const sur = s.sucursales[1];
    expect(sur.gerentes.map((g) => [g.gerente?.nombre ?? null, g.ejecutivos.map((e) => e.nombre)])).toEqual([
      ["Gerente Dos", ["Carla Charlie"]],
      ["Gerente Uno", ["Fer Foxtrot"]],
      [null, ["Gil Golf"]],
    ]);
    expect(sur.gerentes[1].ejecutivos[0].plan).toEqual({ estado: "datos", bloques: [{ hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" }] });
    expect(sur.gerentes[0].ejecutivos[0].plan).toEqual({ estado: "sin_plan_enviado" });
  });

  it("el director de otra organización no ve a nadie de la organización A", () => {
    const s = seccionEquipo({ yoId: "d2", rol: "DIRECTOR_REGIONAL", personas: ok(TODAS), ...SIN_LECTURAS, ahora: MIERCOLES });
    if (s?.estado !== "director") throw new Error(`se esperaba la sección del director, llegó ${JSON.stringify(s)}`);
    expect(s.sucursales.flatMap((x) => x.gerentes.flatMap((g) => g.ejecutivos.map((e) => e.id)))).toEqual(["e4"]);
  });
});

describe("equipoSemana: el mensaje de error del equipo es el mismo del servidor", () => {
  it("la copia es igual a MENSAJE_ERROR_LECTURA_EQUIPO de src/servidor/planSemanal/equipo", () => {
    expect(MENSAJE_ERROR_LECTURA_EQUIPO).toBe(MENSAJE_EQUIPO_SERVIDOR);
  });
});
