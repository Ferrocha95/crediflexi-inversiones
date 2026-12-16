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
