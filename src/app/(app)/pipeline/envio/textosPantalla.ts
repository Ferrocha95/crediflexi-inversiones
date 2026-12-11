/** Textos de la pantalla del envío del viernes. */
export const TEXTOS_ENVIO = {
  tituloPagina: "Envío del viernes",
  intro: "Los archivos que se mandan cada viernes. La app no envía correos: descarga cada archivo, revísalo y mándalo tú.",
  volverPipeline: "Volver al pipeline",
  semana: (rango: string) => `Semana del ${rango}`,
  ejecutivo: "Ejecutivo",
  eligeEjecutivo: "Elige un ejecutivo",
  ayudaEjecutivo: "Cada archivo lleva a un solo ejecutivo.",
  tituloArchivos: "Archivos",
  descargar: "Descargar",
  descargaFalla: "No se pudo descargar el Excel",
  tituloRevision: "Revisión antes de enviar",
  revisionListo: (n: number) =>
    n === 0
      ? "No hay prospectos activos."
      : `Sin avisos en ${n === 1 ? "el prospecto activo" : `los ${n} prospectos activos`}.`,
  revisionConAvisos: (n: number, total: number) =>
    `${n === 1 ? "1 prospecto tiene" : `${n} prospectos tienen`} avisos, de ${total} activos. Puedes descargar de todos modos; corrígelos en el pipeline si hace falta.`,
  revisionSinEjecutivo: "Elige un ejecutivo para revisar su pipeline.",
  tituloError: "No se pudo preparar el envío",
  // Plan y proyección (rebanada 3).
  tituloPlan: "Plan y proyección semanal",
  semanaPlan: (rango: string) => `Semana del plan: ${rango}`,
  planSinVersion: "Plan: todavía no hay versión.",
  proyeccionSinVersion: "Proyección: todavía no hay versión.",
  tituloBloqueos: "Antes de enviar",
  irAPlanSemanal: "Ir a Plan semanal",
  enviar: "Enviar plan y proyección",
  descargarPlan: "Descargar plan y proyección",
  descargaCuandoEnviado: "La descarga se activa cuando el plan y la proyección tienen una versión enviada.",
  confirmarEnvio: "¿Enviar ahora? Una versión enviada ya no se puede cambiar; para corregirla habrá que crear una versión nueva.",
  siEnviar: "Sí, enviar",
  cancelar: "Cancelar",
  envioListo: "Listo: se envió. Ya puedes descargar el archivo.",
  proyeccionQuedoEnviada: "La proyección sí quedó enviada.",
  tituloEjemplo: "Datos de ejemplo (sintéticos)",
  metaYCaptado: (meta: string, captado: string) =>
    `Meta mensual: ${meta}. Captado del mes: ${captado}. Salen de un archivo de ejemplo con montos inventados y no van en el Excel.`,
  sinMeta: "El archivo de ejemplo no trae la meta mensual ni lo captado.",
  sinEjecutivoPlan: "Elige un ejecutivo para ver su plan y proyección.",
} as const;
