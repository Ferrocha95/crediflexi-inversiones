import "server-only";

/**
 * Candado común de los lectores de Excel (Cartera, Plan semanal): la app no guarda
 * ni muestra datos bancarios ni de identidad (CLAUDE.md, alcance vigente). Si un
 * encabezado nombra uno de estos datos, el archivo completo se rechaza. No se
 * relaja en ningún modo.
 */

const RE_PROHIBIDA = /\b(CLABE|CUENTA|TARJETA|RFC|CURP|INE)\b/;

/** Mayúsculas, sin acentos y con un solo espacio. */
export const normalizarEncabezado = (s: string): string =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();

/** El mensaje de rechazo si el encabezado (ya normalizado) es prohibido; si no, null. */
export function rechazoPorColumnaProhibida(hoja: string, encabezado: string): string | null {
  if (!RE_PROHIBIDA.test(encabezado)) return null;
  return `La hoja ${hoja} trae la columna «${encabezado}». La app no guarda ni muestra datos bancarios ni de identidad: quita esa columna del archivo.`;
}
