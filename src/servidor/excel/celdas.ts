import "server-only";
import type ExcelJS from "exceljs";
import { Decimal } from "../../domain/comun/decimal";

/** Ayudantes comunes de los lectores de Excel (Cartera, Plan semanal). */

/** Texto visible de una celda (texto, número, texto enriquecido); fechas en ISO. */
export function texto(valor: ExcelJS.CellValue): string {
  if (valor === null || valor === undefined) return "";
  if (typeof valor === "string") return valor;
  if (typeof valor === "number") return String(valor);
  if (valor instanceof Date) return valor.toISOString();
  if (typeof valor === "object" && "richText" in valor) return valor.richText.map((r) => r.text).join("");
  return "";
}

/** true si la celda es una fórmula: nunca se evalúa. */
export function esFormula(valor: ExcelJS.CellValue): boolean {
  return typeof valor === "object" && valor !== null && ("formula" in valor || "sharedFormula" in valor);
}

/** Monto en pesos (número, o texto con $ y comas), con decimal.js; null si no es monto. */
export function monto(valor: ExcelJS.CellValue): Decimal | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return new Decimal(String(valor));
  if (typeof valor === "string") {
    const limpio = valor.replace(/[$,\s]/g, "");
    if (/^\d+(\.\d{1,2})?$/.test(limpio)) return new Decimal(limpio);
  }
  return null;
}

/** Fecha AAAA-MM-DD (fecha de Excel, D/M/AAAA o AAAA-MM-DD); null si no es fecha. */
export function fecha(valor: ExcelJS.CellValue): string | null {
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) return valor.toISOString().slice(0, 10);
  if (typeof valor === "string") {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(valor.trim());
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) return valor.trim();
  }
  return null;
}
