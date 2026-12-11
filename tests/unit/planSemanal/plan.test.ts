import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MENSAJES_PLAN,
  armarRejilla,
  bloquesParaVersionNueva,
  copiarSemanaAnterior,
  debeConfirmarCopia,
  elegirVersionParaCopiar,
  mensajeDeErrorPlan,
  validarBloque,
  type BloqueGuardado,
} from "../../../src/aplicacion/planSemanal/plan";

// Rebanada 2, «Plan semanal guardado» (plan: C:\dev\informes\rebanada2_plan_guardado.md;
// decisiones de Fernando del 10/12/2026). Funciones PURAS de la rejilla del plan:
// lunes a viernes de la semana del plan × las horas de la semilla; cada bloque va
// vacío (libre) o con ¿DÓNDE? y QUÉ, ambos de listas cerradas que llegan de la
// semilla. Datos sintéticos.

const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" } as const;
const LUGARES = ["SUCURSAL", "CAMPO", "COMIDA"];
const TAREAS = ["GESTION CARTERA", "CARTA INVITACION", "COMIDA", "LLAMADAS"];
const HORAS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"];
const ctx = { semana: SEMANA, lugares: LUGARES, tareas: TAREAS, horas: HORAS };
const valido = { fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" };

describe("validarBloque", () => {
  it("un bloque con ¿DÓNDE? y QUÉ de las listas es válido", () => {
    expect(validarBloque(valido, ctx)).toEqual({ ok: true, bloque: valido });
  });

  it("un bloque vacío (sin ¿DÓNDE? ni QUÉ) es válido: la celda queda libre", () => {
    expect(validarBloque({ ...valido, donde: "", que: "" }, ctx)).toEqual({
      ok: true,
      bloque: { fecha: "2026-12-15", hora: "09:00", donde: null, que: null },
    });
  });

  it("LLAMADAS es una tarea válida y COMIDA vale en las dos listas", () => {
    expect(validarBloque({ ...valido, que: "LLAMADAS" }, ctx).ok).toBe(true);
    expect(validarBloque({ ...valido, donde: "COMIDA", que: "COMIDA" }, ctx).ok).toBe(true);
  });

  it("lunes y viernes de la semana del plan, a la primera y a la última hora, son válidos", () => {
    expect(validarBloque({ ...valido, fecha: SEMANA.lunes, hora: "09:00" }, ctx).ok).toBe(true);
    expect(validarBloque({ ...valido, fecha: SEMANA.viernes, hora: "18:00" }, ctx).ok).toBe(true);
  });

  it.each([
    ["fecha vacía", { fecha: "" }, "fecha", MENSAJES_PLAN.fechaFalta],
    ["fecha inexistente", { fecha: "2026-02-30" }, "fecha", MENSAJES_PLAN.fechaInvalida],
    ["fecha en otro formato", { fecha: "15/12/2026" }, "fecha", MENSAJES_PLAN.fechaInvalida],
    ["sábado de la semana", { fecha: "2026-12-19" }, "fecha", MENSAJES_PLAN.fechaFueraDeSemana],
    ["viernes de la semana anterior", { fecha: "2026-12-11" }, "fecha", MENSAJES_PLAN.fechaFueraDeSemana],
    ["hora antes de las 9:00", { hora: "08:00" }, "hora", MENSAJES_PLAN.horaNoPermitida],
    ["hora después de las 18:00", { hora: "19:00" }, "hora", MENSAJES_PLAN.horaNoPermitida],
    ["media hora", { hora: "09:30" }, "hora", MENSAJES_PLAN.horaNoPermitida],
    ["¿DÓNDE? fuera de la lista", { donde: "OFICINA" }, "donde", MENSAJES_PLAN.dondeNoPermitido],
    ["QUÉ fuera de la lista (sin texto libre)", { que: "CITA CON PROSPECTO SINTÉTICO" }, "que", MENSAJES_PLAN.queNoPermitido],
    ["QUÉ en minúsculas (la lista es exacta)", { que: "llamadas" }, "que", MENSAJES_PLAN.queNoPermitido],
    ["¿DÓNDE? sin QUÉ", { que: "" }, "que", MENSAJES_PLAN.queFalta],
    ["QUÉ sin ¿DÓNDE?", { donde: "" }, "donde", MENSAJES_PLAN.dondeFalta],
  ])("rechaza %s con el mensaje de su campo", (_caso, cambio, campo, mensaje) => {
    const r = validarBloque({ ...valido, ...cambio }, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores).toEqual({ [campo]: mensaje });
    expect(r.mensaje).toBe(MENSAJES_PLAN.revisaCampos);
  });

  it("junta los errores de todos los campos en una sola respuesta", () => {
    const r = validarBloque({ fecha: "2026-12-19", hora: "08:00", donde: "OFICINA", que: "OTRA" }, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errores).sort()).toEqual(["donde", "fecha", "hora", "que"]);
  });

  it("las listas y las horas salen del contexto (de la semilla), no del código", () => {
    const otro = { ...ctx, lugares: ["CAMPO"], tareas: ["LLAMADAS"], horas: ["10:00"] };
    expect(validarBloque({ fecha: "2026-12-15", hora: "10:00", donde: "CAMPO", que: "LLAMADAS" }, otro).ok).toBe(true);
    expect(validarBloque(valido, otro).ok).toBe(false);
  });

  it.each([
    ["no es un objeto", "texto"],
    ["nulo", null],
    ["con un ejecutivo_id (no se escribe a nombre de otro)", { ...valido, ejecutivo_id: "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f" }],
    ["con «listo» (fuera por ahora)", { ...valido, listo: true }],
    ["sin un campo", { fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL" }],
    ["con un campo que no es texto", { ...valido, hora: 9 }],
  ])("rechaza la forma %s", (_caso, entrada) => {
    const r = validarBloque(entrada, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.mensaje).toBe(MENSAJES_PLAN.formaInvalida);
  });
});

const bloque = (id: string, fecha: string, hora: string, donde: string, que: string): BloqueGuardado => ({ id, fecha, hora, donde, que });

describe("armarRejilla (prueba de oro)", () => {
  const bloques = [
    bloque("b1", "2026-12-14", "09:00", "SUCURSAL", "GESTION CARTERA"),
    bloque("b2", "2026-12-18", "18:00", "CAMPO", "CARTA INVITACION"),
    bloque("b3", "2026-12-16", "13:00", "COMIDA", "COMIDA"),
  ];
  const r = armarRejilla(SEMANA, HORAS, bloques);

  it("los días son de lunes a viernes de la semana del plan, con su etiqueta", () => {
    expect(r.dias).toEqual([
      { fecha: "2026-12-14", etiqueta: "LUN" },
      { fecha: "2026-12-15", etiqueta: "MAR" },
      { fecha: "2026-12-16", etiqueta: "MIÉ" },
      { fecha: "2026-12-17", etiqueta: "JUE" },
      { fecha: "2026-12-18", etiqueta: "VIE" },
    ]);
  });

  it("una fila por hora de la semilla y una celda por día: 10 × 5 = 50 celdas", () => {
    expect(r.filas.map((f) => f.hora)).toEqual(HORAS);
    expect(r.filas.every((f) => f.celdas.length === 5)).toBe(true);
  });

  it("cada bloque guardado cae en su celda; las demás quedan vacías", () => {
    expect(r.filas[0].celdas[0]).toEqual({ fecha: "2026-12-14", hora: "09:00", id: "b1", donde: "SUCURSAL", que: "GESTION CARTERA" });
    expect(r.filas[9].celdas[4]).toEqual({ fecha: "2026-12-18", hora: "18:00", id: "b2", donde: "CAMPO", que: "CARTA INVITACION" });
    expect(r.filas[4].celdas[2]).toMatchObject({ id: "b3", donde: "COMIDA", que: "COMIDA" });
    expect(r.filas[0].celdas[1]).toEqual({ fecha: "2026-12-15", hora: "09:00", id: null, donde: null, que: null });
    const llenas = r.filas.flatMap((f) => f.celdas).filter((c) => c.id !== null);
    expect(llenas).toHaveLength(3);
  });

  it("sin bloques: 50 celdas vacías", () => {
    const vacia = armarRejilla(SEMANA, HORAS, []);
    expect(vacia.filas.flatMap((f) => f.celdas).every((c) => c.id === null && c.donde === null && c.que === null)).toBe(true);
  });

  it("un bloque fuera de la semana o de las horas no se pierde en silencio: se reporta aparte", () => {
    const fuera = armarRejilla(SEMANA, HORAS, [bloque("x", "2026-12-14", "08:00", "SUCURSAL", "LLAMADAS")]);
    expect(fuera.fueraDeRejilla.map((b) => b.id)).toEqual(["x"]);
  });
});

describe("bloquesParaVersionNueva: la versión nueva copia los bloques de la enviada", () => {
  it("copia fecha, hora, ¿DÓNDE? y QUÉ; sin id", () => {
    expect(bloquesParaVersionNueva([bloque("b1", "2026-12-15", "10:00", "CAMPO", "LLAMADAS")])).toEqual([
      { fecha: "2026-12-15", hora: "10:00", donde: "CAMPO", que: "LLAMADAS" },
    ]);
  });
});

describe("copiarSemanaAnterior (decisión de Fernando: última enviada, o la última que exista)", () => {
  const anteriores = [
    bloque("a1", "2026-12-07", "09:00", "SUCURSAL", "GESTION CARTERA"),
    bloque("a2", "2026-12-11", "18:00", "CAMPO", "CARTA INVITACION"),
  ];

  it("mueve cada fecha 7 días, a la semana del plan", () => {
    expect(copiarSemanaAnterior(anteriores, ctx)).toEqual({
      bloques: [
        { fecha: "2026-12-14", hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
        { fecha: "2026-12-18", hora: "18:00", donde: "CAMPO", que: "CARTA INVITACION" },
      ],
      omitidos: 0,
    });
  });

  it("se salta (y cuenta) los bloques que ya no caben: un valor que salió de la lista o una hora que ya no existe", () => {
    const r = copiarSemanaAnterior(
      [...anteriores, bloque("a3", "2026-12-08", "10:00", "OFICINA", "LLAMADAS"), bloque("a4", "2026-12-08", "08:00", "CAMPO", "LLAMADAS")],
      ctx,
    );
    expect(r.bloques).toHaveLength(2);
    expect(r.omitidos).toBe(2);
  });

  it("elige la última versión ENVIADA; si no hay, la última que exista; si no hay ninguna, nada", () => {
    expect(
      elegirVersionParaCopiar([
        { id: "v1", numero: 1, estado: "enviada" },
        { id: "v2", numero: 2, estado: "enviada" },
        { id: "v3", numero: 3, estado: "borrador" },
      ])?.id,
    ).toBe("v2");
    expect(elegirVersionParaCopiar([{ id: "v1", numero: 1, estado: "borrador" }])?.id).toBe("v1");
    expect(elegirVersionParaCopiar([])).toBeNull();
  });

  it("pide confirmación solo si el borrador ya tiene bloques", () => {
    expect(debeConfirmarCopia([])).toBe(false);
    expect(debeConfirmarCopia([bloque("b1", "2026-12-15", "09:00", "SUCURSAL", "LLAMADAS")])).toBe(true);
  });
});

describe("mensajeDeErrorPlan: nunca el error crudo de la base", () => {
  it("versión enviada (el disparador de congelado) → mensaje propio", () => {
    expect(mensajeDeErrorPlan({ code: "23514", message: "plan_version_enviada: esta versión ya se envió." })).toBe(MENSAJES_PLAN.versionEnviada);
  });

  it.each([
    ["permiso denegado", { code: "42501", message: "permission denied for table plan_bloques" }],
    ["otro check", { code: "23514", message: 'new row violates check constraint "plan_bloques_hora"' }],
    ["bloque repetido", { code: "23505", message: "duplicate key value" }],
    ["sin código", { message: "algo raro" }],
  ])("%s → mensaje genérico, sin el texto de la base", (_caso, error) => {
    const m = mensajeDeErrorPlan(error);
    expect(m).toBe(MENSAJES_PLAN.errorBase);
    expect(m).not.toContain(error.message);
  });
});

describe("mensajes en español claro (regla 9)", () => {
  it("cada mensaje es una oración no vacía que termina en punto", () => {
    for (const texto of Object.values(MENSAJES_PLAN)) {
      expect(typeof texto).toBe("string");
      expect((texto as string).length).toBeGreaterThan(10);
      expect(texto as string).toMatch(/\.$/);
    }
  });
});

describe("regla 4: ninguna lista ni hora del plan en el código", () => {
  it("plan.ts no trae los lugares, las tareas ni las horas", () => {
    const fuente = readFileSync(path.join(process.cwd(), "src", "aplicacion", "planSemanal", "plan.ts"), "utf8");
    for (const literal of ["SUCURSAL", "CAMPO", "GESTION CARTERA", "CARTA INVITACION", "LLAMADAS", "09:00", "18:00"]) {
      expect(fuente, literal).not.toContain(literal);
    }
  });
});
