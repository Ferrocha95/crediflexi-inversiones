import { Decimal } from "../../domain/comun/decimal";

/**
 * Cartera básica (visual, 1/12/2026): agrupa inversiones por días para vencer.
 * Es pura: recibe la fecha de hoy y los cortes (de la semilla), no los decide.
 */

/** Una inversión leída del archivo de cartera. Sin datos bancarios. */
export interface InversionCartera {
  readonly inversion: string;
  readonly cliente: string;
  readonly monto: Decimal;
  /** AAAA-MM-DD */
  readonly vencimiento: string;
  /** Hoja de origen (ej. "Cartera_Vigente"). */
  readonly hoja: string;
}

export interface InversionConDias extends InversionCartera {
  /** Días de hoy al vencimiento; negativo si ya venció. */
  readonly dias: number;
}

export interface GrupoVencimiento {
  readonly clave: string;
  readonly titulo: string;
  readonly inversiones: readonly InversionConDias[];
  readonly total: Decimal;
}

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MS_DIA = 86_400_000;

/** Días naturales entre dos fechas AAAA-MM-DD (b − a). */
export function diasEntre(a: string, b: string): number {
  if (!RE_FECHA.test(a) || !RE_FECHA.test(b)) throw new Error(`Fecha inválida: "${a}" o "${b}" (se espera AAAA-MM-DD).`);
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_DIA);
}

/**
 * Grupos: «Vencidas» (días < 0), luego uno por corte (0 a c1, c1+1 a c2, …) y
 * «Más de cN días». Siempre devuelve todos los grupos, aunque estén vacíos, en ese
 * orden; dentro de cada grupo, de la que vence antes a la que vence después.
 */
export function agruparPorVencimiento(
  inversiones: readonly InversionCartera[],
  hoy: string,
  cortes: readonly number[],
): GrupoVencimiento[] {
  const conDias = inversiones
    .map((i) => ({ ...i, dias: diasEntre(hoy, i.vencimiento) }))
    .sort((a, b) => a.dias - b.dias || a.inversion.localeCompare(b.inversion));

  const definiciones: { clave: string; titulo: string; entra: (d: number) => boolean }[] = [
    { clave: "vencidas", titulo: "Vencidas", entra: (d) => d < 0 },
  ];
  let desde = 0;
  for (const corte of cortes) {
    const inicio = desde;
    definiciones.push({
      clave: `hasta-${corte}`,
      titulo: `${inicio} a ${corte} días`,
      entra: (d) => d >= inicio && d <= corte,
    });
    desde = corte + 1;
  }
  const ultimo = cortes[cortes.length - 1] ?? 0;
  definiciones.push({ clave: "mas", titulo: `Más de ${ultimo} días`, entra: (d) => d > ultimo });

  return definiciones.map(({ clave, titulo, entra }) => {
    const lista = conDias.filter((i) => entra(i.dias));
    return { clave, titulo, inversiones: lista, total: lista.reduce((s, i) => s.plus(i.monto), new Decimal(0)) };
  });
}
