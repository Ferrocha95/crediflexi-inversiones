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
} as const;
