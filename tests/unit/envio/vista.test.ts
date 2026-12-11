import { describe, expect, it } from "vitest";
import { MENSAJES_EXCEL } from "../../../src/aplicacion/excel/archivo";
import { envioDeLaSemana } from "../../../src/aplicacion/envio/envio";
import { MENSAJES_ENVIO_PLAN, estadoEnvioPlanYProyeccion } from "../../../src/aplicacion/envio/planYProyeccion";
import { elegirEjecutivo, estadoArchivos } from "../../../src/aplicacion/envio/vista";

const EJECUTIVA = { id: "e-1", nombre: "Ejecutiva Sintética", rol: "EJECUTIVO" as const };
const GERENTE = { id: "g-1", nombre: "Gerente Sintético", rol: "GERENTE" as const };
const VISIBLES = [
  { id: "e-1", nombre: "Ejecutiva Sintética" },
  { id: "g-1", nombre: "Gerente Sintético" },
];

describe("elegirEjecutivo: un ejecutivo por archivo (docs/FORMATOS_EXCEL.md)", () => {
  it("el ejecutivo siempre se revisa a sí mismo", () => {
    expect(elegirEjecutivo(EJECUTIVA, [], null)).toEqual({ ok: true, ejecutivo: { id: "e-1", nombre: "Ejecutiva Sintética" } });
    expect(elegirEjecutivo(EJECUTIVA, [], "e-1")).toEqual({ ok: true, ejecutivo: { id: "e-1", nombre: "Ejecutiva Sintética" } });
  });

  it("el ejecutivo no puede pedir a otro", () => {
    expect(elegirEjecutivo(EJECUTIVA, VISIBLES, "g-1")).toEqual({ ok: false, mensaje: MENSAJES_EXCEL.soloElPropio });
  });

  it("un superior debe elegir a alguien que vea", () => {
    expect(elegirEjecutivo(GERENTE, VISIBLES, null)).toEqual({ ok: false, mensaje: MENSAJES_EXCEL.eligeEjecutivo });
    expect(elegirEjecutivo(GERENTE, VISIBLES, "x-9")).toEqual({ ok: false, mensaje: MENSAJES_EXCEL.ejecutivoNoVisible });
    expect(elegirEjecutivo(GERENTE, VISIBLES, "e-1")).toEqual({ ok: true, ejecutivo: { id: "e-1", nombre: "Ejecutiva Sintética" } });
  });
});

describe("estadoArchivos (la insignia dice el estado; el texto, solo el detalle)", () => {
  const envio = envioDeLaSemana("2026-11-11");

  it("pipeline sin avisos: Listo; plan y proyección sin ejecutivo elegido: Pendiente", () => {
    expect(estadoArchivos(envio, { listo: true, total: 3, conAvisos: [] }, null)).toEqual([
      { clave: "pipeline", nombre: "PIPELINE_NOVIEMBRE.xlsx", estado: "listo", texto: "Listo" },
      { clave: "plan_y_proyeccion", nombre: "PLAN Y PROYECCION SEMANAL DEL 16 AL 20 DE NOVIEMBRE DEL 2026.xlsx", estado: "pendiente", texto: "Elige un ejecutivo para revisarlo." },
    ]);
  });

  it("plan y proyección según sus versiones: todo enviado Listo; con borradores, falta enviar; sin capturar, el primer motivo", () => {
    const revision = { listo: true, total: 3, conAvisos: [] };
    const v = (id: string, estado: "borrador" | "enviada") => ({ id, numero: 1, estado, bloques: [{}], filas: [{}] });
    const plan = (p: ReturnType<typeof v>[], q: ReturnType<typeof v>[]) => estadoArchivos(envio, revision, estadoEnvioPlanYProyeccion({ plan: p, proyeccion: q }))[1];
    expect(plan([v("p1", "enviada")], [v("q1", "enviada")])).toMatchObject({ estado: "listo", texto: "Listo" });
    expect(plan([v("p1", "borrador")], [v("q1", "enviada")])).toMatchObject({ estado: "pendiente", texto: MENSAJES_ENVIO_PLAN.faltaEnviar });
    expect(plan([], [])).toMatchObject({ estado: "pendiente", texto: MENSAJES_ENVIO_PLAN.planSinCapturar });
  });

  it("pipeline con avisos: dice cuántos prospectos revisar (singular y plural)", () => {
    const uno = { id: "01", nombre: "Prospecto Sintético 01", avisos: ["x"] };
    const dos = { id: "02", nombre: "Prospecto Sintético 02", avisos: ["y", "z"] };
    expect(estadoArchivos(envio, { listo: false, total: 5, conAvisos: [uno] })[0]).toMatchObject({
      estado: "con_avisos",
      texto: "1 prospecto por revisar",
    });
    expect(estadoArchivos(envio, { listo: false, total: 5, conAvisos: [uno, dos] })[0]).toMatchObject({
      estado: "con_avisos",
      texto: "2 prospectos por revisar",
    });
  });

  it("sin revisión (no se eligió ejecutivo): el pipeline queda Pendiente de revisar", () => {
    expect(estadoArchivos(envio, null)[0]).toMatchObject({ estado: "pendiente", texto: "Elige un ejecutivo para revisarlo." });
  });
});
