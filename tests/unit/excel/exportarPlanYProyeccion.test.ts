import ExcelJS from "exceljs";
import JSZip from "jszip";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { BloqueGuardado } from "../../../src/aplicacion/planSemanal/plan";
import type { FilaGuardada } from "../../../src/aplicacion/planSemanal/proyeccion";
import { Decimal } from "../../../src/domain/comun/decimal";
import { leerPlanSemanal } from "../../../src/servidor/excel/planSemanal";
import {
  HOJA_PLANEACION,
  HOJA_PROYECCION,
  NOTA_PLAN,
  exportarPlanYProyeccion,
} from "../../../src/servidor/excel/planYProyeccion";
import { leerLibro } from "./ayudas";

// Rebanada 3: el Excel «Plan y proyección» que se manda el viernes
// (docs/FORMATOS_EXCEL.md §2 y C:\dev\informes\rebanada3_plan_envio.md §3.3 y §4.1).
// Decisiones de Fernando: el total va como fórmula; la fecha como D/M/YYYY; no van
// Quién, Listo, sábado ni domingo (las columnas se recorren: A = HORA, B–C LUN,
// D–E MAR, F–G MIÉ, H–I JUE, J–K VIE); total SUM(C5:Cn) sin tabla de Excel, con
// moneda sin decimales; meta y captado no van en el archivo. Datos sintéticos.

const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" } as const;
const HORAS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];
const EJECUTIVO = "Ejecutiva Sintética Ñúñez";

const BLOQUES: BloqueGuardado[] = [
  { id: "b1", fecha: "2026-12-14", hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
  { id: "b2", fecha: "2026-12-16", hora: "13:00", donde: "COMIDA", que: "COMIDA" },
  { id: "b3", fecha: "2026-12-18", hora: "18:00", donde: "CAMPO", que: "LLAMADAS" },
  // Fuera de la rejilla (la hora ya no está en la semilla): no se exporta.
  { id: "b4", fecha: "2026-12-15", hora: "08:00", donde: "CAMPO", que: "CARTA INVITACION" },
];

const fila = (c: Partial<FilaGuardada> & Pick<FilaGuardada, "id" | "fecha">): FilaGuardada => ({
  prospectoId: `p-${c.id}`,
  inversionista: "Inversionista Sintético",
  cantidad: new Decimal("1000.00"),
  cierre: new Decimal("40"),
  prospectoArchivado: false,
  ...c,
});

const FILAS: FilaGuardada[] = [
  fila({ id: "f2", fecha: "2026-12-17", inversionista: "Inversionista Sintética Dos", cantidad: new Decimal("250000.50"), cierre: new Decimal("80") }),
  fila({ id: "f1", fecha: "2026-12-15", inversionista: "Inversionista Sintético Uno", cantidad: new Decimal("100000.25"), cierre: new Decimal("40") }),
  fila({ id: "f3", fecha: "2026-12-18", inversionista: "=HYPERLINK(\"http://ejemplo.invalid\")", cantidad: new Decimal("0.10"), cierre: new Decimal("10") }),
];

async function exportar(filas: readonly FilaGuardada[] = FILAS, bloques: readonly BloqueGuardado[] = BLOQUES) {
  const buffer = await exportarPlanYProyeccion({ ejecutivo: EJECUTIVO, semana: SEMANA, horas: HORAS, bloques, filas });
  const libro = await leerLibro(buffer);
  const plan = libro.getWorksheet(HOJA_PLANEACION);
  const proy = libro.getWorksheet(HOJA_PROYECCION);
  if (plan === undefined || proy === undefined) throw new Error("Faltan las hojas del plan o de la proyección");
  return { buffer, libro, plan, proy };
}

const argb = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
const combinadas = (h: ExcelJS.Worksheet) => [...(h.model as unknown as { merges: string[] }).merges].sort();
const fechaIso = (v: ExcelJS.CellValue) => (v instanceof Date ? v.toISOString().slice(0, 10) : `no es fecha: ${String(v)}`);
const COLUMNAS = "ABCDEFGHIJK".split("");

describe("libro", () => {
  it("dos hojas, en orden: PLANEACIÓN SEMANAL y PROYECCIÓN SEMANAL", async () => {
    const { libro } = await exportar();
    expect(HOJA_PLANEACION).toBe("PLANEACIÓN SEMANAL");
    expect(HOJA_PROYECCION).toBe("PROYECCIÓN SEMANAL");
    expect(libro.worksheets.map((h) => h.name)).toEqual([HOJA_PLANEACION, HOJA_PROYECCION]);
  });

  it("sin nombres definidos ni tablas de Excel (sin Primer_Día ni Tabla2)", async () => {
    const { libro, plan, proy } = await exportar();
    expect(libro.definedNames.model).toEqual([]);
    expect(plan.getTables()).toEqual([]);
    expect(proy.getTables()).toEqual([]);
  });
});

describe("PLANEACIÓN SEMANAL: columnas", () => {
  it("A = HORA y luego cinco pares ¿DÓNDE? / QUÉ, de A a K; nada después de K", async () => {
    const { plan } = await exportar();
    expect(plan.getRow(6).values).toEqual([undefined, "HORA ", "¿DÓNDE?", "QUÉ", "¿DÓNDE?", "QUÉ", "¿DÓNDE?", "QUÉ", "¿DÓNDE?", "QUÉ", "¿DÓNDE?", "QUÉ"]);
    plan.eachRow((row, r) => row.eachCell((c, col) => expect(col, `fila ${r} columna ${col}`).toBeLessThanOrEqual(11)));
  });

  it("no hay Quién, Listo, sábado ni domingo, ni columnas ocultas", async () => {
    const { plan } = await exportar();
    const textos: string[] = [];
    plan.eachRow((row) => row.eachCell((c) => textos.push(String(c.value))));
    for (const prohibido of [/qui[eé]n/i, /listo/i, /s[aá]b/i, /dom\b/i]) expect(textos.filter((t) => prohibido.test(t))).toEqual([]);
    for (const col of COLUMNAS) expect(plan.getColumn(col).hidden, col).toBe(false);
  });

  it("anchos de columna: los del archivo real, recorridos", async () => {
    const { plan } = await exportar();
    const anchos = [9.625, 16.375, 18.625, 13.625, 24.125, 13.625, 24, 13.625, 24.875, 13.625, 25.875];
    COLUMNAS.forEach((col, i) => expect(plan.getColumn(col).width, col).toBe(anchos[i]));
  });
});

describe("PLANEACIÓN SEMANAL: encabezado y días", () => {
  it("imagen en A1:D2; título en E1:K1 y ejecutivo en E2:K2 (pregunta 9)", async () => {
    const { plan } = await exportar();
    expect(plan.getImages()).toHaveLength(1);
    expect(combinadas(plan)).toEqual(expect.arrayContaining(["A1:D2", "E1:K1", "E2:K2"]));
    expect(plan.getCell("E1").value).toBe("PLANEACIÓN SEMANAL DEL 14 DE DICIEMBRE AL 18 DE DICIEMBRE DEL 2026");
    expect(plan.getCell("E2").value).toBe("EJECUTIVO: EJECUTIVA SINTÉTICA ÑÚÑEZ");
    expect(plan.getCell("E1").font).toMatchObject({ name: "Arial", size: 22, color: { argb: "FFFFFFFF" } });
  });

  it("filas 1 y 2 con fondo #012553 y altos 81 y 47.1", async () => {
    const { plan } = await exportar();
    for (const r of [1, 2]) for (const col of COLUMNAS) expect(argb(plan.getCell(`${col}${r}`)), `${col}${r}`).toBe("FF012553");
    expect(plan.getRow(1).height).toBe(81);
    expect(plan.getRow(2).height).toBe(47.1);
  });

  it("fila 4: LUN a VIE combinados de dos en dos, fondo #012553", async () => {
    const { plan } = await exportar();
    expect(combinadas(plan)).toEqual(expect.arrayContaining(["B4:C4", "D4:E4", "F4:G4", "H4:I4", "J4:K4"]));
    expect(["B4", "D4", "F4", "H4", "J4"].map((r) => plan.getCell(r).value)).toEqual(["LUN", "MAR", "MIÉ", "JUE", "VIE"]);
    for (const r of ["B4", "D4", "F4", "H4", "J4"]) expect(argb(plan.getCell(r))).toBe("FF012553");
  });

  it("fila 5: las fechas son valores fijos (no fórmulas), D/M/YYYY, en el día correcto, fondo #DAE9F8", async () => {
    const { plan } = await exportar();
    expect(combinadas(plan)).toEqual(expect.arrayContaining(["B5:C5", "D5:E5", "F5:G5", "H5:I5", "J5:K5"]));
    const celdas = ["B5", "D5", "F5", "H5", "J5"].map((r) => plan.getCell(r));
    expect(celdas.map((c) => fechaIso(c.value))).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    for (const c of celdas) {
      expect(c.numFmt).toBe("d/m/yyyy");
      expect(argb(c)).toBe("FFDAE9F8");
    }
  });

  it("fila 6 con fondo #0E396D; filas 4 a 6 de alto 27", async () => {
    const { plan } = await exportar();
    for (const col of COLUMNAS) expect(argb(plan.getCell(`${col}6`)), `${col}6`).toBe("FF0E396D");
    for (const r of [4, 5, 6]) expect(plan.getRow(r).height).toBe(27);
  });
});

describe("PLANEACIÓN SEMANAL: horas y bloques", () => {
  it("las horas de la semilla en A7:A16 como hora de Excel con formato h:mm", async () => {
    const { plan } = await exportar();
    HORAS.forEach((h, i) => {
      const c = plan.getCell(`A${7 + i}`);
      expect(c.value, h).toBeInstanceOf(Date);
      const d = c.value as Date;
      expect(`${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`).toBe(h);
      expect(c.numFmt).toBe("h:mm");
    });
    expect(plan.getCell("A17").value).toBeNull();
  });

  it("cada bloque en su celda: lunes 9:00 en B7:C7, miércoles 13:00 en F11:G11, viernes 18:00 en J16:K16", async () => {
    const { plan } = await exportar();
    expect([plan.getCell("B7").value, plan.getCell("C7").value]).toEqual(["SUCURSAL", "GESTION CARTERA"]);
    expect([plan.getCell("F11").value, plan.getCell("G11").value]).toEqual(["COMIDA", "COMIDA"]);
    expect([plan.getCell("J16").value, plan.getCell("K16").value]).toEqual(["CAMPO", "LLAMADAS"]);
  });

  it("los bloques libres quedan vacíos y el que no cabe en la rejilla no aparece", async () => {
    const { plan } = await exportar();
    expect(plan.getCell("B8").value).toBeNull();
    expect(plan.getCell("E7").value).toBeNull();
    const textos: string[] = [];
    plan.eachRow((row) => row.eachCell((c) => textos.push(String(c.value))));
    expect(textos.filter((t) => t === "CARTA INVITACION")).toEqual([]);
  });

  it("celdas de la rejilla con fondo #E6E6E6, Arial 11, centradas, bordes finos y alto 21", async () => {
    const { plan } = await exportar();
    for (let r = 7; r <= 16; r++) {
      expect(plan.getRow(r).height).toBe(21);
      for (const col of COLUMNAS) {
        const c = plan.getCell(`${col}${r}`);
        expect(argb(c), `${col}${r}`).toBe("FFE6E6E6");
        expect(c.font).toMatchObject({ name: "Arial", size: 11 });
        expect(c.alignment).toMatchObject({ horizontal: "center" });
        expect(c.border).toMatchObject({ top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } });
      }
    }
  });

  it("la nota fija va en la fila 24 (A24:K24), como en el archivo real", async () => {
    const { plan } = await exportar();
    expect(NOTA_PLAN).toBe("NOTA: POSIBLES CITAS EN EL TRANSCURSO DE LA SEMANA, SE NOTIFICARÁ A GERENCIA Y SE EDITARÁ ESTE PLAN SEMANAL");
    expect(combinadas(plan)).toContain("A24:K24");
    expect(plan.getCell("A24").value).toBe(NOTA_PLAN);
    expect(argb(plan.getCell("A24"))).toBe("FF0E396D");
  });

  it("sin bloques: la rejilla sale completa y vacía", async () => {
    const { plan } = await exportar(FILAS, []);
    for (let r = 7; r <= 16; r++) for (const col of COLUMNAS.slice(1)) expect(plan.getCell(`${col}${r}`).value, `${col}${r}`).toBeNull();
  });
});

describe("PROYECCIÓN SEMANAL", () => {
  it("encabezado: imagen en A1:E1 y «PROYECCIÓN SEMANAL» en A2:E2; anchos del archivo real", async () => {
    const { proy } = await exportar();
    expect(proy.getImages()).toHaveLength(1);
    expect(combinadas(proy)).toEqual(["A1:E1", "A2:E2"]);
    expect(proy.getCell("A2").value).toBe("PROYECCIÓN SEMANAL");
    expect(argb(proy.getCell("A1"))).toBe("FF012553");
    expect(argb(proy.getCell("A2"))).toBe("FFDAE9F8");
    const anchos = [19.625, 17.125, 14.875, 14.875, 23.125];
    "ABCDE".split("").forEach((col, i) => expect(proy.getColumn(col).width, col).toBe(anchos[i]));
  });

  it("fila 4: FECHA · EJECUTIVO · CANTIDAD · % CIERRE · INVERSIONISTA, fondo #0E396D", async () => {
    const { proy } = await exportar();
    expect(proy.getRow(4).values).toEqual([undefined, "FECHA", "EJECUTIVO", "CANTIDAD", "% CIERRE", "INVERSIONISTA"]);
    for (const col of "ABCDE") expect(argb(proy.getCell(`${col}4`))).toBe("FF0E396D");
  });

  it("una fila por fila guardada desde la 5, ordenadas por fecha", async () => {
    const { proy } = await exportar();
    expect([5, 6, 7].map((r) => fechaIso(proy.getCell(`A${r}`).value))).toEqual(["2026-12-15", "2026-12-17", "2026-12-18"]);
    expect(proy.getCell("B5").value).toBe("EJECUTIVA SINTÉTICA ÑÚÑEZ");
    expect(proy.getCell("E5").value).toBe("INVERSIONISTA SINTÉTICO UNO");
    expect(proy.getCell("A8").value).toBeNull();
  });

  it("formatos: FECHA D/M/YYYY, CANTIDAD moneda con 2 decimales, % CIERRE como fracción con 0%", async () => {
    const { proy } = await exportar();
    expect(proy.getCell("A5").numFmt).toBe("d/m/yyyy");
    expect(proy.getCell("C5").value).toBe(100000.25);
    expect(proy.getCell("C5").numFmt).toBe('_-[$$-80A]* #,##0.00_-;-[$$-80A]* #,##0.00_-;_-[$$-80A]* "-"??_-;_-@_-');
    expect(proy.getCell("D5").value).toBe(0.4);
    expect(proy.getCell("D6").value).toBe(0.8);
    expect(proy.getCell("D5").numFmt).toBe("0%");
  });

  it("total (pregunta 6): fórmula SUM(C5:C7) dos filas debajo de la última, con su resultado calculado con decimal.js", async () => {
    const { proy } = await exportar();
    const total = proy.getCell("C9");
    expect(total.value).toEqual({ formula: "SUM(C5:C7)", result: 350000.85 });
    expect(total.numFmt).toBe('_-"$"* #,##0_-;-"$"* #,##0_-;_-"$"* "-"??_-;_-@_-');
    expect(total.border).toMatchObject({ top: { style: "thin" }, bottom: { style: "thin" } });
    expect(proy.getCell("C8").value).toBeNull();
  });

  it("el resultado del total no arrastra errores de punto flotante", async () => {
    const filas = [fila({ id: "a", fecha: "2026-12-14", cantidad: new Decimal("0.10") }), fila({ id: "b", fecha: "2026-12-15", cantidad: new Decimal("0.20") })];
    const { proy } = await exportar(filas);
    expect(proy.getCell("C8").value).toEqual({ formula: "SUM(C5:C6)", result: 0.3 });
  });

  it("cantidades en el tope de la app (12 enteros y 2 decimales) se escriben exactas", async () => {
    const tope = "999999999999.99";
    const filas = [fila({ id: "a", fecha: "2026-12-14", cantidad: new Decimal(tope) }), fila({ id: "b", fecha: "2026-12-15", cantidad: new Decimal(tope) })];
    const { proy } = await exportar(filas);
    expect(String(proy.getCell("C5").value)).toBe(tope);
    expect(proy.getCell("C8").value).toEqual({ formula: "SUM(C5:C6)", result: Number(new Decimal(tope).times(2).toString()) });
  });

  it("proyección vacía: sin filas y el total es una fórmula que vale 0", async () => {
    const { proy, buffer } = await exportar([]);
    expect(proy.getCell("A5").value).toBeNull();
    expect(proy.getCell("C7").formula).toBe("SUM(C5:C5)");
    // exceljs 4.4.0 no lee de vuelta un resultado guardado igual a 0: se revisa el XML del archivo.
    const hoja2 = await (await JSZip.loadAsync(buffer)).file("xl/worksheets/sheet2.xml")!.async("string");
    expect(hoja2).toContain('<c r="C7" s="');
    expect(hoja2).toMatch(/<c r="C7"[^>]*><f>SUM\(C5:C5\)<\/f><v>0<\/v><\/c>/);
  });

  it("un inversionista que empieza con = queda como texto, nunca como fórmula", async () => {
    const { proy } = await exportar();
    expect(proy.getCell("E7").value).toBe('=HYPERLINK("HTTP://EJEMPLO.INVALID")');
    expect(typeof proy.getCell("E7").value).toBe("string");
  });
});

describe("ida y vuelta con el lector de la app", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "plan-exportado-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("leerPlanSemanal lee los mismos días, bloques y filas", async () => {
    const { buffer } = await exportar();
    const ruta = path.join(dir, "plan.xlsx");
    writeFileSync(ruta, buffer);
    const r = await leerPlanSemanal(ruta);
    if (!r.ok) throw new Error(r.mensaje);
    expect(r.plan.ejecutivo).toBe("EJECUTIVA SINTÉTICA ÑÚÑEZ");
    expect(r.plan.dias.map((d) => d.fecha)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    expect(r.plan.horas).toHaveLength(10);
    expect(r.plan.horas[0]).toMatchObject({ hora: "9:00" });
    expect(r.plan.horas[0].celdas[0]).toEqual({ donde: "SUCURSAL", que: "GESTION CARTERA" });
    expect(r.plan.horas[9].celdas[4]).toEqual({ donde: "CAMPO", que: "LLAMADAS" });
    expect(r.plan.proyeccion.map((f) => [f.fecha, f.cantidad.toFixed(2), f.cierre.toString()])).toEqual([
      ["2026-12-15", "100000.25", "0.4"],
      ["2026-12-17", "250000.50", "0.8"],
      ["2026-12-18", "0.10", "0.1"],
    ]);
    // El total (fórmula, sin fecha ni inversionista) se salta sin aviso de fórmula.
    expect(r.plan.avisos.filter((a) => /fórmula/.test(a))).toEqual([]);
  });
});
