import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import type { CaptadoDia, FilaProyeccion } from "../../aplicacion/planSemanal/avance";
import { Decimal } from "../../domain/comun/decimal";
import { esFormula, fecha, monto, texto } from "./celdas";
import { normalizarEncabezado as normalizar, rechazoPorColumnaProhibida } from "./columnasProhibidas";

/**
 * Lee el archivo semanal «PLAN Y PROYECCIÓN SEMANAL» (versión básica/visual,
 * 1/12/2026). Por ahora SOLO el ejemplo sintético del repositorio; sin subida ni
 * sincronización.
 *
 * Formato (docs/FORMATOS_EXCEL.md §2 y §5):
 *  - PLANEACIÓN SEMANAL: una fila con LUN…VIE (cada día en dos columnas,
 *    ¿DÓNDE? y QUÉ), debajo la fecha de cada día, luego la fila ¿DÓNDE?/QUÉ con
 *    HORA en su columna, y una fila por hora.
 *  - PROYECCIÓN SEMANAL: encabezados FECHA · EJECUTIVO · CANTIDAD · % CIERRE ·
 *    INVERSIONISTA, buscados por nombre.
 *  - META Y CAPTACIÓN: «META MENSUAL» con su monto a la derecha, y encabezados
 *    FECHA · CAPTADO. Confirmado con Félix (2/12/2026): la meta es MENSUAL; no
 *    existe meta semanal y no se deriva una. Que vengan en esta hoja del archivo
 *    sigue siendo un SUPUESTO de formato.
 * Las hojas se buscan por nombre sin acentos ni mayúsculas. Una hoja que falta
 * no detiene la lectura: se avisa.
 *
 * Candado (no se relaja): si un encabezado de cualquier hoja nombra un dato
 * bancario o de identidad (CLABE, cuenta, tarjeta, RFC, CURP, INE), se rechaza el
 * archivo completo.
 */

export const RUTA_PLAN_EJEMPLO = path.join(process.cwd(), "seed", "ejemplos", "plan-semanal-sintetico.xlsx");

const DIAS_HABILES = ["LUN", "MAR", "MIE", "JUE", "VIE"] as const;

export interface DiaPlan {
  readonly etiqueta: string;
  /** AAAA-MM-DD, o null si la celda de la fecha no se pudo leer. */
  readonly fecha: string | null;
}

export interface HoraPlan {
  readonly hora: string;
  /** Una por día, en el orden de `dias`. */
  readonly celdas: readonly { readonly donde: string; readonly que: string }[];
}

export interface PlanSemanal {
  readonly ejecutivo: string | null;
  readonly dias: readonly DiaPlan[];
  readonly horas: readonly HoraPlan[];
  readonly proyeccion: readonly FilaProyeccion[];
  readonly meta: Decimal | null;
  readonly captadoPorDia: readonly CaptadoDia[];
  readonly avisos: readonly string[];
}

export type ResultadoPlan = { readonly ok: true; readonly plan: PlanSemanal } | { readonly ok: false; readonly mensaje: string };

/** Rechazo si alguna celda de la fila (de encabezados) nombra un dato prohibido. */
function revisarEncabezados(hoja: ExcelJS.Worksheet, fila: number): string | null {
  let rechazo: string | null = null;
  hoja.getRow(fila).eachCell((celda) => {
    rechazo ??= rechazoPorColumnaProhibida(hoja.name, normalizar(texto(celda.value)));
  });
  return rechazo;
}

/** Primera fila (de las 10 primeras) con todas las etiquetas; columnas por etiqueta (empieza o contiene). */
function buscarEncabezados(hoja: ExcelJS.Worksheet, requeridas: readonly string[]): { fila: number; columnas: Map<string, number> } | null {
  for (let r = 1; r <= Math.min(10, hoja.rowCount); r++) {
    const columnas = new Map<string, number>();
    hoja.getRow(r).eachCell((celda, c) => {
      const n = normalizar(texto(celda.value));
      for (const req of requeridas) if (!columnas.has(req) && n.includes(req)) columnas.set(req, c);
    });
    if (requeridas.every((req) => columnas.has(req))) return { fila: r, columnas };
  }
  return null;
}

function hora(valor: ExcelJS.CellValue): string {
  if (valor instanceof Date) return `${valor.getUTCHours()}:${String(valor.getUTCMinutes()).padStart(2, "0")}`;
  if (typeof valor === "number" && valor >= 0 && valor < 1) {
    const minutos = Math.round(valor * 24 * 60);
    return `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, "0")}`;
  }
  return texto(valor).trim();
}

function cierre(valor: ExcelJS.CellValue): Decimal | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return new Decimal(String(valor));
  if (typeof valor === "string") {
    const m = /^(\d{1,3}(?:\.\d+)?)\s*%$/.exec(valor.trim());
    if (m) return new Decimal(m[1]).div(100);
  }
  return null;
}

function leerPlan(hoja: ExcelJS.Worksheet, avisos: string[]): { rechazo: string | null; ejecutivo: string | null; dias: DiaPlan[]; horas: HoraPlan[] } {
  let ejecutivo: string | null = null;
  for (let r = 1; r <= 3; r++) {
    hoja.getRow(r).eachCell((celda) => {
      const t = texto(celda.value).trim();
      if (/^EJECUTIVO:/i.test(t)) ejecutivo = t.replace(/^EJECUTIVO:\s*/i, "");
    });
  }

  const vacio = { ejecutivo, dias: [], horas: [] };
  const filaDias = [...Array(Math.min(10, hoja.rowCount)).keys()].map((i) => i + 1).find((r) => {
    let hay = false;
    hoja.getRow(r).eachCell((c) => (hay ||= normalizar(texto(c.value)) === "LUN"));
    return hay;
  });
  const encabezados = buscarEncabezados(hoja, ["HORA", "DONDE"]);
  if (filaDias === undefined || encabezados === null) {
    avisos.push(`La hoja ${hoja.name} no tiene la fila de días (LUN…VIE) o la de HORA y ¿DÓNDE?; el plan no se leyó.`);
    return { rechazo: null, ...vacio };
  }
  const rechazo = revisarEncabezados(hoja, filaDias) ?? revisarEncabezados(hoja, encabezados.fila);
  if (rechazo) return { rechazo, ...vacio };

  const columnasDia: { etiqueta: string; columna: number }[] = [];
  hoja.getRow(filaDias).eachCell((celda, c) => {
    // Cada día va en dos celdas combinadas: solo cuenta la maestra.
    if (celda.isMerged && celda.master.address !== celda.address) return;
    const n = normalizar(texto(celda.value));
    if ((DIAS_HABILES as readonly string[]).includes(n)) columnasDia.push({ etiqueta: texto(celda.value).trim(), columna: c });
  });
  const dias = columnasDia.map((d) => ({ etiqueta: d.etiqueta, fecha: fecha(hoja.getCell(filaDias + 1, d.columna).value) }));

  const columnaHora = encabezados.columnas.get("HORA")!;
  const horas: HoraPlan[] = [];
  for (let r = encabezados.fila + 1; r <= Math.min(encabezados.fila + 30, hoja.rowCount); r++) {
    const h = hora(hoja.getCell(r, columnaHora).value);
    if (!/^\d{1,2}:\d{2}/.test(h)) break;
    horas.push({
      hora: h,
      celdas: columnasDia.map((d) => ({
        donde: texto(hoja.getCell(r, d.columna).value).trim(),
        que: texto(hoja.getCell(r, d.columna + 1).value).trim(),
      })),
    });
  }
  return { rechazo: null, ejecutivo, dias, horas };
}

function leerProyeccion(hoja: ExcelJS.Worksheet, avisos: string[]): { rechazo: string | null; filas: FilaProyeccion[] } {
  const enc = buscarEncabezados(hoja, ["FECHA", "EJECUTIVO", "CANTIDAD", "CIERRE", "INVERSIONISTA"]);
  if (enc === null) {
    avisos.push(`La hoja ${hoja.name} no tiene los encabezados FECHA, EJECUTIVO, CANTIDAD, % CIERRE e INVERSIONISTA; la proyección no se leyó.`);
    return { rechazo: null, filas: [] };
  }
  const rechazo = revisarEncabezados(hoja, enc.fila);
  if (rechazo) return { rechazo, filas: [] };

  const col = (k: string) => enc.columnas.get(k)!;
  const filas: FilaProyeccion[] = [];
  for (let r = enc.fila + 1; r <= hoja.rowCount; r++) {
    const v = (k: string) => hoja.getCell(r, col(k)).value;
    if (texto(v("FECHA")).trim() === "" && texto(v("INVERSIONISTA")).trim() === "") continue; // vacía o total
    if (["FECHA", "CANTIDAD", "CIERRE"].some((k) => esFormula(v(k)))) {
      avisos.push(`${hoja.name}, fila ${r}: tiene una fórmula; no se leyó.`);
      continue;
    }
    const f = fecha(v("FECHA"));
    const cantidad = monto(v("CANTIDAD"));
    const c = cierre(v("CIERRE"));
    if (f === null || cantidad === null || c === null) {
      avisos.push(`${hoja.name}, fila ${r}: la fecha, la cantidad o el % de cierre no se pudieron leer; no se leyó.`);
      continue;
    }
    filas.push({ fecha: f, ejecutivo: texto(v("EJECUTIVO")).trim(), cantidad, cierre: c, inversionista: texto(v("INVERSIONISTA")).trim() });
  }
  return { rechazo: null, filas };
}

/**
 * Meta mensual y captado por día.
 *
 * PENDIENTE (intención documentada, NO implementada): Félix confirmó el 2/12/2026
 * que «lo captado» se calcula de Cartera. Mientras Cartera no tenga datos reales
 * conectados, lo captado se sigue leyendo de la tabla FECHA · CAPTADO de este
 * archivo de ejemplo. Cuando los tenga, el captado del mes debe DERIVARSE de
 * Cartera (src/servidor/excel/cartera.ts o su sucesor en la base) y dejar de
 * leerse de un archivo aparte; qué cuenta para la meta ya está en la semilla
 * (parametros.cuenta_para_meta: captación nueva e incremento de capital).
 */
function leerMeta(hoja: ExcelJS.Worksheet, avisos: string[]): { rechazo: string | null; meta: Decimal | null; captado: CaptadoDia[] } {
  let meta: Decimal | null = null;
  for (let r = 1; r <= Math.min(10, hoja.rowCount); r++) {
    hoja.getRow(r).eachCell((celda, c) => {
      if (normalizar(texto(celda.value)) === "META MENSUAL") meta = monto(hoja.getCell(r, c + 1).value);
    });
  }
  if (meta === null) avisos.push(`La hoja ${hoja.name} no trae «META MENSUAL» con su monto a la derecha.`);

  const enc = buscarEncabezados(hoja, ["FECHA", "CAPTADO"]);
  if (enc === null) {
    avisos.push(`La hoja ${hoja.name} no tiene los encabezados FECHA y CAPTADO; lo captado no se leyó.`);
    return { rechazo: null, meta, captado: [] };
  }
  const rechazo = revisarEncabezados(hoja, enc.fila);
  if (rechazo) return { rechazo, meta: null, captado: [] };

  const captado: CaptadoDia[] = [];
  for (let r = enc.fila + 1; r <= hoja.rowCount; r++) {
    const vf = hoja.getCell(r, enc.columnas.get("FECHA")!).value;
    const vm = hoja.getCell(r, enc.columnas.get("CAPTADO")!).value;
    if (texto(vf).trim() === "") continue;
    const f = fecha(vf);
    const m = esFormula(vm) ? null : monto(vm);
    if (f === null || m === null) {
      avisos.push(`${hoja.name}, fila ${r}: la fecha o el monto captado no se pudieron leer; no se leyó.`);
      continue;
    }
    captado.push({ fecha: f, monto: m });
  }
  return { rechazo: null, meta, captado };
}

export async function leerPlanSemanal(ruta: string = RUTA_PLAN_EJEMPLO): Promise<ResultadoPlan> {
  let bytes: Buffer;
  try {
    bytes = await readFile(ruta);
  } catch {
    return {
      ok: false,
      mensaje: `No se encontró el archivo de plan semanal de ejemplo (${path.basename(ruta)}). Genéralo con «npm run plan:ejemplo» y recarga la página.`,
    };
  }
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    return { ok: false, mensaje: "El archivo de plan semanal no se pudo abrir como Excel (.xlsx). Revisa que no esté dañado." };
  }

  const hoja = (nombre: string) => libro.worksheets.find((h) => normalizar(h.name) === nombre);
  const avisos: string[] = [];

  // Candado en TODAS las hojas, también las que no se leen: cualquier fila de las
  // 10 primeras que parezca de encabezados (≥ 2 celdas con texto) se revisa.
  for (const h of libro.worksheets) {
    for (let r = 1; r <= Math.min(10, h.rowCount); r++) {
      let celdasConTexto = 0;
      h.getRow(r).eachCell((c) => (celdasConTexto += typeof c.value === "string" ? 1 : 0));
      if (celdasConTexto >= 2) {
        const rechazo = revisarEncabezados(h, r);
        if (rechazo) return { ok: false, mensaje: rechazo };
      }
    }
  }

  const hp = hoja("PLANEACION SEMANAL");
  const plan = hp ? leerPlan(hp, avisos) : { rechazo: null, ejecutivo: null, dias: [], horas: [] };
  if (!hp) avisos.push("El archivo no trae la hoja PLANEACIÓN SEMANAL.");

  const hpr = hoja("PROYECCION SEMANAL");
  const proyeccion = hpr ? leerProyeccion(hpr, avisos) : { rechazo: null, filas: [] };
  if (!hpr) avisos.push("El archivo no trae la hoja PROYECCIÓN SEMANAL.");

  const hm = hoja("META Y CAPTACION");
  const meta = hm ? leerMeta(hm, avisos) : { rechazo: null, meta: null, captado: [] };
  if (!hm) avisos.push("El archivo no trae la hoja META Y CAPTACIÓN (supuesta): no hay meta ni captado.");

  const rechazo = plan.rechazo ?? proyeccion.rechazo ?? meta.rechazo;
  if (rechazo) return { ok: false, mensaje: rechazo };

  return {
    ok: true,
    plan: {
      ejecutivo: plan.ejecutivo,
      dias: plan.dias,
      horas: plan.horas,
      proyeccion: proyeccion.filas,
      meta: meta.meta,
      captadoPorDia: meta.captado,
      avisos,
    },
  };
}
