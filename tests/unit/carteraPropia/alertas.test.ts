import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cargarParametrosCartera } from "../../../src/aplicacion/cartera/parametros";
import { Decimal } from "../../../src/domain/comun/decimal";

// Cartera propia, tramo 1 (C:\dev\informes\cartera_propia_plan.md §6.2 U-5 a
// U-8; decisiones b y c del 16/12/2026). Los cortes salen del parámetro
// versionado cartera.cortes_vencimiento_dias de la semilla, nunca del código.
// Pruebas primero: el módulo todavía no existe; se carga dentro de cada prueba.
const alertas = () => import("../../../src/aplicacion/carteraPropia/alertas");

const semilla = JSON.parse(readFileSync(path.join(process.cwd(), "seed", "parametros_iniciales.json"), "utf8"));
const parametros = cargarParametrosCartera(semilla, "parametros_iniciales.json");
if (!parametros.ok) throw new Error("La semilla no trae cortes de cartera válidos.");
const CORTES = parametros.valor.cortesVencimientoDias;

const HOY = "2026-12-16";

interface Entrada {
  readonly id: string;
  readonly clienteId: string;
  readonly cliente: string;
  readonly monto: Decimal;
  readonly fechaVencimiento: string;
  readonly archivada: boolean;
  readonly clienteArchivado: boolean;
}

const inv = (id: string, fechaVencimiento: string, monto: string, extra: Partial<Entrada> = {}): Entrada => ({
  id,
  clienteId: `c-${id}`,
  cliente: `Cliente Sintético ${id}`,
  monto: new Decimal(monto),
  fechaVencimiento,
  archivada: false,
  clienteArchivado: false,
  ...extra,
});

describe("alertasDeVencimiento: grupos con los cortes del parámetro", () => {
  it("la semilla trae los cortes 30, 60 y 90 (lo que se prueba abajo)", () => {
    expect(CORTES).toEqual([30, 60, 90]);
  });

  it("reparte en Vencidas, 0 a 30, 31 a 60, 61 a 90 y Más de 90, con los bordes en su grupo", async () => {
    const { alertasDeVencimiento } = await alertas();
    const grupos = alertasDeVencimiento(
      [
        inv("A", "2026-12-15", "1000"), // -1
        inv("B", "2026-12-16", "1000"), // 0
        inv("C", "2027-01-15", "1000"), // 30
        inv("D", "2027-01-16", "1000"), // 31
        inv("E", "2027-03-16", "1000"), // 90
        inv("F", "2027-03-17", "1000"), // 91
      ],
      HOY,
      CORTES,
    );
    expect(grupos.map((g) => [g.titulo, g.inversiones.map((i) => i.id)])).toEqual([
      ["Vencidas", ["A"]],
      ["0 a 30 días", ["B", "C"]],
      ["31 a 60 días", ["D"]],
      ["61 a 90 días", ["E"]],
      ["Más de 90 días", ["F"]],
    ]);
  });

  it("con otros cortes, otros grupos: no hay 30, 60 ni 90 escritos en el código", async () => {
    const { alertasDeVencimiento } = await alertas();
    // A: 15 días (borde del primer corte); B: 45 días (borde del segundo).
    const grupos = alertasDeVencimiento([inv("A", "2026-12-31", "1"), inv("B", "2027-01-30", "1")], HOY, [15, 45]);
    expect(grupos.map((g) => [g.titulo, g.inversiones.map((i) => i.id)])).toEqual([
      ["Vencidas", []],
      ["0 a 15 días", ["A"]],
      ["16 a 45 días", ["B"]],
      ["Más de 45 días", []],
    ]);
  });

  it("los totales por grupo son exactos con Decimal y cada grupo trae su desglose", async () => {
    const { alertasDeVencimiento } = await alertas();
    const grupos = alertasDeVencimiento([inv("A", "2026-12-20", "0.10"), inv("B", "2026-12-21", "0.20")], HOY, CORTES);
    const g = grupos.find((x) => x.titulo === "0 a 30 días");
    expect(g?.total.toFixed(2)).toBe("0.30");
    expect(Decimal.isDecimal(g?.total)).toBe(true);
    expect(g?.inversiones.map((i) => [i.id, i.cliente, i.monto.toFixed(2), i.dias])).toEqual([
      ["A", "Cliente Sintético A", "0.10", 4],
      ["B", "Cliente Sintético B", "0.20", 5],
    ]);
  });

  it("las inversiones archivadas y las de clientes archivados no entran en las alertas", async () => {
    const { alertasDeVencimiento } = await alertas();
    const grupos = alertasDeVencimiento(
      [inv("A", "2026-12-20", "1"), inv("B", "2026-12-20", "1", { archivada: true }), inv("C", "2026-12-20", "1", { clienteArchivado: true })],
      HOY,
      CORTES,
    );
    expect(grupos.flatMap((g) => g.inversiones.map((i) => i.id))).toEqual(["A"]);
  });
});

describe("«por renovar»: al vencer, el cliente se marca y se queda en la lista (decisión b)", () => {
  it("una inversión que ya venció está por renovar; una que aún no vence, no", async () => {
    const { estaPorRenovar } = await alertas();
    expect(estaPorRenovar("2026-12-15", HOY)).toBe(true);
    expect(estaPorRenovar("2026-12-17", HOY)).toBe(false);
  });

  it("la inversión vencida sigue en las alertas (en Vencidas), no desaparece de la lista", async () => {
    const { alertasDeVencimiento } = await alertas();
    const grupos = alertasDeVencimiento([inv("A", "2026-10-01", "5000")], HOY, CORTES);
    expect(grupos.find((g) => g.titulo === "Vencidas")?.inversiones.map((i) => i.id)).toEqual(["A"]);
  });
});

describe("vencimientos en Inicio y en la ficha (decisión c)", () => {
  it("Inicio: solo las del primer corte del parámetro (0 a 30), de la más próxima a la más lejana, sin las vencidas", async () => {
    const { vencimientosParaInicio } = await alertas();
    const filas = vencimientosParaInicio([inv("B", "2027-01-15", "2"), inv("A", "2026-12-20", "1"), inv("X", "2026-12-15", "9"), inv("Y", "2027-01-16", "9")], HOY, CORTES);
    expect(filas.map((f) => f.id)).toEqual(["A", "B"]);
  });

  it("Inicio: el primer corte sale del parámetro (con [15, 45], hasta 15 días)", async () => {
    const { vencimientosParaInicio } = await alertas();
    const filas = vencimientosParaInicio([inv("A", "2026-12-31", "1"), inv("B", "2027-01-01", "1")], HOY, [15, 45]);
    expect(filas.map((f) => f.id)).toEqual(["A"]);
  });

  it("ficha: cada inversión del cliente con sus días para vencer, su grupo y si está por renovar", async () => {
    const { vencimientosDeFicha } = await alertas();
    const filas = vencimientosDeFicha([inv("A", "2026-12-15", "1"), inv("B", "2027-02-01", "1")], HOY, CORTES);
    expect(filas.map((f) => [f.id, f.dias, f.grupo, f.porRenovar])).toEqual([
      ["A", -1, "Vencidas", true],
      ["B", 47, "31 a 60 días", false],
    ]);
  });
});
