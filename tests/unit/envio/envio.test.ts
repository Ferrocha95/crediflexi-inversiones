import { describe, expect, it } from "vitest";
import { envioDeHoy, envioDeLaSemana, MENSAJES_ENVIO } from "../../../src/aplicacion/envio/envio";

/*
 * Valores esperados calculados a mano con el calendario (no con el código):
 * el 13 de noviembre de 2026 es viernes, el 30 de noviembre de 2026 es lunes y
 * el 1 de enero de 2027 es viernes.
 */

describe("envioDeLaSemana: el viernes de la semana", () => {
  it.each([
    ["2026-11-09", "2026-11-13"], // lunes
    ["2026-11-13", "2026-11-13"], // el mismo viernes
    ["2026-11-14", "2026-11-13"], // sábado: la semana que acaba de terminar
    ["2026-11-15", "2026-11-13"], // domingo: igual
    ["2026-11-16", "2026-11-20"], // lunes siguiente
  ])("%s -> viernes %s", (hoy, viernes) => {
    expect(envioDeLaSemana(hoy).viernes).toBe(viernes);
  });

  it("fecha en texto con el día de la semana", () => {
    expect(envioDeLaSemana("2026-11-11").fecha).toBe("Viernes 13 de noviembre de 2026");
  });

  it("cruce de año: la semana del 28 de diciembre de 2026 termina el viernes 1 de enero de 2027", () => {
    const envio = envioDeLaSemana("2026-12-29");
    expect(envio.viernes).toBe("2027-01-01");
    expect(envio.fecha).toBe("Viernes 1 de enero de 2027");
  });
});

describe("envioDeLaSemana: archivos del envío", () => {
  it("el pipeline lleva el mes del viernes y está disponible", () => {
    expect(envioDeLaSemana("2026-11-11").archivos[0]).toEqual({
      clave: "pipeline",
      nombre: "PIPELINE_NOVIEMBRE.xlsx",
      disponible: true,
    });
  });

  it("cruce de mes: lunes 30 de noviembre, viernes 4 de diciembre -> PIPELINE_DICIEMBRE.xlsx", () => {
    expect(envioDeLaSemana("2026-11-30").archivos[0].nombre).toBe("PIPELINE_DICIEMBRE.xlsx");
  });

  it("cruce de año -> PIPELINE_ENERO.xlsx", () => {
    expect(envioDeLaSemana("2026-12-29").archivos[0].nombre).toBe("PIPELINE_ENERO.xlsx");
  });

  it("plan y proyección: disponible, con el nombre del archivo real de la semana del plan (la siguiente)", () => {
    const envio = envioDeLaSemana("2026-11-11");
    expect(envio.archivos).toHaveLength(2);
    expect(envio.archivos[1]).toEqual({
      clave: "plan_y_proyeccion",
      nombre: "PLAN Y PROYECCION SEMANAL DEL 16 AL 20 DE NOVIEMBRE DEL 2026.xlsx",
      disponible: true,
    });
    // Sábado: la misma semana del plan.
    expect(envioDeLaSemana("2026-11-14").archivos[1].nombre).toBe("PLAN Y PROYECCION SEMANAL DEL 16 AL 20 DE NOVIEMBRE DEL 2026.xlsx");
  });
});

describe("envioDeLaSemana: fecha inválida", () => {
  it.each(["", "13/11/2026", "2026-11-1", "2026-13-01", "2026-02-30"])("rechaza %j con un mensaje claro", (hoy) => {
    expect(() => envioDeLaSemana(hoy)).toThrow(MENSAJES_ENVIO.fechaInvalida);
  });
});

describe("envioDeHoy en America/Mexico_City", () => {
  it("sábado 14 de noviembre a las 03:00 UTC sigue siendo viernes 13 en la Ciudad de México", () => {
    expect(envioDeHoy(new Date("2026-11-14T03:00:00Z")).viernes).toBe("2026-11-13");
  });

  it("lunes 16 de noviembre a las 07:00 UTC (1:00 en la Ciudad de México) ya es la semana siguiente", () => {
    expect(envioDeHoy(new Date("2026-11-16T07:00:00Z")).viernes).toBe("2026-11-20");
  });
});
