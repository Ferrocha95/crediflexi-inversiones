import { MENSAJES_FOLIO } from "./textos";

/**
 * Folio de la cartera propia (decisión h, P-1 y P-1b, 21/12/2026). Puras.
 *
 * En la base el folio es el número como texto ("17") y no se reescribe. El
 * prefijo CAR- solo se muestra en pantalla, con ceros a la izquierda hasta 6
 * dígitos; con más dígitos se muestran todos, nunca se recorta (recortar daría
 * folios repetidos en pantalla). leerFolio hace lo inverso, para el tramo 8.
 */

export type ResultadoFolio = { readonly ok: true; readonly valor: string } | { readonly ok: false; readonly mensaje: string };

const PREFIJO = "CAR-";
const DIGITOS_EN_PANTALLA = 6;
const RE_NUMERO = /^[0-9]+$/;
const RE_EN_PANTALLA = new RegExp(`^${PREFIJO}([0-9]{${DIGITOS_EN_PANTALLA},})$`);

/** "17" -> "CAR-000017"; "1234567" -> "CAR-1234567". */
export function formatoFolio(folio: string): ResultadoFolio {
  if (!RE_NUMERO.test(folio)) return { ok: false, mensaje: MENSAJES_FOLIO.formato };
  return { ok: true, valor: `${PREFIJO}${folio.padStart(DIGITOS_EN_PANTALLA, "0")}` };
}

/** "CAR-000017" -> "17": el número como lo guarda la base. */
export function leerFolio(texto: string): ResultadoFolio {
  const m = RE_EN_PANTALLA.exec(texto);
  if (m === null) return { ok: false, mensaje: MENSAJES_FOLIO.lectura };
  return { ok: true, valor: m[1].replace(/^0+(?=[0-9])/, "") };
}
