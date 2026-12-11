import { describe, expect, it } from "vitest";
import { resumenInicio } from "../../../src/aplicacion/inicio/resumen";
import type { ProspectoFila } from "../../../src/aplicacion/pipeline/filtros";

/*
 * Hoy: miércoles 18 de noviembre de 2026; su viernes es el 20 de noviembre.
 * Todo sintético.
 */
const HOY = "2026-11-18";
const YO = "u-yo";
const OTRO = "u-otro";

const p = (id: string, datos: Partial<ProspectoFila>): ProspectoFila => ({
  id,
  ejecutivoId: YO,
  ejecutivo: "Ejecutiva Sintética",
  nombre: `Prospecto Sintético ${id}`,
  contacto: `55000000${id}`,
  comentarios: "",
  estatus: "INTERESADO",
  seguimiento: null,
  archivadoEn: null,
  ...datos,
});

const resumen = (activos: ProspectoFila[]) => resumenInicio({ activos, usuarioId: YO, hoy: HOY, diasAvisoSeguimiento: 60 });

describe("resumenInicio: pipeline por estatus", () => {
  it("cuenta todos los activos que el usuario ve (también los de su equipo), con el estatus como se escribe en pantalla", () => {
    const r = resumen([
      p("01", { estatus: "INTERESADO" }),
      p("02", { estatus: "INTERESADO", ejecutivoId: OTRO }),
      p("03", { estatus: "INTERMITENTE" }),
      p("04", { estatus: "NO_INTERESADO" }),
    ]);
    expect(r.conteos).toEqual({ INTERESADO: 2, INTERMITENTE: 1, "NO INTERESADO": 1 });
  });

  it("sin prospectos: ceros", () => {
    expect(resumen([]).conteos).toEqual({ INTERESADO: 0, INTERMITENTE: 0, "NO INTERESADO": 0 });
  });
});

describe("resumenInicio: seguimientos de hoy", () => {
  it("solo los propios con seguimiento hoy, por nombre, con su comentario como nota", () => {
    const r = resumen([
      p("03", { nombre: "Prospecto Sintético Zeta", seguimiento: HOY, comentarios: "Llamar por la tarde." }),
      p("04", { nombre: "Prospecto Sintético Alfa", seguimiento: HOY, estatus: "INTERMITENTE" }),
      p("05", { seguimiento: "2026-11-17" }), // ayer: vencido, no es de hoy
      p("06", { seguimiento: "2026-11-19" }), // mañana
      p("07", { seguimiento: HOY, ejecutivoId: OTRO }), // de otra persona del equipo
    ]);
    expect(r.seguimientos.filas).toEqual([
      { id: "04", nombre: "Prospecto Sintético Alfa", estatus: "INTERMITENTE", nota: "Sin comentarios." },
      { id: "03", nombre: "Prospecto Sintético Zeta", estatus: "INTERESADO", nota: "Llamar por la tarde." },
    ]);
  });

  it("vencidos: propios, con fecha anterior a hoy, solo INTERESADO o INTERMITENTE", () => {
    const r = resumen([
      p("01", { seguimiento: "2026-11-17", estatus: "INTERESADO" }), // cuenta
      p("02", { seguimiento: "2025-03-01", estatus: "INTERMITENTE" }), // cuenta (también de otro año)
      p("03", { seguimiento: "2026-11-10", estatus: "NO_INTERESADO" }), // no cuenta: NO INTERESADO
      p("04", { seguimiento: "2026-11-17", estatus: "INTERESADO", ejecutivoId: OTRO }), // no cuenta: de otra persona
      p("05", { seguimiento: HOY }), // no cuenta: es de hoy
      p("06", { seguimiento: null }), // no cuenta: sin fecha
    ]);
    expect(r.seguimientos.vencidos).toBe(2);
    expect(r.seguimientos.filas.map((f) => f.id)).toEqual(["05"]);
  });

  it("sin vencidos: 0", () => {
    expect(resumen([p("01", { seguimiento: HOY })]).seguimientos.vencidos).toBe(0);
  });
});

describe("resumenInicio: envío del viernes", () => {
  it("fecha del viernes y el pipeline propio Listo si no tiene avisos; plan y proyección pendiente si no hay versiones", () => {
    const r = resumen([p("01", { seguimiento: HOY }), p("02", { ejecutivoId: OTRO, seguimiento: "2025-01-15" })]);
    expect(r.envio).toEqual({
      fecha: "Viernes 20 de noviembre de 2026",
      archivos: [
        { nombre: "PIPELINE_NOVIEMBRE.xlsx", estado: "listo" },
        { nombre: "PLAN Y PROYECCION SEMANAL DEL 23 AL 27 DE NOVIEMBRE DEL 2026.xlsx", estado: "pendiente" },
      ],
    });
  });

  it("con avisos en el pipeline propio: con_avisos, nunca pendiente (pendiente es solo de plan y proyección)", () => {
    const r = resumen([p("01", { seguimiento: "2025-01-15" })]);
    expect(r.envio.archivos[0]).toEqual({ nombre: "PIPELINE_NOVIEMBRE.xlsx", estado: "con_avisos" });
  });

  it("sin prospectos propios, el pipeline propio está listo", () => {
    expect(resumen([]).envio.archivos[0].estado).toBe("listo");
  });
});
