import { describe, expect, it } from "vitest";
import { COLUMNAS_EVENTOS, COLUMNAS_VIGENTES } from "../../../src/aplicacion/plataforma/columnas";
import {
  convertirEventos,
  convertirVigentes,
  diasParaVencer,
  hoyEnMexico,
} from "../../../src/aplicacion/plataforma/filas";
import { Decimal } from "../../../src/domain/comun/decimal";

// Conversión de las filas que llegan de la plataforma (plan v4, commit 4).
// Fechas: texto AAAA-MM-DD, nunca Date. Montos: texto → Decimal, nunca number.
// Días para vencer: fecha_fin − hoy, con hoy en la Ciudad de México (D4).
// Todas las filas son sintéticas.

const VIGENTE = {
  clave: "INV-0001",
  universo: "CREDIFLEXI",
  gerente_inversion: "Gerente Sintético A",
  gerente_ejecutivo: "Gerente Sintético B",
  ejecutivo: "Ejecutivo Sintético 01",
  inversionista: "Inversionista Sintético 01",
  apertura: "2026-06-10",
  fecha_fin: "2026-12-15",
  plazo: 180,
  monto_original: "250000.00",
  saldo_vigente_corte: "251234.56",
  tipo_pago: "Mensual",
  tipo_rendimiento: "Fijo",
  sobretasa_actual: "0.0125",
  fecha_corte: "2026-12-09",
};

const EVENTO = {
  grupo: "vencidos",
  tipo_evento: "Vencimiento",
  fecha_evento: "2026-12-05",
  clave: "INV-0002",
  universo: "RAMI",
  gerente_inversion: "Gerente Sintético A",
  gerente_ejecutivo: "Gerente Sintético B",
  ejecutivo: "Ejecutivo Sintético 02",
  inversionista: "Inversionista Sintético 02",
  monto_evento: "100000.00",
  monto_original: "100000.00",
  apertura: "2026-06-05",
  fecha_fin: "2026-12-05",
  saldo_antes_evento: "100000.00",
  saldo_despues_evento: "0.00",
  plazo: 180,
  tipo_pago: "Al plazo",
  tipo_rendimiento: "Fijo",
  sobretasa_actual: "0",
};

describe("las filas de ejemplo tienen las columnas de la consulta", () => {
  it("(guardia de la propia prueba)", () => {
    expect(Object.keys(VIGENTE)).toEqual([...COLUMNAS_VIGENTES]);
    expect(Object.keys(EVENTO)).toEqual([...COLUMNAS_EVENTOS]);
  });
});

describe("convertirVigentes", () => {
  it("convierte una fila válida: fechas como texto y montos como Decimal exacto", () => {
    const r = convertirVigentes([VIGENTE]);
    expect(r.descartadas).toEqual([]);
    const inv = r.inversiones[0];
    expect(inv).toMatchObject({
      clave: "INV-0001",
      universo: "CREDIFLEXI",
      ejecutivo: "Ejecutivo Sintético 01",
      apertura: "2026-06-10",
      fechaFin: "2026-12-15",
      fechaCorte: "2026-12-09",
      plazo: 180,
    });
    expect(typeof inv.fechaFin).toBe("string");
    expect(typeof inv.apertura).toBe("string");
    expect(typeof inv.fechaCorte).toBe("string");
    expect(inv.montoApertura).toBeInstanceOf(Decimal);
    expect(inv.saldoAlCorte).toBeInstanceOf(Decimal);
    expect(inv.montoApertura.toFixed(2)).toBe("250000.00");
    expect(inv.saldoAlCorte.toFixed(2)).toBe("251234.56");
    expect(inv.sobretasaActual?.toString()).toBe("0.0125");
  });

  it("un monto más grande que la precisión de number se conserva exacto (no pasa por number)", () => {
    const r = convertirVigentes([{ ...VIGENTE, saldo_vigente_corte: "12345678901234567.89" }]);
    expect(r.inversiones[0].saldoAlCorte.toFixed(2)).toBe("12345678901234567.89");
  });

  it("rechaza montos que llegan como number (no deben pasar por number)", () => {
    const r = convertirVigentes([{ ...VIGENTE, saldo_vigente_corte: 251234.56 }]);
    expect(r.inversiones).toEqual([]);
    expect(r.descartadas[0]).toMatch(/INV-0001/);
    expect(r.descartadas[0]).toMatch(/saldo_vigente_corte/);
  });

  it("rechaza fechas que llegan como Date o con otro formato (no se convierten a Date)", () => {
    for (const fecha of [new Date("2026-12-15T00:00:00Z"), "15/12/2026", "2026-02-30"]) {
      const r = convertirVigentes([{ ...VIGENTE, fecha_fin: fecha }]);
      expect(r.inversiones).toEqual([]);
      expect(r.descartadas[0]).toMatch(/fecha_fin/);
    }
  });

  it("descarta una fila sin clave o sin saldo, con un motivo que no repite nombres de inversionistas", () => {
    const r = convertirVigentes([{ ...VIGENTE, clave: "" }, { ...VIGENTE, clave: "INV-9", saldo_vigente_corte: null }]);
    expect(r.inversiones).toEqual([]);
    expect(r.descartadas).toHaveLength(2);
    expect(r.descartadas.join(" ")).not.toContain("Inversionista Sintético");
  });

  it("acepta texto vacío o nulo en las columnas descriptivas y en la sobretasa", () => {
    const r = convertirVigentes([{ ...VIGENTE, tipo_rendimiento: null, sobretasa_actual: null, plazo: null }]);
    expect(r.descartadas).toEqual([]);
    expect(r.inversiones[0].tipoRendimiento).toBeNull();
    expect(r.inversiones[0].sobretasaActual).toBeNull();
    expect(r.inversiones[0].plazo).toBeNull();
  });

  it("ninguna inversión convertida trae datos bancarios; una fila con columnas extra se descarta", () => {
    const r = convertirVigentes([VIGENTE, { ...VIGENTE, clave: "INV-X", clabe: "012345678901234567" }]);
    expect(r.inversiones).toHaveLength(1);
    expect(r.descartadas[0]).toMatch(/INV-X/);
    for (const inv of r.inversiones) {
      for (const [k, v] of Object.entries(inv)) {
        expect(k).not.toMatch(/clabe|cuenta|tarjeta|banco|rfc|curp|ine/i);
        expect(String(v)).not.toMatch(/\d{16,18}/);
      }
    }
  });

  it("no expone dias_para_vencer: la inversión no trae días; se calculan aparte con fecha_fin − hoy", () => {
    const inv = convertirVigentes([VIGENTE]).inversiones[0];
    expect(Object.keys(inv).some((k) => /dias/i.test(k))).toBe(false);
  });
});

describe("convertirEventos", () => {
  it("convierte un evento válido, sin fecha_corte, con montos Decimal y fechas como texto", () => {
    const r = convertirEventos([EVENTO]);
    expect(r.descartadas).toEqual([]);
    const ev = r.eventos[0];
    expect(ev).toMatchObject({ grupo: "vencidos", tipoEvento: "Vencimiento", fechaEvento: "2026-12-05", clave: "INV-0002" });
    expect(ev).not.toHaveProperty("fechaCorte");
    expect(ev.montoEvento).toBeInstanceOf(Decimal);
    expect(ev.saldoDespuesEvento.toFixed(2)).toBe("0.00");
  });

  it("descarta un grupo que no es «abiertos» ni «vencidos»", () => {
    const r = convertirEventos([{ ...EVENTO, grupo: "otro" }]);
    expect(r.eventos).toEqual([]);
    expect(r.descartadas[0]).toMatch(/grupo/);
  });

  it("rechaza montos de evento como number", () => {
    const r = convertirEventos([{ ...EVENTO, monto_evento: 100000 }]);
    expect(r.eventos).toEqual([]);
  });
});

describe("días para vencer = fecha_fin − hoy (hoy en la Ciudad de México)", () => {
  it("vence hoy: 0; mañana: 1; ayer: −1", () => {
    expect(diasParaVencer("2026-12-10", "2026-12-10")).toBe(0);
    expect(diasParaVencer("2026-12-11", "2026-12-10")).toBe(1);
    expect(diasParaVencer("2026-12-09", "2026-12-10")).toBe(-1);
  });

  it("cruza meses y años bisiestos sin desfase", () => {
    expect(diasParaVencer("2027-01-01", "2026-12-31")).toBe(1);
    expect(diasParaVencer("2028-03-01", "2028-02-28")).toBe(2);
  });

  it("hoy es la fecha de la Ciudad de México, no la UTC", () => {
    // 10/12/2026 05:30 UTC = 9/12/2026 23:30 en la Ciudad de México.
    expect(hoyEnMexico(new Date("2026-12-10T05:30:00Z"))).toBe("2026-12-09");
    expect(hoyEnMexico(new Date("2026-12-10T06:30:00Z"))).toBe("2026-12-10");
  });

  it("con hoy en México, una inversión que vence el 10/12 a las 23:30 de México aún vence «hoy»", () => {
    const hoy = hoyEnMexico(new Date("2026-12-11T05:30:00Z"));
    expect(diasParaVencer("2026-12-10", hoy)).toBe(0);
  });
});
