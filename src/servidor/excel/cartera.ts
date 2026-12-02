import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import type { InversionCartera } from "../../aplicacion/cartera/vencimientos";
import { Decimal } from "../../domain/comun/decimal";

/**
 * Lee la cartera de un archivo Excel (Cartera básica/visual, 1/12/2026).
 * Por ahora SOLO el ejemplo sintético del repositorio: sin sincronización diaria
 * (bloqueada hasta saber dónde dejará Félix el archivo real) y sin subida.
 *
 * SUPUESTO de formato: hojas cuyo nombre termina en _Vigente, _Abiertos o
 * _Vencidos; en cada una, una fila de encabezados (en las primeras 10) con
 * INVERSION, CLIENTE, MONTO y una columna con VENCIMIENTO. Las columnas se buscan
 * por su nombre, sin importar orden, mayúsculas ni acentos.
 *
 * Si alguna hoja trae una columna bancaria o de identidad (CLABE, cuenta,
 * tarjeta, RFC, CURP), se rechaza el archivo completo: la app no guarda ni
 * muestra esos datos (CLAUDE.md, alcance vigente).
 */

export const RUTA_CARTERA_EJEMPLO = path.join(process.cwd(), "seed", "ejemplos", "cartera-sintetica.xlsx");

const RE_HOJA = /_(vigente|abiertos|vencidos)$/i;
const RE_SENSIBLE = /\b(CLABE|CUENTA|TARJETA|RFC|CURP|INE)\b/;

export interface LecturaCartera {
  readonly inversiones: readonly InversionCartera[];
  readonly hojas: readonly string[];
  /** Filas que no se pudieron leer, con el motivo (no detienen la lectura). */
  readonly avisos: readonly string[];
}

export type ResultadoLectura = { readonly ok: true; readonly lectura: LecturaCartera } | { readonly ok: false; readonly mensaje: string };

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();

function texto(valor: ExcelJS.CellValue): string {
  if (valor === null || valor === undefined) return "";
  if (typeof valor === "string") return valor;
  if (typeof valor === "number") return String(valor);
  if (valor instanceof Date) return valor.toISOString();
  if (typeof valor === "object" && "richText" in valor) return valor.richText.map((r) => r.text).join("");
  return "";
}

function esFormula(valor: ExcelJS.CellValue): boolean {
  return typeof valor === "object" && valor !== null && ("formula" in valor || "sharedFormula" in valor);
}

function monto(valor: ExcelJS.CellValue): Decimal | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return new Decimal(String(valor));
  if (typeof valor === "string") {
    const limpio = valor.replace(/[$,\s]/g, "");
    if (/^\d+(\.\d{1,2})?$/.test(limpio)) return new Decimal(limpio);
  }
  return null;
}

function fecha(valor: ExcelJS.CellValue): string | null {
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) return valor.toISOString().slice(0, 10);
  if (typeof valor === "string") {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(valor.trim());
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) return valor.trim();
  }
  return null;
}

export async function leerCartera(ruta: string = RUTA_CARTERA_EJEMPLO): Promise<ResultadoLectura> {
  let bytes: Buffer;
  try {
    bytes = await readFile(ruta);
  } catch {
    return {
      ok: false,
      mensaje: `No se encontró el archivo de cartera de ejemplo (${path.basename(ruta)}). Genéralo con «npm run cartera:ejemplo» y recarga la página.`,
    };
  }

  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    return { ok: false, mensaje: "El archivo de cartera no se pudo abrir como Excel (.xlsx). Revisa que no esté dañado." };
  }

  const hojas = libro.worksheets.filter((h) => RE_HOJA.test(h.name));
  if (hojas.length === 0) {
    return { ok: false, mensaje: "El archivo de cartera no tiene hojas que terminen en _Vigente, _Abiertos o _Vencidos." };
  }

  const inversiones: InversionCartera[] = [];
  const avisos: string[] = [];

  for (const hoja of hojas) {
    // Fila de encabezados: la primera (de las 10 primeras) que tenga INVERSION.
    let filaEncabezados = 0;
    const columnas = new Map<string, number>();
    for (let r = 1; r <= Math.min(10, hoja.rowCount); r++) {
      const fila = hoja.getRow(r);
      const nombres = new Map<string, number>();
      fila.eachCell((celda, c) => nombres.set(normalizar(texto(celda.value)), c));
      if ([...nombres.keys()].some((n) => n.startsWith("INVERSION"))) {
        filaEncabezados = r;
        for (const [n, c] of nombres) {
          const sensible = RE_SENSIBLE.exec(n);
          if (sensible) {
            return {
              ok: false,
              mensaje: `La hoja ${hoja.name} trae la columna «${n}». La app no guarda ni muestra datos bancarios ni de identidad: quita esa columna del archivo.`,
            };
          }
          if (n.startsWith("INVERSION")) columnas.set("inversion", c);
          else if (n.startsWith("CLIENTE")) columnas.set("cliente", c);
          else if (n.startsWith("MONTO")) columnas.set("monto", c);
          else if (n.includes("VENCIMIENTO")) columnas.set("vencimiento", c);
        }
        break;
      }
    }
    const faltan = ["inversion", "cliente", "monto", "vencimiento"].filter((k) => !columnas.has(k));
    if (filaEncabezados === 0 || faltan.length > 0) {
      avisos.push(`La hoja ${hoja.name} no tiene las columnas INVERSION, CLIENTE, MONTO y VENCIMIENTO; no se leyó.`);
      continue;
    }

    for (let r = filaEncabezados + 1; r <= hoja.rowCount; r++) {
      const fila = hoja.getRow(r);
      const valor = (k: string) => fila.getCell(columnas.get(k)!).value;
      const inversion = texto(valor("inversion")).trim();
      if (inversion === "") continue; // fila vacía
      if (["inversion", "cliente", "monto", "vencimiento"].some((k) => esFormula(valor(k)))) {
        avisos.push(`${hoja.name}, fila ${r}: tiene una fórmula; no se leyó.`);
        continue;
      }
      const m = monto(valor("monto"));
      const v = fecha(valor("vencimiento"));
      if (m === null) {
        avisos.push(`${hoja.name}, fila ${r} (${inversion}): el monto no es un número; no se leyó.`);
        continue;
      }
      if (v === null) {
        avisos.push(`${hoja.name}, fila ${r} (${inversion}): la fecha de vencimiento no es válida; no se leyó.`);
        continue;
      }
      inversiones.push({ inversion, cliente: texto(valor("cliente")).trim(), monto: m, vencimiento: v, hoja: hoja.name });
    }
  }

  return { ok: true, lectura: { inversiones, hojas: hojas.map((h) => h.name), avisos } };
}
