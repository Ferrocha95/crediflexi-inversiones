import "server-only";
import { entornoActual, type Entorno } from "../supabase/config";

/**
 * Configuración de la conexión de solo lectura a la plataforma de Operaciones
 * (manual de Data Science, 3/12/2026; plan_conexion_plataforma.md, versión 4).
 *
 * Aquí se decide DE DÓNDE salen las inversiones, sin conectarse a nada: este
 * módulo no crea el pool (eso es db.ts) y solo lee PLATAFORMA_DB_URL a través de
 * fuentePlataforma().
 *
 * Candado D1 (10/12/2026): fuera de producción la app NUNCA usa la plataforma
 * real. Usa la fuente sintética por omisión y, si PLATAFORMA_DB_URL apunta a una
 * base, la ignora y avisa. Ningún mensaje ni aviso repite el valor de la variable.
 */

/** Límite de espera de la plataforma: el usuario de lectura corta las consultas a 15 s (manual §3). Única definición (D2). */
export const LIMITE_PLATAFORMA_MS = 15_000;

const SEGUNDOS = LIMITE_PLATAFORMA_MS / 1000;

export type FuentePlataforma =
  /** Filas inventadas (src/servidor/plataforma/sintetica.ts). `aviso` si se ignoró una URL. */
  | { readonly tipo: "sintetica"; readonly aviso: string | null }
  /**
   * La plataforma real. Solo en producción. No trae la URL: db.ts la lee de
   * process.env.PLATAFORMA_DB_URL cuando la necesita, así nunca viaja en un
   * resultado que pudiera mostrarse o registrarse.
   */
  | { readonly tipo: "real" }
  /** No se lee nada (pruebas del navegador). Solo fuera de producción. */
  | { readonly tipo: "desactivada" }
  /** Configuración inválida: la pantalla muestra el mensaje y no se conecta. */
  | { readonly tipo: "error"; readonly mensaje: string };

export const AVISO_URL_IGNORADA =
  "PLATAFORMA_DB_URL apunta a una base de datos, pero fuera de producción la app no se conecta a la plataforma: " +
  "se muestran datos sintéticos. Los datos reales solo se ven en producción.";

export const AVISO_VALOR_DESCONOCIDO =
  'PLATAFORMA_DB_URL tiene un valor que la app no reconoce; se muestran datos sintéticos. ' +
  'Fuera de producción usa "sintetica" o "desactivada", o quita la variable.';

export const MENSAJE_SIN_CONFIG =
  "La conexión con la plataforma no está configurada. Sistemas debe agregar PLATAFORMA_DB_URL en las variables de entorno " +
  "de producción (formato del manual de Data Science) y volver a desplegar.";

export const MENSAJE_SINTETICA_EN_PRODUCCION =
  'En producción no se usan datos sintéticos: PLATAFORMA_DB_URL no puede ser "sintetica". ' +
  "Sistemas debe poner la dirección de la plataforma y volver a desplegar.";

export const MENSAJE_DESACTIVADA_EN_PRODUCCION =
  'En producción la plataforma no se puede desactivar: PLATAFORMA_DB_URL no puede ser "desactivada" (eso es solo para pruebas fuera de producción). ' +
  "Sistemas debe poner la dirección de la plataforma y volver a desplegar.";

export const MENSAJE_URL_INVALIDA =
  "PLATAFORMA_DB_URL no es una dirección de PostgreSQL válida (debe empezar con postgresql://). " +
  "Sistemas debe copiarla completa con el formato del manual de Data Science y volver a desplegar.";

export const MENSAJE_SSL_INSEGURO =
  "PLATAFORMA_DB_URL debe usar conexión cifrada con verificación del certificado (sslmode=require, como indica el manual). " +
  "No se desactiva la verificación: si la plataforma rechaza el certificado, pide a Sistemas el certificado del proyecto.";

/** Mensaje para la pantalla cuando la plataforma no responde a tiempo (lo usan las consultas). */
export const MENSAJE_SIN_RESPUESTA =
  `La plataforma no respondió en ${SEGUNDOS} segundos. Intenta de nuevo en unos minutos; si sigue igual, avisa a Sistemas.`;

const ESQUEMAS = new Set(["postgres:", "postgresql:"]);
/** sslmode que sí cifran y verifican el certificado con pg (ver plan §2.5). */
const SSLMODE_SEGUROS = new Set(["require", "verify-ca", "verify-full"]);

const pareceUrlDeBase = (valor: string) => /^postgres(ql)?:\/\//i.test(valor);

/** Revisa una URL real (solo en producción). Devuelve el mensaje de error o null. */
function revisarUrl(valor: string): string | null {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    return MENSAJE_URL_INVALIDA;
  }
  if (!ESQUEMAS.has(url.protocol) || url.hostname === "") return MENSAJE_URL_INVALIDA;

  const sslmode = url.searchParams.get("sslmode")?.toLowerCase();
  const ssl = url.searchParams.get("ssl")?.toLowerCase();
  const libpq = url.searchParams.get("uselibpqcompat")?.toLowerCase();
  if (sslmode === undefined || !SSLMODE_SEGUROS.has(sslmode)) return MENSAJE_SSL_INSEGURO;
  // Con semántica libpq, sslmode=require deja de verificar el certificado.
  if (libpq === "true" || libpq === "1") return MENSAJE_SSL_INSEGURO;
  if (ssl === "0" || ssl === "false") return MENSAJE_SSL_INSEGURO;
  return null;
}

/**
 * Decide la fuente a partir del valor de PLATAFORMA_DB_URL y del entorno. Pura:
 * no lee el entorno ni se conecta. Ningún resultado incluye `valor`.
 */
export function resolverFuente(valor: string | undefined, entorno: Entorno): FuentePlataforma {
  const limpio = (valor ?? "").trim();
  const palabra = limpio.toLowerCase();

  if (entorno !== "produccion") {
    if (palabra === "desactivada") return { tipo: "desactivada" };
    if (palabra === "" || palabra === "sintetica") return { tipo: "sintetica", aviso: null };
    return { tipo: "sintetica", aviso: pareceUrlDeBase(limpio) ? AVISO_URL_IGNORADA : AVISO_VALOR_DESCONOCIDO };
  }

  if (palabra === "") return { tipo: "error", mensaje: MENSAJE_SIN_CONFIG };
  if (palabra === "sintetica") return { tipo: "error", mensaje: MENSAJE_SINTETICA_EN_PRODUCCION };
  if (palabra === "desactivada") return { tipo: "error", mensaje: MENSAJE_DESACTIVADA_EN_PRODUCCION };
  const problema = revisarUrl(limpio);
  if (problema !== null) return { tipo: "error", mensaje: problema };
  return { tipo: "real" };
}

/** La fuente de este proceso, según PLATAFORMA_DB_URL y ENTORNO. Se lee en cada llamada. */
export function fuentePlataforma(): FuentePlataforma {
  return resolverFuente(process.env.PLATAFORMA_DB_URL, entornoActual());
}
