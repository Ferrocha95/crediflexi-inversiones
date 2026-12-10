import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Elección de la fuente (plan v4, commit 5). consultas.ts y pg se simulan:
// ninguna prueba se conecta a una base. Regla acordada el 10/12/2026: en la
// fuente real, los días para vencer salen del «hoy» que devuelve la base (el
// mismo de la transacción del corte), no del reloj de la app; en la sintética,
// de hoyEnMexico(new Date()).

const sim = vi.hoisted(() => ({
  vigentes: null as unknown,
  eventos: null as unknown,
  llamadasVigentes: 0,
  llamadasEventos: 0,
  pools: 0,
}));

vi.mock("pg", () => {
  class Pool {
    constructor() {
      sim.pools += 1;
    }
  }
  return { Pool, default: { Pool } };
});

vi.mock("../../../src/servidor/plataforma/consultas", () => ({
  leerVigentesReales: async () => {
    sim.llamadasVigentes += 1;
    return sim.vigentes;
  },
  leerEventosReales: async () => {
    sim.llamadasEventos += 1;
    return sim.eventos;
  },
}));

const { leerVigentesPlataforma, leerEventosPlataforma } = await import("../../../src/servidor/plataforma/fuente");
const { TEXTOS } = await import("../../../src/servidor/plataforma/mensajes");

const URL_REAL = "postgresql://lector:contrasena-ficticia@plataforma.invalid:5432/prueba?sslmode=require";

const VIGENTE = {
  clave: "INV-0001",
  universo: "CREDIFLEXI",
  gerente_inversion: "Gerente Sintético A",
  gerente_ejecutivo: "Gerente Sintético B",
  ejecutivo: "Ejecutivo Sintético 01",
  inversionista: "Inversionista Sintético 01",
  apertura: "2026-06-25",
  fecha_fin: "2026-12-25",
  plazo: 180,
  monto_original: "250000.00",
  saldo_vigente_corte: "251234.56",
  tipo_pago: "Mensual",
  tipo_rendimiento: "Fijo",
  sobretasa_actual: "0.0125",
  fecha_corte: "2026-12-19",
};

const EVENTO = {
  grupo: "vencidos",
  tipo_evento: "Vencimiento",
  fecha_evento: "2026-12-18",
  clave: "INV-0002",
  universo: "RAMI",
  gerente_inversion: "Gerente Sintético A",
  gerente_ejecutivo: "Gerente Sintético B",
  ejecutivo: "Ejecutivo Sintético 02",
  inversionista: "Inversionista Sintético 02",
  monto_evento: "100000.00",
  monto_original: "100000.00",
  apertura: "2026-06-18",
  fecha_fin: "2026-12-18",
  saldo_antes_evento: "100000.00",
  saldo_despues_evento: "0.00",
  plazo: 180,
  tipo_pago: "Al plazo",
  tipo_rendimiento: "Fijo",
  sobretasa_actual: "0",
};

beforeEach(() => {
  sim.vigentes = null;
  sim.eventos = null;
  sim.llamadasVigentes = 0;
  sim.llamadasEventos = 0;
  sim.pools = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("fuente real (producción)", () => {
  beforeEach(() => {
    vi.stubEnv("ENTORNO", "produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
  });

  it("los días para vencer salen del «hoy» de la base, no del reloj de la app", async () => {
    // La app cree que es 10/12; la base dice que hoy es 20/12.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    sim.vigentes = { ok: true, corte: "2026-12-19", cortesDistintos: 1, hoy: "2026-12-20", filas: [VIGENTE] };

    const r = await leerVigentesPlataforma();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.origen).toBe("real");
    expect(r.hoy).toBe("2026-12-20");
    expect(r.corte).toBe("2026-12-19");
    // 25/12 − 20/12 = 5 (con el reloj de la app serían 15).
    expect(r.filas[0].diasParaVencer).toBe(5);
    expect(sim.llamadasVigentes).toBe(1);
  });

  it("pasa las filas por filas.ts: montos Decimal, descartadas con su motivo", async () => {
    sim.vigentes = {
      ok: true,
      corte: "2026-12-19",
      cortesDistintos: 2,
      hoy: "2026-12-20",
      filas: [VIGENTE, { ...VIGENTE, clave: "INV-MALA", saldo_vigente_corte: 5 }],
    };
    const r = await leerVigentesPlataforma();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.filas).toHaveLength(1);
    expect(r.filas[0].saldoAlCorte.toFixed(2)).toBe("251234.56");
    expect(r.descartadas).toHaveLength(1);
    expect(r.descartadas[0]).toMatch(/INV-MALA/);
    expect(r.cortesDistintos).toBe(2);
    expect(r.aviso).toBeNull();
  });

  it("eventos: corte y hoy de la base, eventos convertidos", async () => {
    sim.eventos = { ok: true, corte: "2026-12-19", cortesDistintos: 1, hoy: "2026-12-20", filas: [EVENTO] };
    const r = await leerEventosPlataforma();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.origen).toBe("real");
    expect(r.corte).toBe("2026-12-19");
    expect(r.filas[0]).toMatchObject({ grupo: "vencidos", clave: "INV-0002" });
    expect(sim.llamadasEventos).toBe(1);
  });

  it("si la base falla, devuelve el mensaje de consultas.ts como error", async () => {
    sim.vigentes = { ok: false, mensaje: "La plataforma no respondió en 15 segundos." };
    const r = await leerVigentesPlataforma();
    expect(r).toEqual({ ok: false, tipo: "error", mensaje: "La plataforma no respondió en 15 segundos." });
  });

  it("«sintetica» en producción es un error: nunca devuelve datos sintéticos ni consulta", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", "sintetica");
    for (const r of [await leerVigentesPlataforma(), await leerEventosPlataforma()]) {
      expect(r.ok).toBe(false);
      expect(!r.ok && r.tipo).toBe("error");
      expect(JSON.stringify(r)).not.toMatch(/Sintétic/);
    }
    expect(sim.llamadasVigentes + sim.llamadasEventos).toBe(0);
    expect(sim.pools).toBe(0);
  });

  it("«desactivada» en producción también es un error, sin consultar", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", "desactivada");
    const r = await leerVigentesPlataforma();
    expect(r).toMatchObject({ ok: false, tipo: "error" });
    expect(sim.llamadasVigentes).toBe(0);
  });
});

describe("fuente sintética (fuera de producción)", () => {
  beforeEach(() => vi.stubEnv("ENTORNO", "prueba"));

  it("«hoy» es hoyEnMexico(new Date()), el corte es de ayer y no consulta la base", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    // 10/12/2026 05:30 UTC = 9/12/2026 23:30 en la Ciudad de México.
    vi.setSystemTime(new Date("2026-12-10T05:30:00Z"));
    const r = await leerVigentesPlataforma();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.origen).toBe("sintetica");
    expect(r.hoy).toBe("2026-12-09");
    expect(r.corte).toBe("2026-12-08");
    for (const f of r.filas) {
      const esperado = Math.round((Date.parse(`${f.fechaFin}T00:00:00Z`) - Date.parse("2026-12-09T00:00:00Z")) / 86_400_000);
      expect(f.diasParaVencer).toBe(esperado);
    }
    expect(r.descartadas).toEqual([]);
    expect(sim.llamadasVigentes + sim.llamadasEventos).toBe(0);
    expect(sim.pools).toBe(0);
  });

  it("con una URL real fuera de producción: sintética con aviso, sin consultar", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const r = await leerEventosPlataforma();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.origen).toBe("sintetica");
    expect(r.aviso).toMatch(/datos sintéticos/);
    expect(r.filas.length).toBeGreaterThan(0);
    expect(sim.llamadasEventos).toBe(0);
    expect(JSON.stringify(r)).not.toContain("plataforma.invalid");
  });

  it("«desactivada»: no lee nada y devuelve TEXTOS.desactivada", async () => {
    vi.stubEnv("PLATAFORMA_DB_URL", "desactivada");
    expect(await leerVigentesPlataforma()).toEqual({ ok: false, tipo: "desactivada", mensaje: TEXTOS.desactivada });
    expect(await leerEventosPlataforma()).toEqual({ ok: false, tipo: "desactivada", mensaje: TEXTOS.desactivada });
    expect(sim.llamadasVigentes + sim.llamadasEventos).toBe(0);
  });

  it("un ENTORNO mal escrito es un error claro, sin conectarse", async () => {
    vi.stubEnv("ENTORNO", "Produccion");
    vi.stubEnv("PLATAFORMA_DB_URL", URL_REAL);
    const r = await leerVigentesPlataforma();
    expect(r).toMatchObject({ ok: false, tipo: "error" });
    expect(!r.ok && r.mensaje).toMatch(/ENTORNO/);
    expect(JSON.stringify(r)).not.toContain("plataforma.invalid");
    expect(sim.llamadasVigentes).toBe(0);
  });
});
