import "server-only";
import { MENSAJE_SIN_RESPUESTA } from "./config";

/**
 * Textos en español de las pantallas que leen la plataforma (plan v4, §2.4).
 * Ningún texto incluye la URL, el usuario, el host ni el error crudo de pg, y
 * mensajeDeCodigo nunca repite lo que recibe: con un código desconocido da el
 * mensaje genérico.
 */

const SIN_CONEXION =
  "No se pudo conectar con la plataforma. Revisa la conexión a internet del servidor; si sigue igual, avisa a Sistemas.";
const ACCESO_RECHAZADO =
  "La plataforma rechazó el acceso. Avisa a Sistemas: el acceso de lectura pudo haberse retirado o cambiado.";
const CERTIFICADO =
  "No se pudo verificar el certificado de la plataforma. Avisa a Sistemas para obtener el certificado del proyecto; no se desactiva la verificación.";
const CONEXIONES_OCUPADAS = "La plataforma tiene ocupadas sus conexiones. Intenta de nuevo en un minuto.";
const VISTA_CAMBIADA = "La plataforma cambió la forma de sus datos. Avisa a Sistemas o a Data Science para revisar las vistas.";
const SOLO_LECTURA = "La plataforma rechazó la consulta porque el acceso es de solo lectura. Avisa a Sistemas.";
const GENERICO = "No se pudieron leer los datos de la plataforma. Intenta de nuevo en unos minutos; si sigue igual, avisa a Sistemas.";

const POR_CODIGO: Readonly<Record<string, string>> = {
  // Tiempo agotado: del cliente (pg, sin código) o del servidor (cancelación por statement_timeout).
  TIEMPO_AGOTADO: MENSAJE_SIN_RESPUESTA,
  "57014": MENSAJE_SIN_RESPUESTA,
  // Red.
  ECONNREFUSED: SIN_CONEXION,
  ENOTFOUND: SIN_CONEXION,
  ECONNRESET: SIN_CONEXION,
  ETIMEDOUT: SIN_CONEXION,
  EAI_AGAIN: SIN_CONEXION,
  "57P01": SIN_CONEXION,
  "08006": SIN_CONEXION,
  "08001": SIN_CONEXION,
  // Acceso.
  "28P01": ACCESO_RECHAZADO,
  "28000": ACCESO_RECHAZADO,
  "42501": ACCESO_RECHAZADO,
  // Certificado (códigos de Node/OpenSSL).
  SELF_SIGNED_CERT_IN_CHAIN: CERTIFICADO,
  DEPTH_ZERO_SELF_SIGNED_CERT: CERTIFICADO,
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: CERTIFICADO,
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: CERTIFICADO,
  CERT_HAS_EXPIRED: CERTIFICADO,
  ERR_TLS_CERT_ALTNAME_INVALID: CERTIFICADO,
  // Límite de 3 conexiones del usuario de lectura (manual §3).
  "53300": CONEXIONES_OCUPADAS,
  // La vista cambió: tabla o columna inexistente, o filas con otra forma.
  "42P01": VISTA_CAMBIADA,
  "42703": VISTA_CAMBIADA,
  FORMA_INESPERADA: VISTA_CAMBIADA,
  // Intento de escritura en una transacción de solo lectura (no debería ocurrir).
  "25006": SOLO_LECTURA,
  DESCONOCIDO: GENERICO,
};

/** Los códigos que tienen un mensaje propio. */
export const CODIGOS_CONOCIDOS: readonly string[] = Object.keys(POR_CODIGO);

/** Mensaje en español para un código de ErrorPlataforma. Nunca repite el código recibido si no lo conoce. */
export function mensajeDeCodigo(codigo: string): string {
  return Object.hasOwn(POR_CODIGO, codigo) ? POR_CODIGO[codigo] : GENERICO;
}

/** Textos fijos de las pantallas de la plataforma. */
export const TEXTOS = {
  saldoAlCorte: "Saldo al corte",
  montoApertura: "Monto de apertura",
  montoEvento: "Monto del evento",
  sinPermisoTitulo: "Sin permiso",
  sinPermisoDetalle:
    "Esta pantalla muestra datos de la plataforma y solo la ven el Director Regional y los gerentes. Si necesitas verla, habla con tu gerente o con Sistemas.",
  sinCorte: "La plataforma todavía no tiene inversiones cargadas: no hay fecha de corte.",
  desactivada: "La lectura de la plataforma está desactivada en este entorno (pruebas).",
  /** "Datos de la plataforma al …" */
  datosAl: (corteLegible: string): string => `Datos de la plataforma al ${corteLegible}.`,
  /** Aviso cuando el corte es anterior a hoy. */
  noSonDelDia: (corteLegible: string): string =>
    `Estos datos no son del día: el último corte de la plataforma es del ${corteLegible}.`,
  /** Aviso cuando la vista trae más de un corte. */
  variosCortes: (corteLegible: string, cortes: number): string =>
    `La plataforma trae ${cortes} cortes distintos; se muestra solo el más reciente, del ${corteLegible}.`,
  sinteticos: "Datos sintéticos de desarrollo: nombres y montos inventados, no son de la plataforma.",
} as const;

/** Textos de las filas omitidas (reciben conteos, no fechas). */
export const TEXTOS_DESCARTADAS = {
  /** Aviso de filas que no se pudieron leer (va junto al aviso del corte). */
  aviso: (omitidas: number, total: number): string =>
    `Se omitieron ${omitidas} de ${total} filas de la plataforma porque no se pudieron leer. Los totales no las incluyen.`,
  /** Después de los primeros renglones de la lista de filas omitidas. */
  yMas: (restantes: number): string => `… y ${restantes} más.`,
} as const;
