import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { convertirVigentes, type EventoPlataforma } from "../../../src/aplicacion/plataforma/filas";
import { Decimal } from "../../../src/domain/comun/decimal";
import { formatearPesos } from "../../../src/domain/comun/formato";
import { CarteraPlataforma, EventosPlataforma } from "../../../src/componentes/plataforma/PantallasPlataforma";
import type { InversionConDias, LecturaPlataforma } from "../../../src/servidor/plataforma/fuente";
import { TEXTOS, TEXTOS_DESCARTADAS } from "../../../src/servidor/plataforma/mensajes";

// Lo que muestran /cartera y /cartera/eventos (commit 6). Datos sintéticos
// armados aquí: no se lee ninguna fuente.

const pesos = (s: string) => formatearPesos(new Decimal(s));

function inversion(clave: string, fechaFin: string, dias: number, apertura: string, saldo: string): InversionConDias {
  return {
    clave,
    universo: "CREDIFLEXI",
    gerenteInversion: "Gerente Sintético",
    gerenteEjecutivo: "Gerente Sintético Norte",
    ejecutivo: "Ejecutivo Sintético 01",
    inversionista: `Inversionista Sintético ${clave}`,
    apertura: "2026-06-01",
    fechaFin,
    plazo: 180,
    montoApertura: new Decimal(apertura),
    saldoAlCorte: new Decimal(saldo),
    tipoPago: "Mensual",
    tipoRendimiento: "Fijo",
    sobretasaActual: null,
    fechaCorte: "2026-12-09",
    diasParaVencer: dias,
  };
}

function evento(grupo: "abiertos" | "vencidos", clave: string, montoEvento: string, montoApertura: string): EventoPlataforma {
  return {
    grupo,
    tipoEvento: grupo === "abiertos" ? "Apertura" : "Vencimiento",
    fechaEvento: "2026-12-05",
    clave,
    universo: "RAMI",
    gerenteInversion: "Gerente Sintético",
    gerenteEjecutivo: "Gerente Sintético Sur",
    ejecutivo: "Ejecutivo Sintético 02",
    inversionista: `Inversionista Sintético ${clave}`,
    montoEvento: new Decimal(montoEvento),
    montoApertura: new Decimal(montoApertura),
    apertura: "2026-06-05",
    fechaFin: "2026-12-05",
    saldoAntesEvento: null,
    saldoDespuesEvento: new Decimal("0"),
    plazo: 180,
    tipoPago: "Al plazo",
    tipoRendimiento: "Fijo",
    sobretasaActual: null,
  };
}

// Por vencer: A (5 días) y B (vence hoy). Vencida: V (hace 3 días).
// Montos de apertura y saldos distintos a propósito, para detectar si se cruzan.
const A = inversion("INV-A", "2026-12-15", 5, "1000.00", "1100.00");
const B = inversion("INV-B", "2026-12-10", 0, "2000.00", "2300.00");
const V = inversion("INV-V", "2026-12-07", -3, "4000.00", "4700.00");

function lecturaVigentes(cambios: Partial<Extract<LecturaPlataforma<InversionConDias>, { ok: true }>> = {}): LecturaPlataforma<InversionConDias> {
  return { ok: true, origen: "real", aviso: null, corte: "2026-12-10", cortesDistintos: 1, hoy: "2026-12-10", filas: [A, B, V], descartadas: [], ...cambios };
}

const cartera = (l: LecturaPlataforma<InversionConDias>) => renderToStaticMarkup(createElement(CarteraPlataforma, { lectura: l }));
const eventos = (l: LecturaPlataforma<EventoPlataforma>) => renderToStaticMarkup(createElement(EventosPlataforma, { lectura: l }));

/** El HTML de la <section> con ese id. */
function seccion(html: string, id: string): string {
  const m = new RegExp(`<section[^>]*id="${id}"[^>]*>([\\s\\S]*?)</section>`).exec(html);
  if (m === null) throw new Error(`No está la sección ${id}`);
  return m[1];
}

describe("aviso del corte (siempre visible)", () => {
  it("«Datos de la plataforma al …» con el corte del día: sin aviso de «no son del día»", () => {
    const html = cartera(lecturaVigentes());
    expect(html).toContain(TEXTOS.datosAl("10/12/2026"));
    expect(html).not.toContain(TEXTOS.noSonDelDia("10/12/2026"));
  });

  it("corte anterior a hoy: además, el aviso de que no son del día", () => {
    const html = cartera(lecturaVigentes({ corte: "2026-12-09" }));
    expect(html).toContain(TEXTOS.datosAl("09/12/2026"));
    expect(html).toContain(TEXTOS.noSonDelDia("09/12/2026"));
  });

  it("más de un corte en la vista: el aviso de cortes distintos", () => {
    const html = cartera(lecturaVigentes({ cortesDistintos: 3 }));
    expect(html).toContain(TEXTOS.variosCortes("10/12/2026", 3));
    expect(cartera(lecturaVigentes())).not.toContain("cortes distintos");
  });

  it("corte null: TEXTOS.sinCorte y ninguna tabla (no es una lista vacía sin aviso)", () => {
    const html = cartera(lecturaVigentes({ corte: null, filas: [] }));
    expect(html).toContain(TEXTOS.sinCorte);
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Datos de la plataforma al");
  });

  it("origen sintético: el aviso de datos sintéticos; origen real: no", () => {
    expect(cartera(lecturaVigentes({ origen: "sintetica" }))).toContain(TEXTOS.sinteticos);
    expect(cartera(lecturaVigentes())).not.toContain(TEXTOS.sinteticos);
  });

  it("el aviso de la fuente (p. ej. URL ignorada fuera de producción) se muestra", () => {
    const aviso = "Se ignoró la conexión configurada: aquí se usan datos sintéticos.";
    expect(cartera(lecturaVigentes({ origen: "sintetica", aviso }))).toContain(aviso);
  });
});

describe("vigentes y vencidas, en secciones separadas", () => {
  const html = cartera(lecturaVigentes());
  const porVencer = seccion(html, "seccion-por-vencer");
  const vencidas = seccion(html, "seccion-vencidas");

  it("por vencer: solo fecha_fin >= hoy", () => {
    expect(porVencer).toContain("INV-A");
    expect(porVencer).toContain("INV-B");
    expect(porVencer).not.toContain("INV-V");
  });

  it("vencidas: aparte, no mezcladas", () => {
    expect(vencidas).toContain("INV-V");
    expect(vencidas).not.toContain("INV-A");
    expect(vencidas).not.toContain("INV-B");
  });

  it("los días salen de diasParaVencer", () => {
    expect(porVencer).toContain("Vence en 5 días");
    expect(porVencer).toContain("Vence hoy");
    expect(vencidas).toContain("Venció hace 3 días");
  });

  it("columnas «Saldo al corte» y «Monto de apertura», cada una con su monto", () => {
    expect(porVencer).toContain(`>${TEXTOS.saldoAlCorte}</th>`);
    expect(porVencer).toContain(`>${TEXTOS.montoApertura}</th>`);
    const filaA = /<tr[^>]*>(?:(?!<\/tr>)[\s\S])*INV-A[\s\S]*?<\/tr>/.exec(porVencer)?.[0] ?? "";
    // Orden de columnas: … Monto de apertura, Saldo al corte …
    expect(filaA.indexOf(pesos("1000.00"))).toBeGreaterThan(-1);
    expect(filaA.indexOf(pesos("1100.00"))).toBeGreaterThan(filaA.indexOf(pesos("1000.00")));
  });

  it("totales: cada etiqueta suma SU campo (nunca uno con el nombre del otro)", () => {
    expect(porVencer).toMatch(new RegExp(`${TEXTOS.saldoAlCorte}</dt><dd[^>]*>${escapar(pesos("3400.00"))}</dd>`));
    expect(porVencer).toMatch(new RegExp(`${TEXTOS.montoApertura}</dt><dd[^>]*>${escapar(pesos("3000.00"))}</dd>`));
    expect(vencidas).toMatch(new RegExp(`${TEXTOS.saldoAlCorte}</dt><dd[^>]*>${escapar(pesos("4700.00"))}</dd>`));
    expect(vencidas).toMatch(new RegExp(`${TEXTOS.montoApertura}</dt><dd[^>]*>${escapar(pesos("4000.00"))}</dd>`));
  });

  it("desglose: cuántas inversiones suma cada total", () => {
    expect(porVencer).toContain("Suma de 2 inversiones");
    expect(vencidas).toContain("Suma de 1 inversión");
  });

  it("sin vencidas: la sección dice que no hay, sin tabla", () => {
    const v = seccion(cartera(lecturaVigentes({ filas: [A] })), "seccion-vencidas");
    expect(v).toContain("No hay inversiones vencidas en este corte.");
    expect(v).not.toContain("<table");
  });
});

describe("filas descartadas", () => {
  /** Filas crudas inválidas con un nombre y un monto que NO deben salir en pantalla. */
  function descartadas(n: number): string[] {
    const crudas = Array.from({ length: n }, (_, i) => ({
      clave: `MALA-${i + 1}`,
      inversionista: "Nombre Que No Debe Salir",
      ejecutivo: "Ejecutivo Que No Debe Salir",
      fecha_fin: "2026-12-20",
      fecha_corte: "2026-12-10",
      monto_original: "987654.32",
      saldo_vigente_corte: 5, // number: se rechaza
    }));
    return convertirVigentes(crudas).descartadas;
  }

  it("sin descartadas: no hay aviso", () => {
    expect(cartera(lecturaVigentes())).not.toContain("Se omitieron");
  });

  it("con descartadas: el conteo junto al aviso del corte y la lista con el motivo (incluye la clave)", () => {
    const html = cartera(lecturaVigentes({ descartadas: descartadas(2) }));
    expect(html).toContain(TEXTOS_DESCARTADAS.aviso(2, 5));
    expect(html).toContain("<details");
    expect(html).toContain("clave MALA-1");
    expect(html).toContain("clave MALA-2");
    // El aviso va justo después del aviso del corte, antes de las tablas.
    expect(html.indexOf(TEXTOS_DESCARTADAS.aviso(2, 5))).toBeGreaterThan(html.indexOf(TEXTOS.datosAl("10/12/2026")));
    expect(html.indexOf(TEXTOS_DESCARTADAS.aviso(2, 5))).toBeLessThan(html.indexOf("<table"));
  });

  it("máximo 20 renglones y luego «… y K más»", () => {
    const html = cartera(lecturaVigentes({ descartadas: descartadas(25) }));
    const lista = /<details[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";
    expect(lista.match(/<li/g)).toHaveLength(20);
    expect(lista).toContain("clave MALA-20");
    expect(lista).not.toContain("clave MALA-21");
    expect(lista).toContain(TEXTOS_DESCARTADAS.yMas(5));
  });

  it("sin nombres ni montos de las filas descartadas", () => {
    const html = cartera(lecturaVigentes({ descartadas: descartadas(3) }));
    expect(html).not.toContain("Nombre Que No Debe Salir");
    expect(html).not.toContain("Ejecutivo Que No Debe Salir");
    expect(html).not.toContain("987,654.32");
    expect(html).not.toContain("987654.32");
  });
});

describe("lectura fallida", () => {
  it("error: el mensaje, sin datos ni tablas", () => {
    const html = cartera({ ok: false, tipo: "error", mensaje: "La plataforma no respondió en 15 segundos." });
    expect(html).toContain("La plataforma no respondió en 15 segundos.");
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("<table");
    expect(html).not.toContain("Datos de la plataforma al");
  });

  it("desactivada: el mensaje, sin datos", () => {
    const html = eventos({ ok: false, tipo: "desactivada", mensaje: TEXTOS.desactivada });
    expect(html).toContain(TEXTOS.desactivada);
    expect(html).not.toContain("<table");
  });
});

describe("/cartera/eventos", () => {
  const lectura: LecturaPlataforma<EventoPlataforma> = {
    ok: true,
    origen: "real",
    aviso: null,
    corte: "2026-12-09",
    cortesDistintos: 1,
    hoy: "2026-12-10",
    filas: [evento("abiertos", "EV-AP", "500.00", "500.00"), evento("vencidos", "EV-VE", "760.00", "700.00")],
    descartadas: [],
  };
  const html = eventos(lectura);

  it("aviso del corte (de vigentes) y de que no son del día", () => {
    expect(html).toContain(TEXTOS.datosAl("09/12/2026"));
    expect(html).toContain(TEXTOS.noSonDelDia("09/12/2026"));
  });

  it("aperturas y vencimientos en secciones separadas", () => {
    expect(seccion(html, "seccion-aperturas")).toContain("EV-AP");
    expect(seccion(html, "seccion-aperturas")).not.toContain("EV-VE");
    expect(seccion(html, "seccion-vencimientos")).toContain("EV-VE");
    expect(seccion(html, "seccion-vencimientos")).not.toContain("EV-AP");
  });

  it("etiquetas «Monto del evento» y «Monto de apertura», con totales separados", () => {
    const ve = seccion(html, "seccion-vencimientos");
    expect(ve).toContain(`>${TEXTOS.montoEvento}</th>`);
    expect(ve).toContain(`>${TEXTOS.montoApertura}</th>`);
    expect(ve).toMatch(new RegExp(`${TEXTOS.montoEvento}</dt><dd[^>]*>${escapar(pesos("760.00"))}</dd>`));
    expect(ve).toMatch(new RegExp(`${TEXTOS.montoApertura}</dt><dd[^>]*>${escapar(pesos("700.00"))}</dd>`));
  });

  it("corte null: TEXTOS.sinCorte, sin tablas", () => {
    const h = eventos({ ...lectura, corte: null, filas: [] });
    expect(h).toContain(TEXTOS.sinCorte);
    expect(h).not.toContain("<table");
  });
});

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
