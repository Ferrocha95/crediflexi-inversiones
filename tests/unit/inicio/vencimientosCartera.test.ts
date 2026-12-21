import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cargarParametrosCartera } from "../../../src/aplicacion/cartera/parametros";
import { Decimal } from "../../../src/domain/comun/decimal";

/*
 * Cartera propia, tramo 5b (C:\dev\informes\cartera_propia_tramo5b_plan.md §3,
 * V-1 a V-5): qué vencimientos ve cada rol en la tarjeta de Inicio. Regla
 * aprobada por Fernando (21/12/2026): EJECUTIVO y EXTERNO, solo los de sus
 * clientes; GERENTE y DIRECTOR_REGIONAL, los de su cadena (los ids que da
 * listarEquipoVisible), con el nombre del ejecutivo. Los cortes salen del
 * parámetro cartera.cortes_vencimiento_dias. Pruebas primero: el módulo no
 * existe todavía y se carga dentro de cada prueba. Todo sintético.
 */
const modulo = () => import("../../../src/aplicacion/inicio/vencimientos");

const semilla = JSON.parse(readFileSync(path.join(process.cwd(), "seed", "parametros_iniciales.json"), "utf8"));
const parametros = cargarParametrosCartera(semilla, "parametros_iniciales.json");
if (!parametros.ok) throw new Error("La semilla no trae cortes de cartera válidos.");
const CORTES = parametros.valor.cortesVencimientoDias;

const HOY = "2026-12-21";

const inv = (id: string, ejecutivoId: string, fechaVencimiento: string, monto: string, extra: Record<string, unknown> = {}) => ({
  id,
  clienteId: `c-${id}`,
  cliente: `Cliente Sintético ${id}`,
  ejecutivoId,
  monto: new Decimal(monto),
  fechaVencimiento,
  archivada: false,
  clienteArchivado: false,
  ...extra,
});

const persona = (id: string, nombre: string, rol: string) => ({ id, nombre, rol });
// G1 -> E1 y X1 (externo); E9 es de otra cadena.
const EQUIPO_G1 = [persona("e1", "Ana Alfa", "EJECUTIVO"), persona("x1", "Beto Externo", "EXTERNO"), persona("g1", "Gerente Uno", "GERENTE")];

describe("V-1: el EJECUTIVO ve solo sus vencimientos, del más próximo al más lejano", () => {
  it("filas propias, ordenadas, con monto en MXN y fecha DD/MM/AAAA", async () => {
    const { datosVencimientosInicio } = await modulo();
    const r = datosVencimientosInicio({
      yo: { id: "e1", rol: "EJECUTIVO" },
      equipo: [],
      inversiones: [inv("b", "e1", "2027-01-10", "1500"), inv("a", "e1", "2026-12-25", "25000"), inv("z", "e9", "2026-12-22", "9")],
      hoy: HOY,
      cortes: CORTES,
    });
    expect(r.filas.map((f) => f.id)).toEqual(["a", "b"]);
    expect(r.filas[0]).toMatchObject({ clienteId: "c-a", nombre: "Cliente Sintético a", monto: "$25,000.00", fecha: "25/12/2026" });
    expect(r.filas[0].ejecutivo).toBeUndefined();
  });

  it("idsCarteraInicio: el ejecutivo solo pide sus propios clientes", async () => {
    const { idsCarteraInicio } = await modulo();
    expect(idsCarteraInicio({ id: "e1", rol: "EJECUTIVO" }, EQUIPO_G1)).toEqual(["e1"]);
  });
});

describe("V-2: vigencia según el parámetro", () => {
  it("sin vencidas, sin archivadas y sin las de clientes archivados; el límite es el primer corte", async () => {
    const { datosVencimientosInicio } = await modulo();
    const limite = CORTES[0];
    const r = datosVencimientosInicio({
      yo: { id: "e1", rol: "EJECUTIVO" },
      equipo: [],
      inversiones: [
        inv("vencida", "e1", "2026-12-20", "1"),
        inv("archivada", "e1", "2026-12-23", "1", { archivada: true }),
        inv("clienteArchivado", "e1", "2026-12-23", "1", { clienteArchivado: true }),
        inv("hoy", "e1", HOY, "1"),
        inv("fuera", "e1", "2027-06-30", "1"),
      ],
      hoy: HOY,
      cortes: CORTES,
    });
    expect(limite).toBeGreaterThan(0);
    expect(r.filas.map((f) => f.id)).toEqual(["hoy"]);
  });

  it("con cortes [15, 45] entra el día 15 y no el 16", async () => {
    const { datosVencimientosInicio } = await modulo();
    const r = datosVencimientosInicio({
      yo: { id: "e1", rol: "EJECUTIVO" },
      equipo: [],
      inversiones: [inv("d15", "e1", "2027-01-05", "1"), inv("d16", "e1", "2027-01-06", "1")],
      hoy: HOY,
      cortes: [15, 45],
    });
    expect(r.filas.map((f) => f.id)).toEqual(["d15"]);
  });
});

describe("V-3: GERENTE y DIRECTOR_REGIONAL ven su cadena, con el nombre del ejecutivo", () => {
  for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"]) {
    it(`${rol}: solo los ids del equipo con cartera, aunque la lectura traiga otro`, async () => {
      const { datosVencimientosInicio, idsCarteraInicio } = await modulo();
      expect(idsCarteraInicio({ id: "g1", rol }, EQUIPO_G1).sort()).toEqual(["e1", "x1"]);
      const r = datosVencimientosInicio({
        yo: { id: "g1", rol },
        equipo: EQUIPO_G1,
        inversiones: [inv("de-e1", "e1", "2026-12-28", "1000"), inv("de-x1", "x1", "2026-12-24", "2000"), inv("de-e9", "e9", "2026-12-22", "3000")],
        hoy: HOY,
        cortes: CORTES,
      });
      expect(r.filas.map((f) => [f.id, f.ejecutivo])).toEqual([
        ["de-x1", "Beto Externo"],
        ["de-e1", "Ana Alfa"],
      ]);
    });
  }
});

describe("V-4: el EXTERNO ve solo sus vencimientos, como el ejecutivo", () => {
  it("filas propias y sin nombre de ejecutivo", async () => {
    const { datosVencimientosInicio, idsCarteraInicio } = await modulo();
    expect(idsCarteraInicio({ id: "x1", rol: "EXTERNO" }, EQUIPO_G1)).toEqual(["x1"]);
    const r = datosVencimientosInicio({
      yo: { id: "x1", rol: "EXTERNO" },
      equipo: [],
      inversiones: [inv("suya", "x1", "2026-12-24", "1"), inv("del-patrocinador", "e1", "2026-12-24", "1")],
      hoy: HOY,
      cortes: CORTES,
    });
    expect(r.filas.map((f) => [f.id, f.ejecutivo])).toEqual([["suya", undefined]]);
  });
});

describe("V-5: los días de la tarjeta salen del primer corte, no del código", () => {
  it("con cortes [15, 45] la tarjeta es de 15 días; con la semilla, del primer corte de la semilla", async () => {
    const { datosVencimientosInicio } = await modulo();
    const base = { yo: { id: "e1", rol: "EJECUTIVO" }, equipo: [], inversiones: [], hoy: HOY };
    expect(datosVencimientosInicio({ ...base, cortes: [15, 45] }).dias).toBe(15);
    expect(datosVencimientosInicio({ ...base, cortes: CORTES }).dias).toBe(CORTES[0]);
  });
});
