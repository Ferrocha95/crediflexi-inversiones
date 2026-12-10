import { Decimal } from "../../domain/comun/decimal";
import { diasEntre } from "../cartera/vencimientos";
import { fechaIsoEnMexico } from "../fecha";
import {
  COLUMNAS_EVENTOS,
  COLUMNAS_VIGENTES,
  TIPO_COLUMNA,
  type ColumnaEvento,
  type ColumnaVigente,
} from "./columnas";

/**
 * Convierte las filas crudas de la plataforma (o de la fuente sintética) en
 * inversiones y eventos para las pantallas (plan v4, §2.3). Pura.
 *
 * - Fechas: texto AAAA-MM-DD validado; nunca se convierten a Date.
 * - Montos y sobretasa: texto decimal → Decimal. Un número (number) se rechaza:
 *   ningún monto pasa por number (regla 3 de CLAUDE.md).
 * - Una fila con columnas fuera de la lista, o con un dato obligatorio inválido,
 *   se descarta con un motivo que solo nombra la clave y la columna (nunca el
 *   nombre del inversionista ni el valor).
 * - Los días para vencer NO vienen en la fila: se calculan con diasParaVencer
 *   (fecha_fin − hoy, hoy en la Ciudad de México; D4).
 */

export interface InversionVigente {
  readonly clave: string;
  readonly universo: string | null;
  readonly gerenteInversion: string | null;
  readonly gerenteEjecutivo: string | null;
  readonly ejecutivo: string | null;
  readonly inversionista: string | null;
  /** AAAA-MM-DD */
  readonly apertura: string | null;
  /** AAAA-MM-DD */
  readonly fechaFin: string;
  readonly plazo: number | null;
  /** monto_original: «Monto de apertura». */
  readonly montoApertura: Decimal;
  /** saldo_vigente_corte: «Saldo al corte». */
  readonly saldoAlCorte: Decimal;
  readonly tipoPago: string | null;
  readonly tipoRendimiento: string | null;
  readonly sobretasaActual: Decimal | null;
  /** AAAA-MM-DD */
  readonly fechaCorte: string;
}

export type GrupoEvento = "abiertos" | "vencidos";

export interface EventoPlataforma {
  readonly grupo: GrupoEvento;
  readonly tipoEvento: string | null;
  /** AAAA-MM-DD */
  readonly fechaEvento: string;
  readonly clave: string;
  readonly universo: string | null;
  readonly gerenteInversion: string | null;
  readonly gerenteEjecutivo: string | null;
  readonly ejecutivo: string | null;
  readonly inversionista: string | null;
  readonly montoEvento: Decimal;
  readonly montoApertura: Decimal | null;
  readonly apertura: string | null;
  readonly fechaFin: string | null;
  readonly saldoAntesEvento: Decimal | null;
  readonly saldoDespuesEvento: Decimal;
  readonly plazo: number | null;
  readonly tipoPago: string | null;
  readonly tipoRendimiento: string | null;
  readonly sobretasaActual: Decimal | null;
}

const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_DECIMAL = /^-?\d+(\.\d+)?$/;

/** Error de una celda: lleva solo el nombre de la columna. */
class CeldaInvalida extends Error {
  constructor(readonly columna: string) {
    super(columna);
  }
}

function fechaValida(texto: string): boolean {
  const m = RE_FECHA.exec(texto);
  if (m === null) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(a, mes - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d;
}

type Lector = {
  texto(c: string): string | null;
  textoObligatorio(c: string): string;
  fecha(c: string): string | null;
  fechaObligatoria(c: string): string;
  decimal(c: string): Decimal | null;
  decimalObligatorio(c: string): Decimal;
  entero(c: string): number | null;
};

function lector(fila: Readonly<Record<string, unknown>>): Lector {
  const valor = (c: string): unknown => fila[c];
  const l: Lector = {
    texto(c) {
      const v = valor(c);
      if (v === null || v === undefined) return null;
      if (typeof v !== "string") throw new CeldaInvalida(c);
      const t = v.trim();
      return t === "" ? null : t;
    },
    textoObligatorio(c) {
      const t = l.texto(c);
      if (t === null) throw new CeldaInvalida(c);
      return t;
    },
    fecha(c) {
      const v = valor(c);
      if (v === null || v === undefined) return null;
      // Un Date (o cualquier otra cosa que no sea texto) se rechaza: no se convierte.
      if (typeof v !== "string" || !fechaValida(v)) throw new CeldaInvalida(c);
      return v;
    },
    fechaObligatoria(c) {
      const f = l.fecha(c);
      if (f === null) throw new CeldaInvalida(c);
      return f;
    },
    decimal(c) {
      const v = valor(c);
      if (v === null || v === undefined) return null;
      // Un number se rechaza: el monto ya perdió precisión al llegar así.
      if (typeof v !== "string" || !RE_DECIMAL.test(v.trim())) throw new CeldaInvalida(c);
      return new Decimal(v.trim());
    },
    decimalObligatorio(c) {
      const d = l.decimal(c);
      if (d === null) throw new CeldaInvalida(c);
      return d;
    },
    entero(c) {
      const v = valor(c);
      if (v === null || v === undefined) return null;
      if (typeof v !== "number" || !Number.isInteger(v)) throw new CeldaInvalida(c);
      return v;
    },
  };
  return l;
}

/** Columna sobrante (fuera de la lista) o null. */
function columnaSobrante(fila: Readonly<Record<string, unknown>>, permitidas: readonly string[]): string | null {
  return Object.keys(fila).find((k) => !permitidas.includes(k)) ?? null;
}

function claveLegible(fila: Readonly<Record<string, unknown>>): string {
  const c = fila.clave;
  return typeof c === "string" && c.trim() !== "" ? c.trim() : "sin clave";
}

function motivo(indice: number, fila: Readonly<Record<string, unknown>>, detalle: string): string {
  return `Fila ${indice + 1} (clave ${claveLegible(fila)}): ${detalle}. Se omitió.`;
}

function convertir<T>(
  filas: readonly Readonly<Record<string, unknown>>[],
  permitidas: readonly string[],
  uno: (l: Lector, fila: Readonly<Record<string, unknown>>) => T,
): { readonly convertidas: T[]; readonly descartadas: string[] } {
  const convertidas: T[] = [];
  const descartadas: string[] = [];
  filas.forEach((fila, i) => {
    const sobrante = columnaSobrante(fila, permitidas);
    if (sobrante !== null) {
      descartadas.push(motivo(i, fila, "trae una columna que la app no lee"));
      return;
    }
    try {
      convertidas.push(uno(lector(fila), fila));
    } catch (e) {
      if (!(e instanceof CeldaInvalida)) throw e;
      const tipo = TIPO_COLUMNA[e.columna as ColumnaVigente | ColumnaEvento];
      descartadas.push(motivo(i, fila, `la columna ${e.columna} falta o no es ${descripcionTipo(tipo)}`));
    }
  });
  return { convertidas, descartadas };
}

function descripcionTipo(tipo: string | undefined): string {
  switch (tipo) {
    case "fecha":
      return "una fecha AAAA-MM-DD";
    case "decimal":
      return "un número decimal en texto";
    case "entero":
      return "un número entero";
    default:
      return "un texto válido";
  }
}

export function convertirVigentes(filas: readonly Readonly<Record<string, unknown>>[]): {
  readonly inversiones: InversionVigente[];
  readonly descartadas: string[];
} {
  const r = convertir<InversionVigente>(filas, COLUMNAS_VIGENTES, (l) => ({
    clave: l.textoObligatorio("clave"),
    universo: l.texto("universo"),
    gerenteInversion: l.texto("gerente_inversion"),
    gerenteEjecutivo: l.texto("gerente_ejecutivo"),
    ejecutivo: l.texto("ejecutivo"),
    inversionista: l.texto("inversionista"),
    apertura: l.fecha("apertura"),
    fechaFin: l.fechaObligatoria("fecha_fin"),
    plazo: l.entero("plazo"),
    montoApertura: l.decimalObligatorio("monto_original"),
    saldoAlCorte: l.decimalObligatorio("saldo_vigente_corte"),
    tipoPago: l.texto("tipo_pago"),
    tipoRendimiento: l.texto("tipo_rendimiento"),
    sobretasaActual: l.decimal("sobretasa_actual"),
    fechaCorte: l.fechaObligatoria("fecha_corte"),
  }));
  return { inversiones: r.convertidas, descartadas: r.descartadas };
}

export function convertirEventos(filas: readonly Readonly<Record<string, unknown>>[]): {
  readonly eventos: EventoPlataforma[];
  readonly descartadas: string[];
} {
  const r = convertir<EventoPlataforma>(filas, COLUMNAS_EVENTOS, (l) => {
    const grupo = l.textoObligatorio("grupo");
    if (grupo !== "abiertos" && grupo !== "vencidos") throw new CeldaInvalida("grupo");
    return {
      grupo,
      tipoEvento: l.texto("tipo_evento"),
      fechaEvento: l.fechaObligatoria("fecha_evento"),
      clave: l.textoObligatorio("clave"),
      universo: l.texto("universo"),
      gerenteInversion: l.texto("gerente_inversion"),
      gerenteEjecutivo: l.texto("gerente_ejecutivo"),
      ejecutivo: l.texto("ejecutivo"),
      inversionista: l.texto("inversionista"),
      montoEvento: l.decimalObligatorio("monto_evento"),
      montoApertura: l.decimal("monto_original"),
      apertura: l.fecha("apertura"),
      fechaFin: l.fecha("fecha_fin"),
      saldoAntesEvento: l.decimal("saldo_antes_evento"),
      saldoDespuesEvento: l.decimalObligatorio("saldo_despues_evento"),
      plazo: l.entero("plazo"),
      tipoPago: l.texto("tipo_pago"),
      tipoRendimiento: l.texto("tipo_rendimiento"),
      sobretasaActual: l.decimal("sobretasa_actual"),
    };
  });
  return { eventos: r.convertidas, descartadas: r.descartadas };
}

/** Hoy en la Ciudad de México, AAAA-MM-DD. */
export function hoyEnMexico(instante: Date): string {
  return fechaIsoEnMexico(instante);
}

/** Días para vencer = fecha_fin − hoy (negativo si ya venció). Única fuente de los días (D4). */
export function diasParaVencer(fechaFin: string, hoy: string): number {
  return diasEntre(hoy, fechaFin);
}
