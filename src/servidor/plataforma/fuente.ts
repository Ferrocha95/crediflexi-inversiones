import "server-only";
import {
  convertirEventos,
  convertirVigentes,
  diasParaVencer,
  hoyEnMexico,
  type EventoPlataforma,
  type InversionVigente,
} from "../../aplicacion/plataforma/filas";
import { fuentePlataforma, type FuentePlataforma } from "./config";
import { leerEventosReales, leerVigentesReales, type LecturaReal } from "./consultas";
import { TEXTOS } from "./mensajes";
import { lecturaSintetica } from "./sintetica";

/**
 * Lo que leen las pantallas de la plataforma (plan v4, commit 5). Elige la
 * fuente con fuentePlataforma() en cada llamada:
 *
 * - «sintetica»: filas inventadas de sintetica.ts; «hoy» = hoyEnMexico(new Date()).
 * - «real» (solo producción): consultas.ts; «hoy» = el que devuelve la base en la
 *   misma transacción que el corte (regla acordada el 10/12/2026).
 * - «desactivada»: no lee nada (pruebas del navegador).
 * - «error»: el mensaje de configuración, sin conectarse.
 *
 * Las dos fuentes pasan por la misma ruta: filas.ts convierte (Decimal, fechas
 * como texto) y los días para vencer se calculan aquí con fecha_fin − hoy.
 */

/** Una inversión vigente con sus días para vencer (fecha_fin − hoy; negativo si ya venció). */
export interface InversionConDias extends InversionVigente {
  readonly diasParaVencer: number;
}

export type LecturaPlataforma<T> =
  | {
      readonly ok: true;
      readonly origen: "sintetica" | "real";
      /** Aviso para la pantalla (p. ej. una URL real ignorada fuera de producción), o null. */
      readonly aviso: string | null;
      /** AAAA-MM-DD, o null si la plataforma no tiene corte. */
      readonly corte: string | null;
      readonly cortesDistintos: number;
      /** AAAA-MM-DD en la Ciudad de México. */
      readonly hoy: string;
      readonly filas: T[];
      /** Motivos de las filas que no se pudieron leer (sin datos personales). */
      readonly descartadas: string[];
    }
  | { readonly ok: false; readonly tipo: "desactivada" | "error"; readonly mensaje: string };

type Fallo = Extract<LecturaPlataforma<never>, { ok: false }>;

/** La fuente, o el fallo que la pantalla debe mostrar. Un ENTORNO mal escrito es un error, no una excepción. */
function elegirFuente(): FuentePlataforma | Fallo {
  let fuente: FuentePlataforma;
  try {
    fuente = fuentePlataforma();
  } catch (err) {
    // entornoActual() lanza con un mensaje propio que no repite valores.
    return { ok: false, tipo: "error", mensaje: err instanceof Error ? err.message : "La configuración del entorno no es válida." };
  }
  if (fuente.tipo === "desactivada") return { ok: false, tipo: "desactivada", mensaje: TEXTOS.desactivada };
  if (fuente.tipo === "error") return { ok: false, tipo: "error", mensaje: fuente.mensaje };
  return fuente;
}

const esFallo = (f: FuentePlataforma | Fallo): f is Fallo => "ok" in f;

interface Cruda {
  readonly origen: "sintetica" | "real";
  readonly aviso: string | null;
  readonly corte: string | null;
  readonly cortesDistintos: number;
  readonly hoy: string;
  readonly filas: readonly Readonly<Record<string, unknown>>[];
}

async function leerCrudo(
  sintetica: (hoy: string) => { corte: string; cortesDistintos: number; filas: readonly Readonly<Record<string, unknown>>[] },
  real: () => Promise<LecturaReal>,
): Promise<Cruda | Fallo> {
  const fuente = elegirFuente();
  if (esFallo(fuente)) return fuente;

  if (fuente.tipo === "sintetica") {
    const hoy = hoyEnMexico(new Date());
    const l = sintetica(hoy);
    return { origen: "sintetica", aviso: fuente.aviso, corte: l.corte, cortesDistintos: l.cortesDistintos, hoy, filas: l.filas };
  }

  const r = await real();
  if (!r.ok) return { ok: false, tipo: "error", mensaje: r.mensaje };
  // «hoy» de la base, de la misma transacción que el corte.
  return { origen: "real", aviso: null, corte: r.corte, cortesDistintos: r.cortesDistintos, hoy: r.hoy, filas: r.filas };
}

const esFalloCrudo = (c: Cruda | Fallo): c is Fallo => "ok" in c;

/** Inversiones vigentes del corte más reciente, con sus días para vencer. */
export async function leerVigentesPlataforma(): Promise<LecturaPlataforma<InversionConDias>> {
  const c = await leerCrudo((hoy) => {
    const l = lecturaSintetica(hoy);
    return { corte: l.corte, cortesDistintos: l.cortesDistintos, filas: l.vigentes };
  }, leerVigentesReales);
  if (esFalloCrudo(c)) return c;

  const { inversiones, descartadas } = convertirVigentes(c.filas);
  const filas = inversiones.map((inv) => ({ ...inv, diasParaVencer: diasParaVencer(inv.fechaFin, c.hoy) }));
  return { ok: true, origen: c.origen, aviso: c.aviso, corte: c.corte, cortesDistintos: c.cortesDistintos, hoy: c.hoy, filas, descartadas };
}

/** Aperturas y vencimientos del periodo del último corte; el corte sale de inversiones_vigentes. */
export async function leerEventosPlataforma(): Promise<LecturaPlataforma<EventoPlataforma>> {
  const c = await leerCrudo((hoy) => {
    const l = lecturaSintetica(hoy);
    return { corte: l.corte, cortesDistintos: l.cortesDistintos, filas: l.eventos };
  }, leerEventosReales);
  if (esFalloCrudo(c)) return c;

  const { eventos, descartadas } = convertirEventos(c.filas);
  return { ok: true, origen: c.origen, aviso: c.aviso, corte: c.corte, cortesDistintos: c.cortesDistintos, hoy: c.hoy, filas: eventos, descartadas };
}
