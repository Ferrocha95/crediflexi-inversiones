import { Decimal } from "../../domain/comun/decimal";
import { formatearPesos } from "../../domain/comun/formato";
import { fechaDeTextoIso } from "../fecha";
import type { Semana } from "../pipeline/semana";
import type { BloqueGuardado } from "../planSemanal/plan";
import type { FilaGuardada } from "../planSemanal/proyeccion";

/**
 * Datos de las tarjetas «Plan de hoy» y «Proyección de la semana» de Inicio
 * (rebanada 5, tramo 1; C:\dev\informes\rebanada5_plan.md). Pura: recibe las
 * versiones de la semana actual (P2) que ya leyó el servidor con la sesión.
 * Decisiones de Fernando (14/12/2026):
 * - P1: se usa la última versión ENVIADA, aunque haya un borrador más nuevo;
 * - P3: solo el total SIMPLE (el ponderado vive en /plan-semanal);
 * - P5: «¿Dónde?» y «Qué» tal como los guarda la base, igual que /plan-semanal;
 * - P6: inversionistas DISTINTOS, por prospecto (identificador), no por nombre;
 * - P13: sin proyección enviada, «sin datos» (null), nunca cifras inventadas.
 */

interface VersionConEstado {
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
}

/** La enviada de número mayor, sin importar el orden en que lleguen; null si no hay. */
export function ultimaEnviada<V extends VersionConEstado>(versiones: readonly V[]): V | null {
  let elegida: V | null = null;
  for (const v of versiones) {
    if (v.estado === "enviada" && (elegida === null || v.numero > elegida.numero)) elegida = v;
  }
  return elegida;
}

export interface PlanDeHoy {
  readonly bloques: readonly { readonly hora: string; readonly donde: string; readonly que: string }[];
}

/** Bloques de hoy (AAAA-MM-DD) de la última versión enviada, en orden de hora. */
export function planDeHoy(versiones: readonly (VersionConEstado & { readonly bloques: readonly BloqueGuardado[] })[], hoy: string): PlanDeHoy {
  const version = ultimaEnviada(versiones);
  if (version === null) return { bloques: [] };
  return {
    bloques: version.bloques
      .filter((b) => b.fecha === hoy)
      .sort((a, b) => a.hora.localeCompare(b.hora))
      .map((b) => ({ hora: b.hora, donde: b.donde, que: b.que })),
  };
}

export interface ProyeccionDeLaSemana {
  /** Total simple, ya con formato de pesos. */
  readonly total: string;
  /** «N inversionistas» (distintos). */
  readonly detalle: string;
  /** «Semana del DD/MM/AAAA al DD/MM/AAAA», como el encabezado de /plan-semanal. */
  readonly semana: string;
}

/** Total simple e inversionistas distintos de la última versión enviada; null si no hay enviada. */
export function proyeccionDeLaSemana(
  versiones: readonly (VersionConEstado & { readonly filas: readonly FilaGuardada[] })[],
  semana: Semana,
): ProyeccionDeLaSemana | null {
  const version = ultimaEnviada(versiones);
  if (version === null) return null;
  const total = version.filas.reduce((suma, f) => suma.plus(f.cantidad), new Decimal(0));
  const distintos = new Set(version.filas.map((f) => f.prospectoId)).size;
  return {
    total: formatearPesos(total),
    detalle: `${distintos} ${distintos === 1 ? "inversionista" : "inversionistas"}`,
    semana: `Semana del ${fechaDeTextoIso(semana.lunes)} al ${fechaDeTextoIso(semana.viernes)}`,
  };
}
