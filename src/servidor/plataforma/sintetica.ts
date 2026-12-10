import "server-only";
import type { ColumnaEvento, ColumnaVigente } from "../../aplicacion/plataforma/columnas";

/**
 * Fuente sintética de la plataforma (plan v4, candado D1): filas INVENTADAS con
 * exactamente las columnas y la forma que devuelven las consultas reales
 * (fechas AAAA-MM-DD, montos como texto decimal, plazo como número), para ver
 * las pantallas en desarrollo y en pruebas sin conectarse a nada.
 *
 * - No importa pg ni db.ts: no crea ningún pool.
 * - Todo depende solo de `hoy` (AAAA-MM-DD, Ciudad de México): mismo `hoy`,
 *   mismas filas.
 * - El corte es de AYER, así también se ve el aviso de datos que no son del día.
 * - Hay inversiones vencidas, próximas a vencer y lejanas.
 * - Nombres que dicen «Sintético»; ningún dato bancario.
 */

const MS_DIA = 86_400_000;

/**
 * Fila sintética: la forma de FilaVigenteCruda / FilaEventoCruda, pero sin nulos
 * (todo es texto salvo plazo, que es número). Se puede pasar donde se espera la
 * fila cruda.
 */
export type FilaVigenteSintetica = { readonly [C in ColumnaVigente]: C extends "plazo" ? number : string };
export type FilaEventoSintetica = { readonly [C in ColumnaEvento]: C extends "plazo" ? number : string };

/** `fecha` + `dias` (pueden ser negativos), en AAAA-MM-DD, sin zona horaria. */
function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * MS_DIA).toISOString().slice(0, 10);
}

/**
 * Cada inversión inventada: días de hoy al vencimiento, plazo (la apertura es
 * fecha_fin − plazo), monto de apertura y saldo al corte (texto decimal).
 */
const INVERSIONES: readonly {
  readonly dias: number;
  readonly plazo: number;
  readonly monto: string;
  readonly saldo: string;
  readonly pago: "Mensual" | "Al plazo";
}[] = [
  { dias: -2, plazo: 90, monto: "150000.00", saldo: "152812.50", pago: "Al plazo" },
  { dias: -1, plazo: 180, monto: "320000.00", saldo: "320000.00", pago: "Mensual" },
  { dias: 0, plazo: 90, monto: "80000.00", saldo: "81500.00", pago: "Al plazo" },
  { dias: 7, plazo: 180, monto: "500000.00", saldo: "500000.00", pago: "Mensual" },
  { dias: 25, plazo: 90, monto: "120000.00", saldo: "121350.00", pago: "Al plazo" },
  { dias: 45, plazo: 90, monto: "275000.00", saldo: "275000.00", pago: "Mensual" },
  { dias: 75, plazo: 90, monto: "60000.00", saldo: "60225.00", pago: "Al plazo" },
  { dias: 120, plazo: 180, monto: "1000000.00", saldo: "1000000.00", pago: "Mensual" },
  { dias: 200, plazo: 360, monto: "750000.00", saldo: "758437.50", pago: "Al plazo" },
];

const dosDigitos = (n: number) => String(n).padStart(2, "0");

export interface LecturaSintetica {
  /** AAAA-MM-DD: ayer respecto de `hoy`. */
  readonly corte: string;
  readonly cortesDistintos: 1;
  readonly vigentes: FilaVigenteSintetica[];
  readonly eventos: FilaEventoSintetica[];
}

/** Filas inventadas para `hoy` (AAAA-MM-DD en la Ciudad de México). */
export function lecturaSintetica(hoy: string): LecturaSintetica {
  const corte = sumarDias(hoy, -1);

  const vigentes: FilaVigenteSintetica[] = INVERSIONES.map((inv, i) => {
    const n = dosDigitos(i + 1);
    const fechaFin = sumarDias(hoy, inv.dias);
    return {
      clave: `SIN-00${n}`,
      universo: i % 2 === 0 ? "CREDIFLEXI" : "RAMI",
      gerente_inversion: "Gerente de Inversión Sintético",
      gerente_ejecutivo: `Gerente Sintético ${i % 2 === 0 ? "Norte" : "Sur"}`,
      ejecutivo: `Ejecutivo Sintético ${dosDigitos((i % 3) + 1)}`,
      inversionista: `Inversionista Sintético ${n}`,
      apertura: sumarDias(fechaFin, -inv.plazo),
      fecha_fin: fechaFin,
      plazo: inv.plazo,
      monto_original: inv.monto,
      saldo_vigente_corte: inv.saldo,
      tipo_pago: inv.pago,
      tipo_rendimiento: "Fijo",
      sobretasa_actual: i % 3 === 0 ? "0.0125" : "0",
      fecha_corte: corte,
    };
  });

  // Eventos del periodo del corte: dos aperturas y los dos vencimientos de las
  // inversiones que vencieron antes de hoy. Ninguno después del corte.
  const apertura = (i: number, diasAntes: number, monto: string): FilaEventoSintetica => {
    const n = dosDigitos(i);
    const fecha = sumarDias(corte, -diasAntes);
    return {
      grupo: "abiertos",
      tipo_evento: "Apertura",
      fecha_evento: fecha,
      clave: `SIN-01${n}`,
      universo: i % 2 === 0 ? "CREDIFLEXI" : "RAMI",
      gerente_inversion: "Gerente de Inversión Sintético",
      gerente_ejecutivo: "Gerente Sintético Norte",
      ejecutivo: `Ejecutivo Sintético ${dosDigitos(i)}`,
      inversionista: `Inversionista Sintético 1${n}`,
      monto_evento: monto,
      monto_original: monto,
      apertura: fecha,
      fecha_fin: sumarDias(fecha, 180),
      saldo_antes_evento: "0.00",
      saldo_despues_evento: monto,
      plazo: 180,
      tipo_pago: "Mensual",
      tipo_rendimiento: "Fijo",
      sobretasa_actual: "0",
    };
  };

  const vencimientos: FilaEventoSintetica[] = vigentes
    .filter((v) => v.fecha_fin <= corte)
    .map((v) => ({
      grupo: "vencidos",
      tipo_evento: "Vencimiento",
      fecha_evento: v.fecha_fin,
      clave: v.clave,
      universo: v.universo,
      gerente_inversion: v.gerente_inversion,
      gerente_ejecutivo: v.gerente_ejecutivo,
      ejecutivo: v.ejecutivo,
      inversionista: v.inversionista,
      monto_evento: v.saldo_vigente_corte,
      monto_original: v.monto_original,
      apertura: v.apertura,
      fecha_fin: v.fecha_fin,
      saldo_antes_evento: v.saldo_vigente_corte,
      saldo_despues_evento: "0.00",
      plazo: v.plazo,
      tipo_pago: v.tipo_pago,
      tipo_rendimiento: v.tipo_rendimiento,
      sobretasa_actual: v.sobretasa_actual,
    }));

  return {
    corte,
    cortesDistintos: 1,
    vigentes,
    eventos: [apertura(1, 12, "200000.00"), apertura(2, 3, "450000.00"), ...vencimientos],
  };
}
