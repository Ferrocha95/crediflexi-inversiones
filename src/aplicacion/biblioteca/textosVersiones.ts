/**
 * Textos de la pantalla de versiones y vigencias de la Biblioteca
 * (C:\dev\informes\biblioteca_versiones_plan.md). Viven aquí y no en
 * seed/textos_cotizacion.json porque la regla vigente no permite tocar seed/
 * sin aprobación; pueden pasar a la semilla cuando se apruebe.
 */
export const TEXTOS_VERSIONES = {
  nuevaVersion: "Nueva versión",
  versiones: "Versiones",
  tituloNuevaVersion: "Nueva versión",
  introNuevaVersion: "La versión actual pasa al historial y se conserva. La categoría y la carpeta no cambian.",
  leyendaVigencia: "Fecha de vencimiento del documento",
  conservarVigencia: "Conservar la fecha de vencimiento",
  cambiarVigencia: "Cambiar la fecha de vencimiento",
  fechaActual: (fecha: string | null) => (fecha === null ? "Hoy no tiene fecha de vencimiento." : `Hoy vence el ${fecha}.`),
  campoFecha: "Nueva fecha de vencimiento",
  ayudaFecha: "Debe ser posterior a hoy. Déjala vacía para quitar la fecha.",
  subirVersion: "Subir versión",
  subiendoVersion: "Subiendo…",
  notificacionVersion: "Versión subida",
  tituloHistorial: (nombre: string) => `Versiones de ${nombre}`,
  cargandoHistorial: "Cargando versiones…",
  vigente: "Vigente",
  descargarVersion: (n: number) => `Descargar versión ${n}`,
  subidaPor: (quien: string, fecha: string) => `Subida por ${quien} el ${fecha}`,
  cambiarVencimiento: "Cambiar vencimiento",
  tituloVencimiento: "Fecha de vencimiento",
  guardar: "Guardar",
  notificacionVencimiento: "Fecha de vencimiento guardada",
  marcarPublico: "Marcar como público",
  marcarInterno: "Marcar como interno",
  notificacionVisibilidad: "Visibilidad cambiada",
  etiquetaVersion: "Versión",
  etiquetaVencimiento: "Vence",
  avisoVencido: "Este documento ya venció. Sigue visible hasta que el Director o el Gerente lo archiven.",
} as const;
