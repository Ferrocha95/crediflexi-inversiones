import { formatearPesos } from "../../domain/comun/formato";
import { ROLES_CON_CARTERA, ROLES_LECTURA_CADENA } from "../carteraPropia/acceso";
import { vencimientosParaInicio, type InversionPropia } from "../carteraPropia/alertas";
import { fechaDeTextoIso } from "../fecha";

/*
 * Tarjeta de vencimientos de Inicio (cartera propia, tramo 5b; plan
 * C:\dev\informes\cartera_propia_tramo5b_plan.md §1 y §2). Puras: reciben hoy
 * (AAAA-MM-DD) y los cortes del parámetro cartera.cortes_vencimiento_dias;
 * ningún 30, 60 ni 90 vive aquí. Regla por rol (Fernando, 21/12/2026):
 * - EJECUTIVO y EXTERNO: solo los vencimientos de sus clientes;
 * - GERENTE y DIRECTOR_REGIONAL: los de su cadena de mando, con el nombre del
 *   ejecutivo dueño.
 * Fuera: las vencidas (siguen en /clientes), la cartera total y los avisos.
 */

/** Una inversión vigente o no, con el dueño de su cliente. */
export interface InversionInicio extends InversionPropia {
  readonly ejecutivoId: string;
}

/** Alguien del equipo visible: lo mínimo para elegir ids y poner nombre. */
export interface PersonaVencimientos {
  readonly id: string;
  readonly nombre: string;
  readonly rol: string;
}

/** Una fila de la tarjeta, ya formateada. `ejecutivo` solo para el superior. */
export interface FilaVencimientoInicio {
  readonly id: string;
  readonly clienteId: string;
  readonly nombre: string;
  /** "$25,000.00" */
  readonly monto: string;
  /** DD/MM/AAAA */
  readonly fecha: string;
  readonly ejecutivo?: string;
}

export interface VencimientosInicio {
  /** Días de la tarjeta: el primer corte del parámetro. */
  readonly dias: number;
  readonly filas: readonly FilaVencimientoInicio[];
}

const tieneCartera = (rol: string) => ROLES_CON_CARTERA.includes(rol);
const esSuperior = (rol: string) => ROLES_LECTURA_CADENA.includes(rol);

/**
 * De quién se leen los clientes: el propio usuario si tiene cartera; para el
 * superior, las personas de su equipo (ya limitado a su cadena) que tienen
 * cartera. Cualquier otro rol, nadie.
 */
export function idsCarteraInicio(yo: { readonly id: string; readonly rol: string }, equipo: readonly PersonaVencimientos[]): string[] {
  if (tieneCartera(yo.rol)) return [yo.id];
  if (esSuperior(yo.rol)) return equipo.filter((p) => p.id !== yo.id && tieneCartera(p.rol)).map((p) => p.id);
  return [];
}

/**
 * Personas de la cadena de mando de `yoId` (bajando por jefeId, sin el propio
 * usuario). La base ya limita lo que se lee (RLS); esto es la segunda barrera.
 */
export function cadenaDe<P extends { readonly id: string; readonly jefeId: string | null }>(yoId: string, personas: readonly P[]): P[] {
  const dentro = new Set([yoId]);
  let crecio = true;
  while (crecio) {
    crecio = false;
    for (const p of personas) {
      if (!dentro.has(p.id) && p.jefeId !== null && dentro.has(p.jefeId)) {
        dentro.add(p.id);
        crecio = true;
      }
    }
  }
  return personas.filter((p) => p.id !== yoId && dentro.has(p.id));
}

/** Filas de la tarjeta para `yo`: las de los ids que le tocan, de hoy al primer corte. */
export function datosVencimientosInicio(entrada: {
  readonly yo: { readonly id: string; readonly rol: string };
  readonly equipo: readonly PersonaVencimientos[];
  readonly inversiones: readonly InversionInicio[];
  readonly hoy: string;
  readonly cortes: readonly number[];
}): VencimientosInicio {
  const { yo, equipo, inversiones, hoy, cortes } = entrada;
  const ids = new Set(idsCarteraInicio(yo, equipo));
  const nombres = new Map(equipo.map((p) => [p.id, p.nombre]));
  const superior = esSuperior(yo.rol);
  const filas = vencimientosParaInicio(
    inversiones.filter((i) => ids.has(i.ejecutivoId)),
    hoy,
    cortes,
  ).map((i): FilaVencimientoInicio => ({
    id: i.id,
    clienteId: i.clienteId,
    nombre: i.cliente,
    monto: formatearPesos(i.monto),
    fecha: fechaDeTextoIso(i.fechaVencimiento),
    ...(superior ? { ejecutivo: nombres.get(i.ejecutivoId) } : {}),
  }));
  return { dias: cortes[0], filas };
}
