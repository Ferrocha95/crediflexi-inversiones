import "server-only";
import ExcelJS from "exceljs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { tituloPlaneacion } from "../../aplicacion/envio/planYProyeccion";
import type { Semana } from "../../aplicacion/pipeline/semana";
import { armarRejilla, type BloqueGuardado } from "../../aplicacion/planSemanal/plan";
import type { FilaGuardada } from "../../aplicacion/planSemanal/proyeccion";
import { Decimal } from "../../domain/comun/decimal";

/**
 * Excel «Plan y proyección» que se manda cada viernes (rebanada 3;
 * docs/FORMATOS_EXCEL.md §2). Dos hojas, PLANEACIÓN SEMANAL y PROYECCIÓN
 * SEMANAL, con el formato del archivo real, salvo lo que decidió Fernando:
 *
 * - Sin las columnas Quién, Listo, sábado ni domingo: A = HORA y luego LUN a
 *   VIE, dos columnas cada uno (¿DÓNDE? y QUÉ).
 * - Fechas como valores fijos con formato D/M/YYYY (el original las calcula
 *   con HOY()), escritas en UTC para que el día no se mueva.
 * - El total de la proyección es la fórmula SUM(C5:Cn), sin tabla de Excel
 *   (exceljs 4.4.0 escribe mal las tablas); su resultado guardado se calcula
 *   con decimal.js.
 * - Meta y captado no van en el archivo (el real no los trae).
 *
 * Los montos pasan a número solo aquí, al escribir la celda: Excel guarda
 * números de doble precisión, y el tope de la app (12 enteros y 2 decimales)
 * cabe exacto en sus 15 dígitos. Un texto que empieza con =, +, - o @ se
 * escribe como cadena, nunca como fórmula (mismo criterio que pipeline.ts).
 */

export const HOJA_PLANEACION = "PLANEACIÓN SEMANAL";
export const HOJA_PROYECCION = "PROYECCIÓN SEMANAL";
export const NOTA_PLAN = "NOTA: POSIBLES CITAS EN EL TRANSCURSO DE LA SEMANA, SE NOTIFICARÁ A GERENCIA Y SE EDITARÁ ESTE PLAN SEMANAL";

const COLOR = {
  encabezado: "FF012553",
  claro: "FFDAE9F8",
  oscuro: "FF0E396D",
  rejilla: "FFE6E6E6",
  blanco: "FFFFFFFF",
} as const;

const FORMATO_FECHA = "d/m/yyyy";
const FORMATO_HORA = "h:mm";
const FORMATO_CANTIDAD = '_-[$$-80A]* #,##0.00_-;-[$$-80A]* #,##0.00_-;_-[$$-80A]* "-"??_-;_-@_-';
const FORMATO_TOTAL = '_-"$"* #,##0_-;-"$"* #,##0_-;_-"$"* "-"??_-;_-@_-';
const FORMATO_CIERRE = "0%";

/** Anchos del archivo real, recorridos a la izquierda al quitar las columnas ocultas. */
const ANCHOS_PLAN = [9.625, 16.375, 18.625, 13.625, 24.125, 13.625, 24, 13.625, 24.875, 13.625, 25.875];
const ANCHOS_PROYECCION = [19.625, 17.125, 14.875, 14.875, 23.125];
const DIAS = ["LUN", "MAR", "MIÉ", "JUE", "VIE"] as const;
const ULTIMA_COLUMNA_PLAN = 11; // K
/** Filas en blanco entre la última hora y la nota (en el archivo real, horas 7–16 y nota en la 24). */
const SEPARACION_NOTA = 8;

const RUTA_LOGO = path.join(process.cwd(), "public", "logo-encabezado-excel.png");

const relleno = (argb: string): ExcelJS.FillPattern => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const FINO: Partial<ExcelJS.Border> = { style: "thin" };
const BORDES = { top: FINO, left: FINO, bottom: FINO, right: FINO } as Partial<ExcelJS.Borders>;
const mayusculas = (s: string) => s.toLocaleUpperCase("es-MX");

/** AAAA-MM-DD -> Date a las 00:00 UTC: exceljs convierte en UTC, así el día no se mueve. */
function fechaUtc(iso: string): Date {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

/** "09:00" -> hora de Excel (fracción del día 0), como Date en UTC. */
function horaExcel(hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(1899, 11, 30, h, m));
}

/** Decimal -> número de la celda. Único lugar donde un monto deja de ser Decimal. */
const numeroCelda = (d: Decimal): number => Number(d.toString());

function pintar(celda: ExcelJS.Cell, argb: string) {
  celda.fill = relleno(argb);
}

function hojaPlaneacion(
  libro: ExcelJS.Workbook,
  logo: number,
  entrada: { readonly ejecutivo: string; readonly semana: Semana; readonly horas: readonly string[]; readonly bloques: readonly BloqueGuardado[] },
) {
  const hoja = libro.addWorksheet(HOJA_PLANEACION);
  ANCHOS_PLAN.forEach((ancho, i) => {
    hoja.getColumn(i + 1).width = ancho;
  });
  const columnas = Array.from({ length: ULTIMA_COLUMNA_PLAN }, (_, i) => i + 1);

  // Filas 1 y 2: encabezado azul con la imagen, el título y el ejecutivo.
  hoja.getRow(1).height = 81;
  hoja.getRow(2).height = 47.1;
  for (const r of [1, 2]) for (const c of columnas) pintar(hoja.getRow(r).getCell(c), COLOR.encabezado);
  hoja.mergeCells("A1:D2");
  hoja.mergeCells("E1:K1");
  hoja.mergeCells("E2:K2");
  const titulo = hoja.getCell("E1");
  titulo.value = tituloPlaneacion(entrada.semana);
  titulo.font = { name: "Arial", size: 22, color: { argb: COLOR.blanco } };
  titulo.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  const ejecutivo = hoja.getCell("E2");
  ejecutivo.value = `EJECUTIVO: ${mayusculas(entrada.ejecutivo)}`;
  ejecutivo.font = { name: "Arial", size: 18, color: { argb: COLOR.blanco } };
  ejecutivo.alignment = { horizontal: "center", vertical: "middle" };
  hoja.addImage(logo, "A1:D2");

  // Filas 4 a 6: días, fechas y ¿DÓNDE? / QUÉ.
  for (const r of [4, 5, 6]) hoja.getRow(r).height = 27;
  const rejilla = armarRejilla(entrada.semana, entrada.horas, entrada.bloques);
  rejilla.dias.forEach((dia, i) => {
    const col = 2 + i * 2;
    hoja.mergeCells(4, col, 4, col + 1);
    hoja.mergeCells(5, col, 5, col + 1);
    for (const c of [col, col + 1]) {
      pintar(hoja.getRow(4).getCell(c), COLOR.encabezado);
      pintar(hoja.getRow(5).getCell(c), COLOR.claro);
    }
    const nombre = hoja.getRow(4).getCell(col);
    nombre.value = DIAS[i];
    nombre.font = { name: "Arial", size: 14, bold: true, color: { argb: COLOR.blanco } };
    nombre.alignment = { horizontal: "center", vertical: "middle" };
    const fecha = hoja.getRow(5).getCell(col);
    fecha.value = fechaUtc(dia.fecha);
    fecha.numFmt = FORMATO_FECHA;
    fecha.font = { name: "Arial", size: 12, bold: true, color: { argb: COLOR.encabezado } };
    fecha.alignment = { horizontal: "center", vertical: "middle" };
  });
  const encabezados = hoja.getRow(6);
  ["HORA ", ...DIAS.flatMap(() => ["¿DÓNDE?", "QUÉ"])].forEach((texto, i) => {
    const c = encabezados.getCell(i + 1);
    c.value = texto;
    c.font = { name: "Arial", size: 11, bold: true, color: { argb: COLOR.blanco } };
    c.alignment = { horizontal: "center", vertical: "middle" };
    pintar(c, COLOR.oscuro);
  });

  // Desde la fila 7: una hora por fila; cada bloque en su par de columnas.
  rejilla.filas.forEach((f, i) => {
    const fila = hoja.getRow(7 + i);
    fila.height = 21;
    const valores: ExcelJS.CellValue[] = [horaExcel(f.hora), ...f.celdas.flatMap((c) => [c.donde, c.que])];
    columnas.forEach((col, j) => {
      const c = fila.getCell(col);
      c.value = valores[j] ?? null; // Una cadena siempre es texto: exceljs solo escribe fórmulas con { formula }.
      c.font = { name: "Arial", size: 11 };
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = BORDES;
      pintar(c, COLOR.rejilla);
    });
    fila.getCell(1).numFmt = FORMATO_HORA;
  });

  // Nota fija debajo de la rejilla.
  const filaNota = 7 + entrada.horas.length + SEPARACION_NOTA - 1;
  hoja.getRow(filaNota).height = 26.1;
  for (const c of columnas) pintar(hoja.getRow(filaNota).getCell(c), COLOR.oscuro);
  hoja.mergeCells(filaNota, 1, filaNota, ULTIMA_COLUMNA_PLAN);
  const nota = hoja.getRow(filaNota).getCell(1);
  nota.value = NOTA_PLAN;
  nota.font = { name: "Arial", size: 12, bold: true, color: { argb: COLOR.blanco } };
  nota.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
}

function hojaProyeccion(
  libro: ExcelJS.Workbook,
  logo: number,
  entrada: { readonly ejecutivo: string; readonly filas: readonly FilaGuardada[] },
) {
  const hoja = libro.addWorksheet(HOJA_PROYECCION);
  ANCHOS_PROYECCION.forEach((ancho, i) => {
    hoja.getColumn(i + 1).width = ancho;
  });
  const columnas = [1, 2, 3, 4, 5];

  hoja.getRow(1).height = 75.75;
  hoja.getRow(2).height = 23.25;
  hoja.getRow(3).height = 7.5;
  for (const c of columnas) {
    pintar(hoja.getRow(1).getCell(c), COLOR.encabezado);
    pintar(hoja.getRow(2).getCell(c), COLOR.claro);
  }
  hoja.mergeCells("A1:E1");
  hoja.mergeCells("A2:E2");
  hoja.addImage(logo, "A1:E1");
  const titulo = hoja.getCell("A2");
  titulo.value = "PROYECCIÓN SEMANAL";
  titulo.font = { name: "Arial", size: 11, bold: true, color: { argb: COLOR.encabezado } };
  titulo.alignment = { horizontal: "center", vertical: "middle" };

  const encabezados = hoja.getRow(4);
  ["FECHA", "EJECUTIVO", "CANTIDAD", "% CIERRE", "INVERSIONISTA"].forEach((texto, i) => {
    const c = encabezados.getCell(i + 1);
    c.value = texto;
    c.font = { name: "Arial", size: 11, bold: true, color: { argb: COLOR.blanco } };
    pintar(c, COLOR.oscuro);
  });

  // Desde la fila 5, ordenadas por fecha (estable). Filas alternadas en gris, como el estilo de la tabla original.
  const filas = [...entrada.filas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const ejecutivo = mayusculas(entrada.ejecutivo);
  filas.forEach((f, i) => {
    const fila = hoja.getRow(5 + i);
    const valores: ExcelJS.CellValue[] = [
      fechaUtc(f.fecha),
      ejecutivo,
      numeroCelda(f.cantidad),
      numeroCelda(f.cierre.div(100)),
      mayusculas(f.inversionista),
    ];
    valores.forEach((valor, j) => {
      const c = fila.getCell(j + 1);
      c.value = valor;
      c.font = { name: "Arial", size: 11 };
      c.border = { bottom: FINO };
      if (i % 2 === 0) pintar(c, "FFF2F2F2");
    });
    fila.getCell(1).numFmt = FORMATO_FECHA;
    fila.getCell(3).numFmt = FORMATO_CANTIDAD;
    fila.getCell(4).numFmt = FORMATO_CIERRE;
  });

  // Total: dos filas debajo de la última (con la proyección vacía, debajo de la fila 5).
  const ultima = 4 + Math.max(filas.length, 1);
  const suma = filas.reduce((s, f) => s.plus(f.cantidad), new Decimal(0));
  const total = hoja.getRow(ultima + 2).getCell(3);
  total.value = { formula: `SUM(C5:C${ultima})`, result: numeroCelda(suma) };
  total.numFmt = FORMATO_TOTAL;
  total.font = { name: "Arial", size: 11, bold: true };
  total.border = BORDES;
}

export async function exportarPlanYProyeccion(entrada: {
  readonly ejecutivo: string;
  readonly semana: Semana;
  /** Horas de la semilla (plan_semanal.horas). */
  readonly horas: readonly string[];
  readonly bloques: readonly BloqueGuardado[];
  readonly filas: readonly FilaGuardada[];
}): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = "Crediflexi Inversiones";
  const logo = libro.addImage({ buffer: readFileSync(RUTA_LOGO) as unknown as ExcelJS.Buffer, extension: "png" });
  hojaPlaneacion(libro, logo, entrada);
  hojaProyeccion(libro, logo, entrada);
  return Buffer.from(await libro.xlsx.writeBuffer());
}
