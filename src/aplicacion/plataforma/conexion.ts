/**
 * Conexión a la plataforma, en un archivo PURO (sin server-only) que comparten
 * la app (src/servidor/plataforma/config.ts y db.ts) y el script de verificación
 * (scripts/verificar-plataforma.ts). Movido sin cambios desde config.ts (commit 7b).
 */

/** Límite de espera de la plataforma: el usuario de lectura corta las consultas a 15 s (manual §3). Única definición (D2). */
export const LIMITE_PLATAFORMA_MS = 15_000;

export const MENSAJE_URL_INVALIDA =
  "PLATAFORMA_DB_URL no es una dirección de PostgreSQL válida (debe empezar con postgresql://). " +
  "Sistemas debe copiarla completa con el formato del manual de Data Science y volver a desplegar.";

export const MENSAJE_SSL_INSEGURO =
  "PLATAFORMA_DB_URL debe usar conexión cifrada con verificación del certificado (sslmode=require, como indica el manual). " +
  "No se desactiva la verificación: si la plataforma rechaza el certificado, pide a Sistemas el certificado del proyecto.";

const ESQUEMAS = new Set(["postgres:", "postgresql:"]);
/** sslmode que sí cifran y verifican el certificado con pg (ver plan §2.5). */
const SSLMODE_SEGUROS = new Set(["require", "verify-ca", "verify-full"]);

/**
 * Revisa una URL de la plataforma: esquema postgres(ql), host y sslmode que cifra y
 * verifica el certificado. Devuelve el mensaje de error o null. Nunca repite el valor.
 */
export function revisarUrlPlataforma(valor: string): string | null {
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
