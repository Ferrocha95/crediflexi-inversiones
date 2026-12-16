import type { Decimal } from "../../domain/comun/decimal";
import { agruparPorVencimiento, diasEntre, type GrupoVencimiento } from "../cartera/vencimientos";

/**
 * Alertas de vencimiento de la cartera propia (plan §1 y §8, decisiones b y c).
 * Puras: reciben hoy (AAAA-MM-DD) y los cortes del parámetro versionado
 * cartera.cortes_vencimiento_dias; no deciden ningún 30, 60 ni 90. Los grupos
 * son los de agruparPorVencimiento (Vencidas, uno por corte y «Más de N días»).
 */

/** Una inversión de la cartera propia, con su cliente. Sin datos bancarios. */
export interface InversionPropia {
  readonly id: string;
  readonly clienteId: string;
  /** Nombre del cliente. */
  readonly cliente: string;
  /** MXN. */
  readonly monto: Decimal;
  /** AAAA-MM-DD */
  readonly fechaVencimiento: string;
  readonly archivada: boolean;
  readonly clienteArchivado: boolean;
}

export type InversionConDias<T extends InversionPropia = InversionPropia> = T & { readonly dias: number };

export interface GrupoAlerta<T extends InversionPropia = InversionPropia> {
  readonly clave: string;
  readonly titulo: string;
  readonly inversiones: readonly InversionConDias<T>[];
  readonly total: Decimal;
}

/** Origen que se pasa a agruparPorVencimiento (su campo «hoja»). */
const ORIGEN = "Cartera propia";

const vigente = (i: InversionPropia) => !i.archivada && !i.clienteArchivado;

function agrupar<T extends InversionPropia>(inversiones: readonly T[], hoy: string, cortes: readonly number[]): GrupoAlerta<T>[] {
  const porId = new Map(inversiones.map((i) => [i.id, i]));
  const grupos: GrupoVencimiento[] = agruparPorVencimiento(
    inversiones.map((i) => ({ inversion: i.id, cliente: i.cliente, monto: i.monto, vencimiento: i.fechaVencimiento, hoja: ORIGEN })),
    hoy,
    cortes,
  );
  return grupos.map((g) => ({
    clave: g.clave,
    titulo: g.titulo,
    total: g.total,
    inversiones: g.inversiones.map((x) => ({ ...(porId.get(x.inversion) as T), dias: x.dias })),
  }));
}

/**
 * Grupos de vencimiento con total y desglose (regla 7). Sin las inversiones
 * archivadas ni las de clientes archivados. Las vencidas siguen en la lista,
 * en «Vencidas»: no desaparecen (decisión b).
 */
export function alertasDeVencimiento<T extends InversionPropia>(inversiones: readonly T[], hoy: string, cortes: readonly number[]): GrupoAlerta<T>[] {
  return agrupar(inversiones.filter(vigente), hoy, cortes);
}

/** Decisión b: al vencer (fecha de vencimiento ya pasada), el cliente queda «por renovar». */
export function estaPorRenovar(fechaVencimiento: string, hoy: string): boolean {
  return diasEntre(hoy, fechaVencimiento) < 0;
}

/**
 * Inicio (decisión c): las vigentes que vencen entre hoy y el primer corte del
 * parámetro, de la más próxima a la más lejana. Sin las ya vencidas.
 */
export function vencimientosParaInicio<T extends InversionPropia>(
  inversiones: readonly T[],
  hoy: string,
  cortes: readonly number[],
): InversionConDias<T>[] {
  const primero = alertasDeVencimiento(inversiones, hoy, cortes).find((g) => g.clave === `hasta-${cortes[0]}`);
  return primero === undefined ? [] : [...primero.inversiones];
}

/** Fila de la ficha del cliente: la inversión con sus días, su grupo y si está por renovar. */
export type VencimientoDeFicha<T extends InversionPropia = InversionPropia> = InversionConDias<T> & {
  readonly grupo: string;
  readonly porRenovar: boolean;
};

/**
 * Ficha del cliente (decisión c): cada inversión que se le pasa, de la que vence
 * antes a la que vence después, con días para vencer, grupo y «por renovar».
 */
export function vencimientosDeFicha<T extends InversionPropia>(
  inversiones: readonly T[],
  hoy: string,
  cortes: readonly number[],
): VencimientoDeFicha<T>[] {
  return agrupar(inversiones, hoy, cortes)
    .flatMap((g) => g.inversiones.map((i) => ({ ...i, grupo: g.titulo, porRenovar: estaPorRenovar(i.fechaVencimiento, hoy) })))
    .sort((a, b) => a.dias - b.dias || a.id.localeCompare(b.id));
}
