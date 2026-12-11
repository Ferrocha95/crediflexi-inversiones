import { MENSAJES_EXCEL } from "../excel/archivo";
import type { ClaveArchivoEnvio, EnvioViernes } from "./envio";
import { MENSAJES_ENVIO_PLAN, type EstadoEnvioPlanYProyeccion } from "./planYProyeccion";
import type { RevisionEnvio } from "./revision";

/**
 * Funciones puras de la pantalla del envío del viernes y de su tarjeta en
 * Inicio. Un ejecutivo por archivo (docs/FORMATOS_EXCEL.md): el ejecutivo se
 * revisa a sí mismo y un superior elige a alguien que pueda ver, con las
 * mismas reglas y mensajes que GET /pipeline/excel.
 */

export interface Persona {
  readonly id: string;
  readonly nombre: string;
}

export type Eleccion = { readonly ok: true; readonly ejecutivo: Persona } | { readonly ok: false; readonly mensaje: string };

export function elegirEjecutivo(
  usuario: Persona & { readonly rol: string },
  visibles: readonly Persona[],
  pedido: string | null,
): Eleccion {
  if (usuario.rol === "EJECUTIVO") {
    if (pedido !== null && pedido !== usuario.id) return { ok: false, mensaje: MENSAJES_EXCEL.soloElPropio };
    return { ok: true, ejecutivo: { id: usuario.id, nombre: usuario.nombre } };
  }
  if (pedido === null) return { ok: false, mensaje: MENSAJES_EXCEL.eligeEjecutivo };
  const visible = visibles.find((v) => v.id === pedido);
  if (visible === undefined) return { ok: false, mensaje: MENSAJES_EXCEL.ejecutivoNoVisible };
  return { ok: true, ejecutivo: { id: visible.id, nombre: visible.nombre } };
}

export type EstadoArchivo = "listo" | "con_avisos" | "pendiente";

export interface ArchivoConEstado {
  readonly clave: ClaveArchivoEnvio;
  readonly nombre: string;
  readonly estado: EstadoArchivo;
  readonly texto: string;
}

const prospectos = (n: number) => (n === 1 ? "1 prospecto" : `${n} prospectos`);

const SIN_EJECUTIVO = "Elige un ejecutivo para revisarlo.";

/** Plan y proyección: Listo si las dos últimas versiones están enviadas; si no, pendiente con el primer motivo. */
function estadoPlan(base: { clave: ClaveArchivoEnvio; nombre: string }, plan: EstadoEnvioPlanYProyeccion | null): ArchivoConEstado {
  if (plan === null) return { ...base, estado: "pendiente", texto: SIN_EJECUTIVO };
  if (plan.estado === "listo") return { ...base, estado: "listo", texto: "Listo" };
  return { ...base, estado: "pendiente", texto: plan.bloqueos[0] ?? MENSAJES_ENVIO_PLAN.faltaEnviar };
}

/**
 * Estado de cada archivo. "Listo" = sin avisos en la revisión. Sin revisión, el pipeline queda pendiente.
 * El de plan y proyección sale del estado de sus versiones (null: todavía no se eligió ejecutivo).
 * La pantalla muestra el estado en una insignia y `texto` debajo, como detalle (sin repetir el estado).
 */
export function estadoArchivos(
  envio: EnvioViernes,
  revision: RevisionEnvio | null,
  plan: EstadoEnvioPlanYProyeccion | null = null,
): ArchivoConEstado[] {
  return envio.archivos.map((a): ArchivoConEstado => {
    const base = { clave: a.clave, nombre: a.nombre };
    if (a.clave === "plan_y_proyeccion") return estadoPlan(base, plan);
    if (!a.disponible) return { ...base, estado: "pendiente", texto: a.nota ?? "" };
    if (revision === null) return { ...base, estado: "pendiente", texto: SIN_EJECUTIVO };
    if (revision.listo) return { ...base, estado: "listo", texto: "Listo" };
    return { ...base, estado: "con_avisos", texto: `${prospectos(revision.conAvisos.length)} por revisar` };
  });
}
