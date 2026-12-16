import { Decimal } from "../../domain/comun/decimal";
import { formatearPesos } from "../../domain/comun/formato";
import { fechaDeTextoIso, fechaIsoEnMexico } from "../fecha";
import { semanaActual, type Semana } from "../pipeline/semana";
import type { BloqueGuardado } from "../planSemanal/plan";
import type { FilaGuardada } from "../planSemanal/proyeccion";
import { planDeHoy, proyeccionDeLaSemana, ultimaEnviada } from "./planYProyeccion";

/**
 * Quién ve las tarjetas «Plan de hoy» y «Proyección de la semana» de Inicio y
 * qué estado muestra cada una (rebanada 5, tramo 2a; §11 de
 * C:\dev\informes\rebanada5_plan.md). Pura: recibe el resultado de
 * Promise.allSettled de las lecturas que hace page.tsx con la sesión, y el
 * instante actual. Decisiones de Fernando (14/12/2026):
 * - P7/Q1: el Externo no ve las tarjetas (lista permitida);
 * - P1: última versión enviada; P2/Q5: semana actual en la Ciudad de México
 *   (en sábado y domingo, la que acaba de terminar);
 * - Q2: desglose por inversionista (por prospecto) dentro de la tarjeta,
 *   ordenado por nombre y, si dos se llaman igual, por prospecto;
 * - Q4: «sin plan enviado» y «sin bloques hoy» son estados distintos;
 * - P9: si la lectura falla, el mensaje fijo de la app, nunca el de la base.
 */

/**
 * Copias de MENSAJE_ERROR_LECTURA_PLAN y MENSAJE_ERROR_LECTURA_PROYECCION de
 * src/servidor/planSemanal (que importan server-only). La prueba
 * tests/unit/inicio/tarjetasPlanMensajes.test.ts exige que sean iguales.
 */
export const MENSAJE_ERROR_LECTURA_PLAN =
  "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
export const MENSAJE_ERROR_LECTURA_PROYECCION =
  "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";

/**
 * Roles que ven las tarjetas de plan y proyección. Cualquier otro valor (EXTERNO incluido) se niega.
 * Decisión 2 (15/12/2026): Gerente y Director Regional no tienen plan propio; ven la sección de su equipo.
 */
const ROLES_PLAN_INICIO: readonly string[] = ["EJECUTIVO"];

/** Solo el rol decide; la bandera Sistemas no concede nada aquí. */
export function puedeVerPlanEnInicio(usuario: { readonly rol: string; readonly sistemas?: boolean }): boolean {
  return ROLES_PLAN_INICIO.includes(usuario.rol);
}

/** La semana de las tarjetas: la actual en la Ciudad de México. */
export function semanaDeInicio(ahora: Date): Semana {
  return semanaActual(ahora);
}

interface VersionConEstado {
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
}

export type EstadoTarjetaPlan =
  | { readonly estado: "datos"; readonly bloques: readonly { readonly hora: string; readonly donde: string; readonly que: string }[] }
  | { readonly estado: "sin_plan_enviado" }
  | { readonly estado: "sin_bloques_hoy" }
  | { readonly estado: "error"; readonly mensaje: string };

export function estadoTarjetaPlan(
  resultado: PromiseSettledResult<readonly (VersionConEstado & { readonly bloques: readonly BloqueGuardado[] })[]>,
  ahora: Date,
): EstadoTarjetaPlan {
  if (resultado.status === "rejected") return { estado: "error", mensaje: MENSAJE_ERROR_LECTURA_PLAN };
  if (ultimaEnviada(resultado.value) === null) return { estado: "sin_plan_enviado" };
  const { bloques } = planDeHoy(resultado.value, fechaIsoEnMexico(ahora));
  return bloques.length === 0 ? { estado: "sin_bloques_hoy" } : { estado: "datos", bloques };
}

export type EstadoTarjetaProyeccion =
  | {
      readonly estado: "datos";
      readonly semana: string;
      readonly total: string;
      readonly detalle: string;
      readonly desglose: readonly { readonly inversionista: string; readonly cantidad: string }[];
    }
  | { readonly estado: "sin_datos"; readonly semana: string }
  | { readonly estado: "error"; readonly mensaje: string };

export function estadoTarjetaProyeccion(
  resultado: PromiseSettledResult<readonly (VersionConEstado & { readonly filas: readonly FilaGuardada[] })[]>,
  ahora: Date,
): EstadoTarjetaProyeccion {
  if (resultado.status === "rejected") return { estado: "error", mensaje: MENSAJE_ERROR_LECTURA_PROYECCION };
  const semana = semanaDeInicio(ahora);
  const resumen = proyeccionDeLaSemana(resultado.value, semana);
  const version = ultimaEnviada(resultado.value);
  if (resumen === null || version === null) {
    return { estado: "sin_datos", semana: `Semana del ${fechaDeTextoIso(semana.lunes)} al ${fechaDeTextoIso(semana.viernes)}` };
  }

  const porProspecto = new Map<string, { inversionista: string; cantidad: Decimal }>();
  for (const f of version.filas) {
    const previo = porProspecto.get(f.prospectoId);
    porProspecto.set(f.prospectoId, { inversionista: f.inversionista, cantidad: (previo?.cantidad ?? new Decimal(0)).plus(f.cantidad) });
  }
  const desglose = [...porProspecto.entries()]
    .sort(([idA, a], [idB, b]) => a.inversionista.localeCompare(b.inversionista, "es-MX") || idA.localeCompare(idB))
    .map(([, l]) => ({ inversionista: l.inversionista, cantidad: formatearPesos(l.cantidad) }));

  return { estado: "datos", semana: resumen.semana, total: resumen.total, detalle: resumen.detalle, desglose };
}
