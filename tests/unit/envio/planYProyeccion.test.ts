import { describe, expect, it } from "vitest";
import {
  MENSAJES_ENVIO_PLAN,
  estadoEnvioPlanYProyeccion,
  nombreArchivoPlanYProyeccion,
  tituloPlaneacion,
} from "../../../src/aplicacion/envio/planYProyeccion";

// Rebanada 3, «Exportar plan y proyección y habilitarlo en el Envío del viernes»
// (plan: C:\dev\informes\rebanada3_plan_envio.md; Fernando aceptó las
// recomendaciones 1 a 11 el 10/12/2026). Funciones PURAS: nombre del archivo,
// título de la hoja y estado del envío a partir de las versiones guardadas.
// Datos sintéticos.

const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" } as const;
const CRUZA_MES = { lunes: "2026-03-30", viernes: "2026-04-03" } as const;
const CRUZA_ANIO = { lunes: "2026-12-28", viernes: "2027-01-01" } as const;

describe("nombreArchivoPlanYProyeccion (pregunta 5: el formato del archivo real)", () => {
  it("semana dentro de un mes: días de dos dígitos, espacios, sin acentos", () => {
    expect(nombreArchivoPlanYProyeccion(SEMANA)).toBe("PLAN Y PROYECCION SEMANAL DEL 14 AL 18 DE DICIEMBRE DEL 2026.xlsx");
  });

  it("los días de un dígito llevan cero al frente", () => {
    expect(nombreArchivoPlanYProyeccion({ lunes: "2026-03-02", viernes: "2026-03-06" })).toBe(
      "PLAN Y PROYECCION SEMANAL DEL 02 AL 06 DE MARZO DEL 2026.xlsx",
    );
  });

  it("semana que cruza de mes: nombra los dos meses", () => {
    expect(nombreArchivoPlanYProyeccion(CRUZA_MES)).toBe("PLAN Y PROYECCION SEMANAL DEL 30 DE MARZO AL 03 DE ABRIL DEL 2026.xlsx");
  });

  it("semana que cruza de año: nombra los dos meses y los dos años", () => {
    expect(nombreArchivoPlanYProyeccion(CRUZA_ANIO)).toBe(
      "PLAN Y PROYECCION SEMANAL DEL 28 DE DICIEMBRE DEL 2026 AL 01 DE ENERO DEL 2027.xlsx",
    );
  });
});

describe("tituloPlaneacion (docs/FORMATOS_EXCEL.md §2)", () => {
  it("nombra los dos días con su mes y el año", () => {
    expect(tituloPlaneacion(SEMANA)).toBe("PLANEACIÓN SEMANAL DEL 14 DE DICIEMBRE AL 18 DE DICIEMBRE DEL 2026");
  });

  it("si cruza de año, nombra los dos años", () => {
    expect(tituloPlaneacion(CRUZA_ANIO)).toBe("PLANEACIÓN SEMANAL DEL 28 DE DICIEMBRE DEL 2026 AL 1 DE ENERO DEL 2027");
  });
});

// Versiones como las lee la app (VersionPlan / VersionProyeccion): solo importa
// id, número, estado y cuántos bloques o filas trae.
const plan = (id: string, numero: number, estado: "borrador" | "enviada", bloques = 1) => ({
  id,
  numero,
  estado,
  bloques: Array.from({ length: bloques }, (_, i) => ({ id: `${id}-b${i}` })),
});
const proyeccion = (id: string, numero: number, estado: "borrador" | "enviada", filas = 1) => ({
  id,
  numero,
  estado,
  filas: Array.from({ length: filas }, (_, i) => ({ id: `${id}-f${i}` })),
});

describe("estadoEnvioPlanYProyeccion", () => {
  it("sin versiones: no se puede enviar ni descargar, y dice que hay que capturar", () => {
    const e = estadoEnvioPlanYProyeccion({ plan: [], proyeccion: [] });
    expect(e).toMatchObject({ estado: "sin_capturar", puedeEnviar: false, puedeDescargar: false });
    expect(e.bloqueos).toEqual([MENSAJES_ENVIO_PLAN.planSinCapturar, MENSAJES_ENVIO_PLAN.proyeccionSinCapturar]);
  });

  it("sin proyección (pregunta 4): no se envía nada aunque el plan esté listo", () => {
    const e = estadoEnvioPlanYProyeccion({ plan: [plan("p1", 1, "borrador")], proyeccion: [] });
    expect(e.puedeEnviar).toBe(false);
    expect(e.bloqueos).toEqual([MENSAJES_ENVIO_PLAN.proyeccionSinCapturar]);
  });

  it("plan en borrador sin bloques (pregunta 4): no se envía", () => {
    const e = estadoEnvioPlanYProyeccion({ plan: [plan("p1", 1, "borrador", 0)], proyeccion: [proyeccion("q1", 1, "borrador")] });
    expect(e.puedeEnviar).toBe(false);
    expect(e.bloqueos).toEqual([MENSAJES_ENVIO_PLAN.planVacio]);
  });

  it("proyección en borrador sin filas (pregunta 4): sí se envía, con aviso", () => {
    const e = estadoEnvioPlanYProyeccion({ plan: [plan("p1", 1, "borrador")], proyeccion: [proyeccion("q1", 1, "borrador", 0)] });
    expect(e.puedeEnviar).toBe(true);
    expect(e.bloqueos).toEqual([]);
    expect(e.avisos).toContain(MENSAJES_ENVIO_PLAN.proyeccionVacia);
  });

  it("los dos en borrador (pregunta 1): un solo envío con las dos versiones; no se descarga todavía", () => {
    const e = estadoEnvioPlanYProyeccion({ plan: [plan("p1", 1, "borrador")], proyeccion: [proyeccion("q1", 1, "borrador")] });
    expect(e).toMatchObject({ estado: "falta_enviar", puedeEnviar: true, puedeDescargar: false });
    expect(e.porEnviar).toEqual({ plan: "p1", proyeccion: "q1" });
  });

  it("plan enviado y proyección en borrador: el envío solo lleva la proyección", () => {
    const e = estadoEnvioPlanYProyeccion({ plan: [plan("p1", 1, "enviada")], proyeccion: [proyeccion("q1", 1, "borrador")] });
    expect(e).toMatchObject({ estado: "falta_enviar", puedeEnviar: true, puedeDescargar: false });
    expect(e.porEnviar).toEqual({ plan: null, proyeccion: "q1" });
  });

  it("los dos enviados: listo, se descarga la última versión de cada uno y ya no hay envío", () => {
    const e = estadoEnvioPlanYProyeccion({
      plan: [plan("p1", 1, "enviada"), plan("p2", 2, "enviada")],
      proyeccion: [proyeccion("q1", 1, "enviada")],
    });
    expect(e).toMatchObject({ estado: "listo", puedeEnviar: false, puedeDescargar: true });
    expect(e.porEnviar).toEqual({ plan: null, proyeccion: null });
    expect(e.exportar).toEqual({ plan: "p2", proyeccion: "q1" });
    expect(e.avisos).toEqual([]);
  });

  it("enviado con un borrador más nuevo (pregunta 2): se descarga lo último ENVIADO, con aviso, y el borrador se puede enviar", () => {
    const e = estadoEnvioPlanYProyeccion({
      plan: [plan("p1", 1, "enviada"), plan("p2", 2, "borrador")],
      proyeccion: [proyeccion("q1", 1, "enviada")],
    });
    expect(e).toMatchObject({ estado: "falta_enviar", puedeEnviar: true, puedeDescargar: true });
    expect(e.exportar).toEqual({ plan: "p1", proyeccion: "q1" });
    expect(e.porEnviar).toEqual({ plan: "p2", proyeccion: null });
    expect(e.avisos).toContain(MENSAJES_ENVIO_PLAN.borradorMasNuevo);
  });

  it("no depende del orden en que llegan las versiones", () => {
    const e = estadoEnvioPlanYProyeccion({
      plan: [plan("p3", 3, "enviada"), plan("p1", 1, "enviada"), plan("p2", 2, "enviada")],
      proyeccion: [proyeccion("q2", 2, "enviada"), proyeccion("q1", 1, "enviada")],
    });
    expect(e.exportar).toEqual({ plan: "p3", proyeccion: "q2" });
  });

  it("los mensajes están en español claro: dicen qué falta y qué hacer", () => {
    for (const m of Object.values(MENSAJES_ENVIO_PLAN)) {
      expect(m.length).toBeGreaterThan(20);
      expect(m).toMatch(/[.]$/);
    }
  });
});
