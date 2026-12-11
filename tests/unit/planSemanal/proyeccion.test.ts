import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { totalesProyeccion } from "../../../src/aplicacion/planSemanal/avance";
import { Decimal } from "../../../src/domain/comun/decimal";
import {
  MENSAJES_PROYECCION,
  armarProyeccion,
  desgloseFila,
  filasParaVersionNueva,
  mensajeDeErrorProyeccion,
  semanaDelPlan,
  validarFilaProyeccion,
  type FilaGuardada,
} from "../../../src/aplicacion/planSemanal/proyeccion";

// Rebanada 1, «Proyección guardada» (plan: C:\dev\informes\rebanada1_proyeccion_guardada.md).
// Funciones PURAS: semana del plan, validación de una fila, totales con desglose
// y copia de filas para una versión nueva. Datos sintéticos.

const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" } as const;
const OPCIONES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const P1 = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f";
const P2 = "1c7d8e3f-2a4b-4c6d-9e0f-1b2c3d4e5f60";
const ctx = { semana: SEMANA, opcionesCierre: OPCIONES, prospectosElegibles: new Set([P1, P2]) };
const valida = { prospectoId: P1, fecha: "2026-12-15", cantidad: "150000.50", cierre: "40" };

describe("semanaDelPlan: la semana SIGUIENTE, la que se manda el viernes (hora de la Ciudad de México)", () => {
  it.each([
    ["lunes", "2026-12-07T18:00:00Z"],
    ["jueves", "2026-12-10T18:00:00Z"],
    ["viernes", "2026-12-11T18:00:00Z"],
    ["viernes 23:30 en México (ya es sábado en UTC)", "2026-12-12T05:30:00Z"],
    ["sábado", "2026-12-12T18:00:00Z"],
    ["domingo", "2026-12-13T18:00:00Z"],
  ])("%s → lunes 14 a viernes 18 de diciembre", (_dia, instante) => {
    expect(semanaDelPlan(new Date(instante))).toEqual(SEMANA);
  });

  it("el lunes siguiente ya pasa a la otra semana", () => {
    expect(semanaDelPlan(new Date("2026-12-14T18:00:00Z"))).toEqual({ lunes: "2026-12-21", viernes: "2026-12-25" });
  });
});

describe("validarFilaProyeccion", () => {
  it("una fila válida sale con cantidad y % como Decimal (el % en puntos: 40 = 40%)", () => {
    const r = validarFilaProyeccion(valida, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fila.prospectoId).toBe(P1);
    expect(r.fila.fecha).toBe("2026-12-15");
    expect(r.fila.cantidad.equals(new Decimal("150000.50"))).toBe(true);
    expect(r.fila.cierre.equals(new Decimal(40))).toBe(true);
  });

  it("el 0% y el 100% son válidos", () => {
    expect(validarFilaProyeccion({ ...valida, cierre: "0" }, ctx).ok).toBe(true);
    expect(validarFilaProyeccion({ ...valida, cierre: "100" }, ctx).ok).toBe(true);
  });

  it("lunes y viernes de la semana del plan son válidos", () => {
    expect(validarFilaProyeccion({ ...valida, fecha: SEMANA.lunes }, ctx).ok).toBe(true);
    expect(validarFilaProyeccion({ ...valida, fecha: SEMANA.viernes }, ctx).ok).toBe(true);
  });

  it("cantidad sin mínimo ni máximo: basta con que sea mayor que 0 (con hasta 2 decimales)", () => {
    for (const cantidad of ["0.01", "1", "999999999999.99"]) expect(validarFilaProyeccion({ ...valida, cantidad }, ctx).ok).toBe(true);
  });

  it.each([
    ["sin fecha", { fecha: "" }, "fecha", MENSAJES_PROYECCION.fechaFalta],
    ["fecha que no existe", { fecha: "2026-13-01" }, "fecha", MENSAJES_PROYECCION.fechaInvalida],
    ["fecha en otro formato", { fecha: "15/12/2026" }, "fecha", MENSAJES_PROYECCION.fechaInvalida],
    ["sábado de la semana", { fecha: "2026-12-19" }, "fecha", MENSAJES_PROYECCION.fechaFueraDeSemana],
    ["domingo antes del lunes", { fecha: "2026-12-13" }, "fecha", MENSAJES_PROYECCION.fechaFueraDeSemana],
    ["viernes de la semana anterior", { fecha: "2026-12-11" }, "fecha", MENSAJES_PROYECCION.fechaFueraDeSemana],
    ["sin cantidad", { cantidad: "" }, "cantidad", MENSAJES_PROYECCION.cantidadFalta],
    ["cantidad 0", { cantidad: "0" }, "cantidad", MENSAJES_PROYECCION.cantidadNoPositiva],
    ["cantidad negativa", { cantidad: "-10" }, "cantidad", MENSAJES_PROYECCION.cantidadNoPositiva],
    ["cantidad que no es número", { cantidad: "mucho" }, "cantidad", MENSAJES_PROYECCION.cantidadInvalida],
    ["cantidad con 3 decimales", { cantidad: "100.123" }, "cantidad", MENSAJES_PROYECCION.cantidadDecimales],
    ["sin % de cierre", { cierre: "" }, "cierre", MENSAJES_PROYECCION.cierreFalta],
    ["% que no es de 10 en 10", { cierre: "35" }, "cierre", MENSAJES_PROYECCION.cierreNoPermitido],
    ["% mayor que 100", { cierre: "110" }, "cierre", MENSAJES_PROYECCION.cierreNoPermitido],
    ["% negativo", { cierre: "-10" }, "cierre", MENSAJES_PROYECCION.cierreNoPermitido],
    ["sin prospecto", { prospectoId: "" }, "prospectoId", MENSAJES_PROYECCION.prospectoFalta],
    ["prospecto que no es de tu pipeline", { prospectoId: "2d8e9f40-3b5c-4d7e-8f10-2c3d4e5f6071" }, "prospectoId", MENSAJES_PROYECCION.prospectoNoElegible],
  ])("rechaza %s con el mensaje de su campo", (_caso, cambio, campo, mensaje) => {
    const r = validarFilaProyeccion({ ...valida, ...cambio }, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores[campo as keyof typeof r.errores]).toBe(mensaje);
  });

  it("las opciones del % salen del contexto (de la semilla), no del código", () => {
    expect(validarFilaProyeccion({ ...valida, cierre: "40" }, { ...ctx, opcionesCierre: [0, 25, 50, 75, 100] }).ok).toBe(false);
    expect(validarFilaProyeccion({ ...valida, cierre: "25" }, { ...ctx, opcionesCierre: [0, 25, 50, 75, 100] }).ok).toBe(true);
  });

  it("sin la lista de prospectos (antes de ir a la base) solo exige que el prospecto sea un identificador válido", () => {
    const { prospectosElegibles: _omitida, ...sinLista } = ctx;
    expect(validarFilaProyeccion({ ...valida, prospectoId: "2d8e9f40-3b5c-4d7e-8f10-2c3d4e5f6071" }, sinLista).ok).toBe(true);
    const r = validarFilaProyeccion({ ...valida, prospectoId: "no-es-un-id" }, sinLista);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.prospectoId).toBe(MENSAJES_PROYECCION.prospectoNoElegible);
  });

  it("junta los errores de todos los campos en una sola respuesta", () => {
    const r = validarFilaProyeccion({ prospectoId: "", fecha: "", cantidad: "0", cierre: "35" }, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errores).sort()).toEqual(["cantidad", "cierre", "fecha", "prospectoId"]);
  });

  it.each([
    ["no es un objeto", "texto"],
    ["nulo", null],
    ["con un nombre de inversionista escrito a mano", { ...valida, inversionista: "Nombre Sintético" }],
    ["con un ejecutivo_id", { ...valida, ejecutivo_id: P2 }],
    ["con la cantidad como número y no como texto", { ...valida, cantidad: 150000 }],
    ["sin un campo", { prospectoId: P1, fecha: "2026-12-15", cantidad: "1" }],
  ])("rechaza la forma: %s", (_caso, entrada) => {
    const r = validarFilaProyeccion(entrada, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toBe(MENSAJES_PROYECCION.formaInvalida);
  });
});

// Prueba de oro: filas SINTÉTICAS, cifras calculadas a mano.
const fila = (id: string, prospectoId: string, cantidad: string, cierre: number, archivado = false): FilaGuardada => ({
  id,
  prospectoId,
  inversionista: `Prospecto Sintético ${id}`,
  fecha: "2026-12-15",
  cantidad: new Decimal(cantidad),
  cierre: new Decimal(cierre),
  prospectoArchivado: archivado,
});

describe("armarProyeccion (prueba de oro)", () => {
  it("total simple = suma de cantidades; ponderado = Σ cantidad × % ÷ 100, redondeado UNA sola vez", () => {
    const v = armarProyeccion([fila("a", P1, "100000.00", 40), fila("b", P2, "250000.50", 0), fila("c", P1, "75000.25", 70)]);
    expect(v.totales.simple.toFixed(2)).toBe("425000.75");
    // 40000 + 0 + 52500.175 = 92500.175 → 92500.18
    expect(v.totales.ponderado.toFixed(2)).toBe("92500.18");
    expect(v.filas.map((f) => f.ponderado.toFixed(2))).toEqual(["40000.00", "0.00", "52500.18"]);
  });

  it("un prospecto repetido en la semana cuenta en cada fila", () => {
    const v = armarProyeccion([fila("a", P1, "10000.05", 50), fila("b", P1, "10000.05", 50)]);
    expect(v.totales.simple.toFixed(2)).toBe("20000.10");
    // Cada fila muestra 5000.03 (5000.025 redondeado), pero el total sale del valor exacto: 10000.05.
    expect(v.filas.map((f) => f.ponderado.toFixed(2))).toEqual(["5000.03", "5000.03"]);
    expect(v.totales.ponderado.toFixed(2)).toBe("10000.05");
  });

  it("coincide con totalesProyeccion de avance.ts (que recibe el % como fracción)", () => {
    const filas = [fila("a", P1, "123456.78", 30), fila("b", P2, "9.99", 90), fila("c", P2, "50000", 100)];
    const v = armarProyeccion(filas);
    const t = totalesProyeccion(filas.map((f) => ({ fecha: f.fecha, ejecutivo: "", inversionista: "", cantidad: f.cantidad, cierre: f.cierre.div(100) })));
    expect(v.totales.simple.equals(t.simple)).toBe(true);
    expect(v.totales.ponderado.equals(t.ponderado)).toBe(true);
  });

  it("sin filas: totales en 0", () => {
    const v = armarProyeccion([]);
    expect(v.filas).toEqual([]);
    expect(v.totales.simple.isZero()).toBe(true);
    expect(v.totales.ponderado.isZero()).toBe(true);
  });

  it("conserva la marca de prospecto archivado (la fila se queda y se ve marcada)", () => {
    expect(armarProyeccion([fila("a", P1, "1", 10, true)]).filas[0].prospectoArchivado).toBe(true);
  });
});

describe("desgloseFila (regla 7: cada pantalla que calcula dinero muestra el desglose)", () => {
  it("cantidad × % = ponderado, con formato de pesos", () => {
    expect(desgloseFila(armarProyeccion([fila("a", P1, "10000.05", 50)]).filas[0])).toBe("$10,000.05 × 50% = $5,000.03");
    expect(desgloseFila(armarProyeccion([fila("b", P1, "250000.50", 0)]).filas[0])).toBe("$250,000.50 × 0% = $0.00");
  });
});

describe("filasParaVersionNueva: la versión nueva copia las filas de la enviada", () => {
  it("copia prospecto, fecha, cantidad y %; sin id ni versión", () => {
    const copia = filasParaVersionNueva([fila("a", P1, "100.00", 40), fila("b", P1, "200.00", 0)]);
    expect(copia).toEqual([
      { prospectoId: P1, fecha: "2026-12-15", cantidad: "100.00", cierre: "40" },
      { prospectoId: P1, fecha: "2026-12-15", cantidad: "200.00", cierre: "0" },
    ]);
  });
});

describe("mensajeDeErrorProyeccion: nunca el error crudo de la base", () => {
  it("versión enviada (el disparador de congelado) → mensaje propio", () => {
    expect(mensajeDeErrorProyeccion({ code: "23514", message: "proyeccion_version_enviada: la versión 1 ya se envió" })).toBe(MENSAJES_PROYECCION.versionEnviada);
  });

  it.each([
    ["permiso denegado", { code: "42501", message: "new row violates row-level security policy for table proyeccion_filas" }],
    ["otro check", { code: "23514", message: "proyeccion_filas_cierre_de_10_en_10" }],
    ["sin código", { message: "fetch failed at http://127.0.0.1:54321" }],
  ])("%s → mensaje genérico en español, sin el texto de la base", (_caso, error) => {
    const m = mensajeDeErrorProyeccion(error);
    expect(m).toBe(MENSAJES_PROYECCION.errorBase);
    expect(m).not.toContain(error.message);
  });
});

describe("mensajes en español claro (regla 9)", () => {
  it("cada mensaje es una oración no vacía que termina en punto", () => {
    for (const [clave, texto] of Object.entries(MENSAJES_PROYECCION)) {
      expect(typeof texto, clave).toBe("string");
      expect(texto.trim().length, clave).toBeGreaterThan(10);
      expect(texto.trim().endsWith("."), clave).toBe(true);
    }
  });
});

describe("regla 4: ningún porcentaje ni umbral en el código", () => {
  it("proyeccion.ts no trae la lista de opciones del % ni el paso de 10", () => {
    const fuente = readFileSync(path.join(process.cwd(), "src/aplicacion/planSemanal/proyeccion.ts"), "utf8");
    expect(fuente).not.toMatch(/\[\s*0\s*,\s*10\s*,/);
    expect(fuente).not.toMatch(/%\s*10\b/);
  });
});
