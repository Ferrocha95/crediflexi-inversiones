import type { DatoSensible } from "../pipeline/datosSensibles";

/**
 * Textos de pantalla de la cartera propia (Clientes). Viven aquí y no en
 * seed/ (decisión de Fernando del 16/12/2026). Cada mensaje dice qué falló y
 * qué hacer (regla 9 de CLAUDE.md).
 */

export const MAX_NOMBRE = 150;
export const MAX_NOTAS = 1000;

export const MENSAJES_CLIENTE = {
  nombreVacio: "Escribe el nombre del cliente.",
  nombreLargo: `El nombre del cliente puede tener hasta ${MAX_NOMBRE} caracteres. Acórtalo y guarda de nuevo.`,
  telefono: "El teléfono debe tener 10 dígitos, sin espacios, guiones ni letras. Corrígelo y guarda de nuevo.",
  notasLargas: `Las notas pueden tener hasta ${MAX_NOTAS} caracteres. Acórtalas y guarda de nuevo.`,
  datoSensibleJunto:
    "El nombre y las notas, juntos, parecen incluir un dato bancario o de identidad (CLABE, RFC o CURP). Esta app no los guarda: quítalo y guarda de nuevo.",
} as const;

export const MENSAJES_INVERSION = {
  monto: "Escribe el monto en pesos (MXN), mayor que 0, sin comas y con hasta 2 decimales. Por ejemplo: 100000.50.",
  fechaVencimiento: "La fecha de vencimiento no es válida. Escríbela como AAAA-MM-DD y con un día que exista.",
  fechaDeposito: "La fecha del depósito no es válida. Escríbela como AAAA-MM-DD y con un día que exista, o déjala vacía si aún no entra.",
} as const;

/** Folio de la cartera propia (decisión h, P-1): en la base es el número; en pantalla, CAR- y 6 dígitos. */
export const MENSAJES_FOLIO = {
  formato: "El folio no es válido: debe ser solo el número que asignó la base. Recarga la página; si sigue igual, avisa a quien administra el sistema.",
  lectura: "El folio no es válido. Escríbelo como CAR- seguido de al menos 6 dígitos, por ejemplo CAR-000017.",
} as const;

const NOMBRE_DATO: Record<DatoSensible, { readonly articulo: string; readonly pronombre: string }> = {
  CLABE: { articulo: "una CLABE", pronombre: "quítala" },
  CURP: { articulo: "una CURP", pronombre: "quítala" },
  RFC: { articulo: "un RFC", pronombre: "quítalo" },
};

/** Mensaje cuando el nombre o las notas parecen traer un dato sensible. */
export function mensajeDatoSensible(campo: "nombre" | "notas", tipo: DatoSensible): string {
  const { articulo, pronombre } = NOMBRE_DATO[tipo];
  const sujeto = campo === "nombre" ? "El nombre parece" : "Las notas parecen";
  return `${sujeto} incluir ${articulo}. Esta app no guarda datos bancarios ni de identidad: ${pronombre} y guarda de nuevo.`;
}

/** Mensajes de las acciones y lecturas del servidor (tramo 3). */
export const MENSAJES_ACCIONES = {
  sinCartera: "Solo los ejecutivos y los externos tienen clientes propios: no tienes permiso para crear ni cambiar clientes.",
  revisaCampos: "Revisa los campos marcados.",
  clienteNoEncontrado: "No se encontró el cliente. Puede que ya no exista o que no tengas acceso; recarga la página.",
  inversionNoEncontrada: "No se encontró la inversión. Puede que ya esté archivada o que no tengas acceso; recarga la página.",
  soloDuenoEditar: "Solo el dueño puede editar este cliente.",
  soloDuenoArchivar: "Solo el dueño puede archivar este cliente.",
  clienteArchivado: "Este cliente está archivado: ya no se puede editar.",
  sinPermiso: "No tienes permiso para hacer esto.",
  sinPermisoInversion: "No tienes permiso para agregar inversiones a este cliente, o el cliente está archivado.",
  errorDesconocido: "No se pudo guardar el cambio. Vuelve a intentar en unos minutos; si sigue igual, avisa a quien administra el sistema.",
} as const;

export const MENSAJE_ERROR_LECTURA_CARTERA =
  "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";

/** Restricción de la base -> mensaje para la persona. Los nombres son los de la migración 20261216120000_cartera_propia.sql. */
const POR_RESTRICCION: Record<string, string> = {
  cartera_clientes_nombre_no_vacio: MENSAJES_CLIENTE.nombreVacio,
  cartera_clientes_nombre_largo: MENSAJES_CLIENTE.nombreLargo,
  cartera_clientes_telefono: MENSAJES_CLIENTE.telefono,
  cartera_clientes_notas_largo: MENSAJES_CLIENTE.notasLargas,
  cartera_clientes_sin_dato_sensible: MENSAJES_CLIENTE.datoSensibleJunto,
  cartera_inversiones_monto_positivo: MENSAJES_INVERSION.monto,
};

/**
 * Error de Postgres o PostgREST -> mensaje en español. Nunca reenvía el texto
 * técnico. `sinPermiso` es el mensaje para un 42501 en esa acción.
 */
export function mensajeDeErrorCartera(
  error: { readonly code?: string; readonly message?: string },
  sinPermiso: string = MENSAJES_ACCIONES.sinPermiso,
): string {
  if (error.code === "42501") return sinPermiso;
  const restriccion = Object.keys(POR_RESTRICCION).find((r) => error.message?.includes(`"${r}"`));
  return restriccion !== undefined ? POR_RESTRICCION[restriccion] : MENSAJES_ACCIONES.errorDesconocido;
}

/**
 * Textos de las pantallas de /clientes (tramo 4). Sin comillas rectas ni
 * apóstrofos: así salen iguales en el HTML.
 */
export const TEXTOS_CLIENTES = {
  titulo: "Clientes",
  /** Solo el encabezado de la lista de /clientes (decisión del tramo 5). */
  tituloLista: "Cartera propia",
  nuevoCliente: "Nuevo cliente",
  activos: "Activos",
  archivados: "Archivados",
  sinClientes: "No hay clientes en esta lista.",
  sinPermisoEjecutivo: "No puedes ver la cartera de esa persona. Elige a alguien de tu equipo o regresa a tu lista.",
  eligeEjecutivo: "Elige a alguien de tu equipo para ver su cartera.",
  ejecutivo: "Ejecutivo",
  verCartera: "Ver cartera",
  sinEquipo: "No hay nadie con cartera en tu equipo.",
  soloLectura: "Solo lectura: puedes ver esta cartera, pero solo su dueño la cambia.",
  avisoDatosSensibles:
    "Esta app no guarda datos bancarios ni de identidad. Escribe solo el nombre, el teléfono y notas generales.",
  folio: "Folio",
  nombre: "Nombre",
  telefono: "Teléfono",
  notas: "Notas",
  inversiones: "Inversiones",
  sinInversiones: "Este cliente no tiene inversiones vigentes.",
  monto: "Monto (MXN)",
  fechaVencimiento: "Fecha de vencimiento",
  fechaDeposito: "Fecha del depósito",
  ayudaFechaDeposito: "Déjala vacía si el depósito aún no entra.",
  diasParaVencer: "Días para vencer",
  grupo: "Grupo",
  estado: "Estado",
  captada: "Captada",
  sinDeposito: "Sin depósito",
  porRenovar: "Por renovar",
  vencimientos: "Vencimientos",
  explicacionVencimientos: "Total de cada grupo = suma de los montos de sus inversiones vigentes (MXN).",
  sinVencimientos: "No hay inversiones vigentes.",
  total: "Total",
  editar: "Editar",
  agregarInversion: "Agregar inversión",
  archivar: "Archivar cliente",
  confirmarArchivar: "El cliente sale de tu lista de activos y ya no se puede editar. Sus datos se conservan. ¿Seguir?",
  archivarInversion: "Archivar inversión",
  archivado: "Cliente archivado",
  historial: "Historial de ejecutivo",
  historialAlta: "Alta del cliente",
  historialImportacion: "Importación",
  /** Prospecto de origen en la ficha (decisión h, UC-8; textos aprobados el 22/12/2026). */
  origenTitulo: "Viene del prospecto",
  origenNoVisible: "Origen no visible",
  origenNoVisibleExplicacion: "Este cliente viene de un prospecto que no puedes ver.",
  origenFechaAlta: "Fecha de alta del prospecto",
  origenComentarios: "Comentarios del prospecto",
  origenSinComentarios: "Sin comentarios.",
  guardar: "Guardar",
  cancelar: "Cancelar",
  tituloNuevo: "Nuevo cliente con su primera inversión",
  tituloEditar: "Editar cliente",
  tituloNuevaInversion: "Nueva inversión",
  volver: "Volver a la ficha",
  volverLista: "Volver a la lista",
  clienteNoEncontrado: MENSAJES_ACCIONES.clienteNoEncontrado,
} as const;
