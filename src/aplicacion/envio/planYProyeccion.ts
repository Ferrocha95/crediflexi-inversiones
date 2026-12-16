import type { Semana } from "../pipeline/semana";

/**
 * Rebanada 3: el archivo «Plan y proyección» del Envío del viernes
 * (docs/FORMATOS_EXCEL.md §2; plan C:\dev\informes\rebanada3_plan_envio.md,
 * recomendaciones 1 a 11 aceptadas por Fernando el 10/12/2026). Funciones
 * PURAS: nombre del archivo, título de la hoja del plan, estado del envío a
 * partir de las versiones guardadas y los mensajes para la persona.
 *
 * - Un solo envío lleva lo que siga en borrador (pregunta 1).
 * - Se descarga cuando el plan y la proyección tienen una versión enviada; el
 *   archivo lleva la última ENVIADA de cada uno (pregunta 2).
 * - El plan necesita al menos un bloque; la proyección puede ir vacía, con
 *   aviso; sin versión no hay envío (pregunta 4).
 */

export const MENSAJES_ENVIO_PLAN = {
  planSinCapturar: "Todavía no hay plan para la semana del plan. Captúralo en Plan semanal y vuelve aquí para enviarlo.",
  proyeccionSinCapturar: "Todavía no hay proyección para la semana del plan. Captúrala en Plan semanal y vuelve aquí para enviarla.",
  planVacio: "El plan no tiene ningún bloque. Llena al menos un bloque en Plan semanal antes de enviarlo.",
  proyeccionVacia: "La proyección va vacía: no tiene filas. Si es correcto, puedes enviarla así.",
  borradorMasNuevo: "Hay un borrador más nuevo sin enviar. El archivo lleva la última versión enviada; envía el borrador para incluirlo.",
  faltaEnviar: "Falta enviar el plan o la proyección de la semana del plan. Envíalos en el Envío del viernes para descargar el archivo.",
  planYaEnviado: "El plan ya se había enviado y no se puede cambiar. Recarga la página para ver su estado.",
  proyeccionYaEnviada: "La proyección ya se había enviado y no se puede cambiar. Recarga la página para ver su estado.",
  planSemanaVencida: "Este plan era para la semana pasada y ya no se puede enviar. Captura el plan de la semana que sigue.",
  proyeccionSemanaVencida: "Esta proyección era para la semana pasada y ya no se puede enviar. Captura la de la semana que sigue.",
  segundoFactor: "Para enviar hace falta entrar con tu segundo factor. Cierra sesión, vuelve a entrar con tu código y envía de nuevo.",
  soloElDueno: "Solo la persona dueña del plan y la proyección puede enviarlos.",
  soloEjecutivo: "Solo un ejecutivo envía su plan y su proyección. Si eres gerente o director, revisa los de tu equipo: cada ejecutivo envía los suyos.",
  sinPlanSemanal: "Tu cuenta no tiene plan semanal ni proyección. Si crees que es un error, avisa a tu gerente.",
  errorBase: "No se pudo enviar. Inténtalo de nuevo en unos minutos; si sigue pasando, avisa a Sistemas.",
  soloElPropio: "Solo puedes descargar tu propio plan y proyección.",
  eligeEjecutivo: "Elige un ejecutivo para descargar su plan y proyección: cada archivo lleva a un solo ejecutivo.",
  ejecutivoNoVisible: "No encontramos a ese ejecutivo en tu equipo. Recarga la página y elige otro.",
  fallaLectura: "No se pudo leer el plan y la proyección. Vuelve a intentar en unos minutos; si sigue igual, avisa a Sistemas.",
} as const;

// Nombres de los meses para el nombre del archivo y el título (calendario, no regla de negocio).
const MESES = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];

function partes(iso: string) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  return { anio, mes: MESES[mes - 1], dia };
}

/** Rango con «DEL … AL … DEL año», nombrando el mes y el año solo cuando hace falta, o siempre el mes si `mesSiempre`. */
function rango(semana: Semana, dia: (n: number) => string, mesSiempre: boolean): string {
  const l = partes(semana.lunes);
  const v = partes(semana.viernes);
  const otroAnio = l.anio !== v.anio;
  const mesLunes = mesSiempre || otroAnio || l.mes !== v.mes ? ` DE ${l.mes}` : "";
  const anioLunes = otroAnio ? ` DEL ${l.anio}` : "";
  return `DEL ${dia(l.dia)}${mesLunes}${anioLunes} AL ${dia(v.dia)} DE ${v.mes} DEL ${v.anio}`;
}

/** «PLAN Y PROYECCION SEMANAL DEL 09 AL 13 DE MARZO DEL 2026.xlsx», como el archivo real (pregunta 5). */
export function nombreArchivoPlanYProyeccion(semana: Semana): string {
  return `PLAN Y PROYECCION SEMANAL ${rango(semana, (n) => String(n).padStart(2, "0"), false)}.xlsx`;
}

/** «PLANEACIÓN SEMANAL DEL 6 DE OCTUBRE AL 10 DE OCTUBRE DEL 2026» (docs/FORMATOS_EXCEL.md §2). */
export function tituloPlaneacion(semana: Semana): string {
  return `PLANEACIÓN SEMANAL ${rango(semana, String, true)}`;
}

// Estado del envío ------------------------------------------------------------

export interface VersionConElementos {
  readonly id: string;
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
}

export interface EntradaEstadoEnvio {
  readonly plan: readonly (VersionConElementos & { readonly bloques: readonly unknown[] })[];
  readonly proyeccion: readonly (VersionConElementos & { readonly filas: readonly unknown[] })[];
}

export interface EstadoEnvioPlanYProyeccion {
  readonly estado: "sin_capturar" | "falta_enviar" | "listo";
  /** Qué impide enviar, en orden: plan y luego proyección. */
  readonly bloqueos: readonly string[];
  readonly avisos: readonly string[];
  readonly puedeEnviar: boolean;
  /** Versiones en borrador que lleva el envío (la última de cada uno, si es borrador). */
  readonly porEnviar: { readonly plan: string | null; readonly proyeccion: string | null };
  readonly puedeDescargar: boolean;
  /** Última versión ENVIADA de cada uno: la que lleva el archivo. */
  readonly exportar: { readonly plan: string | null; readonly proyeccion: string | null };
}

function ultimas<V extends VersionConElementos>(versiones: readonly V[]): { ultima: V | null; enviada: V | null } {
  const orden = [...versiones].sort((a, b) => b.numero - a.numero);
  return { ultima: orden[0] ?? null, enviada: orden.find((v) => v.estado === "enviada") ?? null };
}

export function estadoEnvioPlanYProyeccion(entrada: EntradaEstadoEnvio): EstadoEnvioPlanYProyeccion {
  const plan = ultimas(entrada.plan);
  const proy = ultimas(entrada.proyeccion);

  const bloqueos: string[] = [];
  if (plan.ultima === null) bloqueos.push(MENSAJES_ENVIO_PLAN.planSinCapturar);
  else if (plan.ultima.estado === "borrador" && plan.ultima.bloques.length === 0) bloqueos.push(MENSAJES_ENVIO_PLAN.planVacio);
  if (proy.ultima === null) bloqueos.push(MENSAJES_ENVIO_PLAN.proyeccionSinCapturar);

  const avisos: string[] = [];
  if (proy.ultima?.estado === "borrador" && proy.ultima.filas.length === 0) avisos.push(MENSAJES_ENVIO_PLAN.proyeccionVacia);
  const borradorNuevo = (u: typeof plan | typeof proy) => u.ultima?.estado === "borrador" && u.enviada !== null;
  if (borradorNuevo(plan) || borradorNuevo(proy)) avisos.push(MENSAJES_ENVIO_PLAN.borradorMasNuevo);

  const porEnviar = {
    plan: plan.ultima?.estado === "borrador" ? plan.ultima.id : null,
    proyeccion: proy.ultima?.estado === "borrador" ? proy.ultima.id : null,
  };
  const exportar = { plan: plan.enviada?.id ?? null, proyeccion: proy.enviada?.id ?? null };

  const estado =
    plan.ultima === null || proy.ultima === null
      ? "sin_capturar"
      : plan.ultima.estado === "enviada" && proy.ultima.estado === "enviada"
        ? "listo"
        : "falta_enviar";

  return {
    estado,
    bloqueos,
    avisos,
    puedeEnviar: bloqueos.length === 0 && (porEnviar.plan !== null || porEnviar.proyeccion !== null),
    porEnviar,
    puedeDescargar: exportar.plan !== null && exportar.proyeccion !== null,
    exportar,
  };
}

/**
 * Mensaje para la persona cuando enviar_plan o enviar_proyeccion fallan; nunca
 * el texto de la base. Los prefijos y textos vienen de las migraciones
 * 20261210130000_proyecciones_candados.sql y 20261210140000_plan_semanal.sql.
 */
export function mensajeDeErrorEnvio(cual: "plan" | "proyeccion", error: { readonly code?: string; readonly message?: string }): string {
  const texto = error.message ?? "";
  if (error.code === "23514") {
    if (texto.startsWith(`${cual}_version_enviada`)) return cual === "plan" ? MENSAJES_ENVIO_PLAN.planYaEnviado : MENSAJES_ENVIO_PLAN.proyeccionYaEnviada;
    if (texto.startsWith(`${cual}_semana_fuera_del_plan`)) return cual === "plan" ? MENSAJES_ENVIO_PLAN.planSemanaVencida : MENSAJES_ENVIO_PLAN.proyeccionSemanaVencida;
  }
  if (error.code === "42501") {
    if (/segundo factor/i.test(texto)) return MENSAJES_ENVIO_PLAN.segundoFactor;
    if (/dueño/i.test(texto)) return MENSAJES_ENVIO_PLAN.soloElDueno;
    // Migración 20261215120000_solo_ejecutivos_envian.sql (decisión 3 del 15/12/2026).
    if (/solo un ejecutivo/i.test(texto)) return MENSAJES_ENVIO_PLAN.soloEjecutivo;
  }
  return MENSAJES_ENVIO_PLAN.errorBase;
}
