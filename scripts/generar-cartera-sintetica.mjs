// Genera seed/ejemplos/cartera-sintetica.xlsx: cartera de EJEMPLO con datos
// SINTÉTICOS (nombres y montos inventados), para la pantalla /cartera.
//
//   node scripts/generar-cartera-sintetica.mjs [AAAA-MM-DD]
//
// La fecha (por omisión, hoy en la Ciudad de México) es el "hoy" del ejemplo: los
// vencimientos se reparten alrededor de ella para que haya de todos los grupos.
//
// SUPUESTO (1/12/2026): el formato real del archivo de Junius no está documentado
// en el repositorio. Las hojas siguen los nombres que dio Fernando (*_Vigente,
// *_Abiertos, *_Vencidos) y las columnas son un supuesto; la pantalla las busca por
// su nombre, así que ajustarlas al formato real es cambiar los encabezados.
// NUNCA lleva datos bancarios (CLABE, cuenta, tarjeta) ni datos de identidad.

import ExcelJS from "exceljs";
import { mkdirSync } from "node:fs";
import path from "node:path";

const SALIDA = path.join(process.cwd(), "seed", "ejemplos", "cartera-sintetica.xlsx");
const ENCABEZADOS = ["INVERSION", "CLIENTE", "ENTIDAD", "MONTO", "PLAZO (MESES)", "FECHA INICIO", "FECHA VENCIMIENTO"];

const NOMBRES = ["Alma", "Bruno", "Celia", "Darío", "Elena", "Fausto", "Gloria", "Héctor", "Irene", "Joaquín", "Karla", "Lorenzo", "Marina", "Nicolás", "Olivia", "Pablo", "Regina", "Saúl", "Tania", "Ulises"];
const APELLIDOS = ["Arriaga", "Benítez", "Cordero", "Delgadillo", "Escamilla", "Fuentes", "Galindo", "Huerta", "Ibarra", "Jaramillo", "Lozano", "Montiel", "Navarro", "Ocampo", "Pineda", "Quiroz", "Robles", "Solís", "Treviño", "Villaseñor"];
const PLAZOS = [6, 12, 18, 24];
const ENTIDADES = ["CREDIFLEXI", "RAMI SISE"];

// Generador pseudoaleatorio con semilla fija (mulberry32): el archivo sale igual cada vez.
function aleatorio(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const azar = aleatorio(20261201);
const entre = (min, max) => min + Math.floor(azar() * (max - min + 1));
const elegir = (lista) => lista[Math.floor(azar() * lista.length)];

function hoyEnMexico() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

const hoyTexto = process.argv[2] ?? hoyEnMexico();
if (!/^\d{4}-\d{2}-\d{2}$/.test(hoyTexto)) {
  console.error(`La fecha "${hoyTexto}" no tiene el formato AAAA-MM-DD.`);
  process.exit(1);
}
const HOY = new Date(`${hoyTexto}T00:00:00Z`);
const masDias = (d, n) => new Date(d.getTime() + n * 86_400_000);
const menosMeses = (d, m) => {
  const r = new Date(d);
  r.setUTCMonth(r.getUTCMonth() - m);
  return r;
};
const masMeses = (d, m) => {
  const r = new Date(d);
  r.setUTCMonth(r.getUTCMonth() + m);
  return r;
};

let folio = 1;
const usados = new Set();
function cliente() {
  for (;;) {
    const n = `${elegir(NOMBRES)} ${elegir(APELLIDOS)} ${elegir(APELLIDOS)}`;
    if (!usados.has(n)) {
      usados.add(n);
      return n;
    }
  }
}
function fila({ vencimiento, inicio }) {
  const plazo = elegir(PLAZOS);
  const v = vencimiento ?? masMeses(inicio, plazo);
  const i = inicio ?? menosMeses(vencimiento, plazo);
  return [
    `INV-2026-${String(folio++).padStart(4, "0")}`,
    cliente(),
    elegir(ENTIDADES),
    entre(10, 500) * 5000, // de $50,000 a $2,500,000, en múltiplos de $5,000
    plazo,
    i,
    v,
  ];
}

const hojas = {
  // Vigentes: vencen de 1 a 200 días después de hoy (cubre todos los grupos).
  Cartera_Vigente: Array.from({ length: 28 }, () => fila({ vencimiento: masDias(HOY, entre(1, 200)) })),
  // Abiertas (SUPUESTO: inversiones abiertas en los últimos 20 días).
  Cartera_Abiertos: Array.from({ length: 6 }, () => fila({ inicio: masDias(HOY, -entre(0, 20)) })),
  // Vencidas: vencieron de 1 a 45 días antes de hoy.
  Cartera_Vencidos: Array.from({ length: 6 }, () => fila({ vencimiento: masDias(HOY, -entre(1, 45)) })),
};

const libro = new ExcelJS.Workbook();
libro.creator = "Crediflexi (datos sintéticos)";
for (const [nombre, filas] of Object.entries(hojas)) {
  const hoja = libro.addWorksheet(nombre);
  hoja.addRow(ENCABEZADOS).font = { bold: true };
  for (const f of filas) hoja.addRow(f);
  hoja.getColumn(4).numFmt = "#,##0.00";
  hoja.getColumn(6).numFmt = "d/m/yyyy";
  hoja.getColumn(7).numFmt = "d/m/yyyy";
  hoja.columns.forEach((c, i) => (c.width = [16, 34, 14, 16, 14, 14, 18][i]));
}

mkdirSync(path.dirname(SALIDA), { recursive: true });
await libro.xlsx.writeFile(SALIDA);
const total = Object.values(hojas).reduce((s, f) => s + f.length, 0);
console.log(`Listo: ${path.relative(process.cwd(), SALIDA)} (${total} inversiones sintéticas, hoy = ${hoyTexto}).`);
