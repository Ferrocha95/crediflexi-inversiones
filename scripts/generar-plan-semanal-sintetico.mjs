// Genera seed/ejemplos/plan-semanal-sintetico.xlsx: plan y proyección semanal de
// EJEMPLO con datos SINTÉTICOS (nombres y montos inventados), para /plan-semanal.
//
//   node scripts/generar-plan-semanal-sintetico.mjs [AAAA-MM-DD]
//
// La fecha (por omisión, hoy en la Ciudad de México) elige la semana: de su lunes
// a su viernes.
//
// Formato: las hojas PLANEACIÓN SEMANAL y PROYECCIÓN SEMANAL siguen
// docs/FORMATOS_EXCEL.md §2 (versión exportada: A = HORA y luego LUN a VIE de dos
// columnas). La hoja META Y CAPTACIÓN es un SUPUESTO (§5 de ese documento): el
// archivo real documentado no trae meta ni captado; pendiente de confirmar con
// Félix/Sistemas. NUNCA lleva datos bancarios ni de identidad.

import ExcelJS from "exceljs";
import { mkdirSync } from "node:fs";
import path from "node:path";

const SALIDA = path.join(process.cwd(), "seed", "ejemplos", "plan-semanal-sintetico.xlsx");
const EJECUTIVO = "EJECUTIVA SINTÉTICA DEMO";
const DIAS = ["LUN", "MAR", "MIÉ", "JUE", "VIE"];
const INVERSIONISTAS = ["Aurora Benítez Lara", "Ramiro Ocampo Gil", "Silvia Treviño Mora", "Tomás Ibarra Ruiz", "Noemí Cordero Paz", "Gael Fuentes Rivas"];

function hoyEnMexico() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

const base = process.argv[2] ?? hoyEnMexico();
if (!/^\d{4}-\d{2}-\d{2}$/.test(base)) {
  console.error(`La fecha "${base}" no tiene el formato AAAA-MM-DD.`);
  process.exit(1);
}
const dia = new Date(`${base}T00:00:00Z`);
const lunes = new Date(dia.getTime() - ((dia.getUTCDay() + 6) % 7) * 86_400_000);
const fechaDia = (i) => new Date(lunes.getTime() + i * 86_400_000);

const libro = new ExcelJS.Workbook();
libro.creator = "Crediflexi (datos sintéticos)";

// --- PLANEACIÓN SEMANAL (§2): fila 4 días, 5 fechas, 6 ¿DÓNDE?/QUÉ, 7 a 16 horas.
const plan = libro.addWorksheet("PLANEACIÓN SEMANAL");
plan.getCell("A1").value = `PLANEACIÓN SEMANAL (EJEMPLO SINTÉTICO)`;
plan.getCell("A2").value = `EJECUTIVO: ${EJECUTIVO}`;
plan.getCell("A6").value = "HORA ";
const ACTIVIDADES = [
  ["SUCURSAL", "LLAMADAS"],
  ["CAMPO", "CARTA INVITACION"],
  ["SUCURSAL", "GESTION CARTERA"],
  ["COMIDA", "COMIDA"],
  ["CAMPO", "CITA CON PROSPECTO SINTÉTICO"],
];
DIAS.forEach((d, i) => {
  const col = 2 + i * 2;
  plan.getCell(4, col).value = d;
  plan.mergeCells(4, col, 4, col + 1);
  plan.getCell(5, col).value = fechaDia(i);
  plan.getCell(5, col).numFmt = "d/m/yyyy";
  plan.mergeCells(5, col, 5, col + 1);
  plan.getCell(6, col).value = "¿DÓNDE?";
  plan.getCell(6, col + 1).value = "QUÉ";
});
for (let h = 9; h <= 18; h++) {
  const fila = 7 + (h - 9);
  plan.getCell(fila, 1).value = `${h}:00`;
  DIAS.forEach((_, i) => {
    // Unas horas libres para que el plan se vea real.
    if ((h + i) % 3 === 0) return;
    const [donde, que] = ACTIVIDADES[(h + i) % ACTIVIDADES.length];
    plan.getCell(fila, 2 + i * 2).value = donde;
    plan.getCell(fila, 3 + i * 2).value = que;
  });
}
plan.getCell("A24").value = "NOTA: POSIBLES CITAS EN EL TRANSCURSO DE LA SEMANA, SE NOTIFICARÁ A GERENCIA Y SE EDITARÁ ESTE PLAN SEMANAL";

// --- PROYECCIÓN SEMANAL (§2): encabezados en la fila 4, datos desde la 5.
const proy = libro.addWorksheet("PROYECCIÓN SEMANAL");
proy.getCell("A2").value = "PROYECCIÓN SEMANAL";
proy.getRow(4).values = ["FECHA", "EJECUTIVO", "CANTIDAD", "% CIERRE", "INVERSIONISTA"];
const PROYECCION = [
  [0, 250000, 0.8],
  [1, 500000, 0.5],
  [2, 150000, 0.9],
  [3, 1000000, 0.3],
  [4, 300000, 0.6],
  [4, 200000, 0.7],
];
PROYECCION.forEach(([d, cantidad, cierre], i) => {
  const fila = proy.getRow(5 + i);
  fila.values = [fechaDia(d), EJECUTIVO, cantidad, cierre, INVERSIONISTAS[i]];
  fila.getCell(1).numFmt = "d/m/yyyy";
  fila.getCell(3).numFmt = "[$$-80A] #,##0.00";
  fila.getCell(4).numFmt = "0%";
});

// --- META Y CAPTACIÓN (§5): meta MENSUAL en B2 (Félix, 2/12/2026: no existe meta
// semanal); captado por día desde la fila 5. 1,000,000 = metas_mensuales.EJECUTIVO
// de la semilla. Lo captado deberá salir de Cartera cuando tenga datos reales.
const meta = libro.addWorksheet("META Y CAPTACIÓN");
meta.getCell("A1").value = "META Y CAPTACIÓN DEL MES (EJEMPLO SINTÉTICO)";
meta.getCell("A2").value = "META MENSUAL";
meta.getCell("B2").value = 1000000;
meta.getCell("B2").numFmt = "[$$-80A] #,##0.00";
meta.getRow(4).values = ["FECHA", "CAPTADO"];
const CAPTADO = [180000, 0, 350000, 120000, 0];
CAPTADO.forEach((monto, i) => {
  const fila = meta.getRow(5 + i);
  fila.values = [fechaDia(i), monto];
  fila.getCell(1).numFmt = "d/m/yyyy";
  fila.getCell(2).numFmt = "[$$-80A] #,##0.00";
});

for (const h of libro.worksheets) h.columns.forEach((c) => (c.width = 18));

mkdirSync(path.dirname(SALIDA), { recursive: true });
await libro.xlsx.writeFile(SALIDA);
console.log(`Listo: ${path.relative(process.cwd(), SALIDA)} (semana del ${lunes.toISOString().slice(0, 10)}).`);
