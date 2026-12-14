import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Rebanada 4, tramo 2 (pruebas 7 y 8 del plan): el gerente y el director
// escriben la semana de un ejecutivo de su equipo desde las acciones del
// servidor (src/app/(app)/plan-semanal/acciones.ts).
//   - El ejecutivo va como argumento aparte (ejecutivoId), nunca dentro de la
//     fila o el bloque; si no viene, todo sigue igual que hoy (7h).
//   - La acción revisa que esté en su equipo (listarEquipoEditable) antes de
//     escribir; la base vuelve a revisar (tramo 1).
//   - El envío no cambia: solo el dueño envía (7i).
// Decisiones del 14/12/2026: P1 (mensaje aparte cuando el inversionista no es
// del ejecutivo), P2 (un 42501 al escribir para otra persona se dice como
// «fuera del equipo»).
// Cliente de Supabase simulado: guarda cada consulta y responde con un mundo
// de datos sintéticos.

interface Consulta {
  tabla: string;
  operacion: "select" | "insert" | "update" | "delete" | "rpc" | null;
  columnas: string | null;
  filtros: Record<string, unknown>;
  carga: unknown;
  una: boolean;
}
type Respuesta = { data: unknown; error: unknown };

const estado = vi.hoisted(() => ({
  host: "localhost:3000" as string | null,
  usuario: null as null | Record<string, unknown>,
  llamadasBase: 0,
  consultas: [] as Consulta[],
  responder: (_c: Consulta): Respuesta => ({ data: null, error: null }),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(estado.host === null ? {} : { host: estado.host }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("server-only", () => ({}));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => estado.usuario }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => {
    estado.llamadasBase += 1;
    return clienteSimulado();
  },
}));

import {
  borrarFilaProyeccion,
  copiarSemanaAnterior,
  crearFilaProyeccion,
  crearVersionNueva,
  crearVersionNuevaPlan,
  editarFilaProyeccion,
  enviarPlanYProyeccion,
  guardarBloque,
} from "../../../src/app/(app)/plan-semanal/acciones";
import { MENSAJES_PLAN, mensajeDeErrorPlan } from "../../../src/aplicacion/planSemanal/plan";
import { MENSAJES_PROYECCION, mensajeDeErrorProyeccion } from "../../../src/aplicacion/planSemanal/proyeccion";

// ---------------------------------------------------------------------------
// Cliente simulado
// ---------------------------------------------------------------------------

function clienteSimulado() {
  const consulta = (tabla: string, operacion: Consulta["operacion"] = null, carga: unknown = null) => {
    const c: Consulta = { tabla, operacion, columnas: null, filtros: {}, carga, una: false };
    const q = {
      select(columnas?: string) {
        if (c.operacion === null) {
          c.operacion = "select";
          c.columnas = columnas ?? "*";
        }
        return q;
      },
      insert(v: unknown) {
        c.operacion = "insert";
        c.carga = v;
        return q;
      },
      update(v: unknown) {
        c.operacion = "update";
        c.carga = v;
        return q;
      },
      delete() {
        c.operacion = "delete";
        return q;
      },
      eq(col: string, v: unknown) {
        c.filtros[col] = v;
        return q;
      },
      neq(col: string, v: unknown) {
        c.filtros[`!${col}`] = v;
        return q;
      },
      is(col: string, v: unknown) {
        c.filtros[`is ${col}`] = v;
        return q;
      },
      in(col: string, v: unknown) {
        c.filtros[`in ${col}`] = v;
        return q;
      },
      order() {
        return q;
      },
      limit() {
        return q;
      },
      single() {
        c.una = true;
        return q;
      },
      maybeSingle() {
        c.una = true;
        return q;
      },
      then<T>(resolver: (r: Respuesta) => T, rechazar?: (e: unknown) => unknown) {
        estado.consultas.push(c);
        const r = estado.responder(c);
        const data = c.una && Array.isArray(r.data) ? (r.data[0] ?? null) : r.data;
        return Promise.resolve({ data, error: r.error }).then(resolver, rechazar);
      },
    };
    return q;
  };
  return {
    from: (tabla: string) => consulta(tabla),
    rpc: (funcion: string, args: unknown) => consulta(funcion, "rpc", args),
  };
}

// ---------------------------------------------------------------------------
// Mundo sintético
// ---------------------------------------------------------------------------

const ORG_A = "0a000000-0000-4000-8000-00000000000a";
const ORG_B = "0b000000-0000-4000-8000-00000000000b";
const D1 = "d1000000-0000-4000-8000-000000000001";
const G = "a1000000-0000-4000-8000-000000000001"; // gerente que edita
const G2 = "a2000000-0000-4000-8000-000000000002"; // otro gerente
const GG = "a3000000-0000-4000-8000-000000000003"; // gerente bajo G (no es ejecutivo)
const E = "e1000000-0000-4000-8000-000000000001"; // ejecutivo de G
const F = "e2000000-0000-4000-8000-000000000002"; // ejecutivo de G2 (otra cadena)
const H = "e3000000-0000-4000-8000-000000000003"; // ejecutivo de G, inactivo
const X = "e4000000-0000-4000-8000-000000000004"; // ejecutivo de otra organización

const PE = "b1000000-0000-4000-8000-000000000001"; // prospecto de E
const PG = "b2000000-0000-4000-8000-000000000002"; // prospecto de G
const FILA_E = "c1000000-0000-4000-8000-000000000001";
const FILA_AJENA = "c9000000-0000-4000-8000-000000000009";
const NUEVA = "f0000000-0000-4000-8000-00000000000f";
const VERSION_PROY = "f1000000-0000-4000-8000-000000000001";
const VERSION_PLAN = "f2000000-0000-4000-8000-000000000002";

// Jueves 10/12/2026: la semana del plan es la del lunes 14; la anterior, la del 7.
const LUNES = "2026-12-14";
const LUNES_ANTERIOR = "2026-12-07";
const valida = { prospectoId: PE, fecha: "2026-12-15", cantidad: "150000.50", cierre: "40" };
const valido = { fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" };

const usuarioSesion = (id: string, rol: string) => ({
  id,
  authId: `auth-${id}`,
  nombre: `Usuario ${id.slice(0, 2)}`,
  rol,
  sucursal: { id: "s-1", nombre: "Sucursal Sintética" },
  sistemas: false,
});
const GERENTE = usuarioSesion(G, "GERENTE");
const EJECUTIVO = usuarioSesion(E, "EJECUTIVO");

const fila = (id: string, rol: string, jefe: string | null, org = ORG_A, activo = true) => ({
  id,
  nombre: `Persona ${id.slice(0, 2)}`,
  rol,
  activo,
  jefe_id: jefe,
  sistemas: false,
  sucursal: { organizacion_id: org },
});

// Lo que RLS dejaría ver a un gerente con la bandera Sistemas (más de lo que puede editar).
const USUARIOS = [
  fila(D1, "DIRECTOR_REGIONAL", null),
  fila(G, "GERENTE", D1),
  fila(G2, "GERENTE", D1),
  fila(GG, "GERENTE", G),
  fila(E, "EJECUTIVO", G),
  fila(F, "EJECUTIVO", G2),
  fila(H, "EJECUTIVO", G, ORG_A, false),
  fila(X, "EJECUTIVO", null, ORG_B),
];

interface VersionMundo {
  id: string;
  ejecutivo: string;
  semana: string;
  numero: number;
  estado: "borrador" | "enviada";
  filas?: { id: string; prospecto_id: string; fecha: string; cantidad: string; cierre: number }[];
  bloques?: { id: string; fecha: string; hora: string; donde: string; que: string }[];
}

interface Mundo {
  prospectos: { id: string; nombre: string; ejecutivo_id: string }[];
  proyecciones: VersionMundo[];
  planes: VersionMundo[];
  /** Dueño de cada fila de proyección visible (para editar). */
  filas: Record<string, string>;
  /** Error a devolver por "tabla:operación". */
  errores: Record<string, { code: string; message: string }>;
}

let mundo: Mundo;

function responder(c: Consulta): Respuesta {
  const error = mundo.errores[`${c.tabla}:${c.operacion}`];
  if (error) return { data: null, error };
  const f = c.filtros;
  const deQuien = (v: VersionMundo) =>
    (f.ejecutivo_id === undefined || v.ejecutivo === f.ejecutivo_id) && (f.semana === undefined || v.semana === f.semana);

  if (c.operacion === "rpc") return { data: null, error: null };
  if (c.operacion === "select") {
    switch (c.tabla) {
      case "usuarios":
        return { data: USUARIOS, error: null };
      case "prospectos":
        return {
          data: mundo.prospectos.filter((p) => f.ejecutivo_id === undefined || p.ejecutivo_id === f.ejecutivo_id).map(({ id, nombre }) => ({ id, nombre })),
          error: null,
        };
      case "proyeccion_versiones":
        return {
          data: mundo.proyecciones.filter(deQuien).map((v) => ({
            id: v.id,
            numero: v.numero,
            estado: v.estado,
            enviada_en: v.estado === "enviada" ? "2026-12-11T20:00:00Z" : null,
            ejecutivo_id: v.ejecutivo,
            filas: (v.filas ?? []).map((x) => ({ ...x, prospecto: { nombre: "Prospecto Sintético", archivado_en: null } })),
          })),
          error: null,
        };
      case "plan_versiones":
        return {
          data: mundo.planes.filter(deQuien).map((v) => ({
            id: v.id,
            numero: v.numero,
            estado: v.estado,
            enviada_en: v.estado === "enviada" ? "2026-12-11T20:00:00Z" : null,
            ejecutivo_id: v.ejecutivo,
            bloques: v.bloques ?? [],
          })),
          error: null,
        };
      case "proyeccion_filas": {
        const id = String(f.id ?? "");
        const dueno = mundo.filas[id];
        if (!dueno) return { data: [], error: null };
        const version = { ejecutivo_id: dueno };
        return { data: [{ id, version_id: VERSION_PROY, version, proyeccion_versiones: version }], error: null };
      }
      default:
        return { data: [], error: null };
    }
  }
  if (c.operacion === "insert") {
    if (c.tabla === "proyeccion_versiones" || c.tabla === "plan_versiones") return { data: [{ id: NUEVA }], error: null };
    return { data: null, error: null };
  }
  if (c.operacion === "update" || c.operacion === "delete") {
    const id = f.id === undefined ? null : String(f.id);
    if (c.tabla === "proyeccion_filas" && id !== null && !mundo.filas[id]) return { data: [], error: null };
    return { data: id === null ? [] : [{ id }], error: null };
  }
  return { data: null, error: null };
}

const escrituras = () => estado.consultas.filter((c) => c.operacion === "insert" || c.operacion === "update" || c.operacion === "delete");
const de = (tabla: string, operacion: Consulta["operacion"]) => estado.consultas.filter((c) => c.tabla === tabla && c.operacion === operacion);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
});
afterAll(() => vi.useRealTimers());

beforeEach(() => {
  estado.host = "localhost:3000";
  estado.usuario = GERENTE;
  estado.llamadasBase = 0;
  estado.consultas = [];
  estado.responder = responder;
  mundo = {
    prospectos: [
      { id: PE, nombre: "Prospecto de E", ejecutivo_id: E },
      { id: PG, nombre: "Prospecto de G", ejecutivo_id: G },
    ],
    proyecciones: [],
    planes: [],
    filas: { [FILA_E]: E },
    errores: {},
  };
});

// Las 5 acciones que reciben ejecutivoId. Se llaman con un argumento de más
// que hoy no existe: por eso el `as never`.
type Llamada = (ejecutivoId: unknown) => Promise<{ ok: boolean; mensaje?: string }>;
const ACCIONES: Record<string, { llamar: Llamada; mensajes: { fueraDelEquipo: string; formaInvalida: string } }> = {
  crearFilaProyeccion: {
    llamar: (id) => (crearFilaProyeccion as (...a: unknown[]) => ReturnType<Llamada>)(valida, id),
    mensajes: MENSAJES_PROYECCION as never,
  },
  crearVersionNueva: {
    llamar: (id) => (crearVersionNueva as (...a: unknown[]) => ReturnType<Llamada>)(id),
    mensajes: MENSAJES_PROYECCION as never,
  },
  guardarBloque: {
    llamar: (id) => (guardarBloque as (...a: unknown[]) => ReturnType<Llamada>)(valido, id),
    mensajes: MENSAJES_PLAN as never,
  },
  copiarSemanaAnterior: {
    llamar: (id) => (copiarSemanaAnterior as (...a: unknown[]) => ReturnType<Llamada>)(false, id),
    mensajes: MENSAJES_PLAN as never,
  },
  crearVersionNuevaPlan: {
    llamar: (id) => (crearVersionNuevaPlan as (...a: unknown[]) => ReturnType<Llamada>)(id),
    mensajes: MENSAJES_PLAN as never,
  },
};
const conEjecutivo = <F extends (...a: never[]) => unknown>(f: F) => f as unknown as (...a: unknown[]) => ReturnType<F>;

// ---------------------------------------------------------------------------

describe("mensajes nuevos (P1, P2 y carrera de borradores)", () => {
  it("existen con el texto acordado", () => {
    const proy = MENSAJES_PROYECCION as Record<string, string>;
    const plan = MENSAJES_PLAN as Record<string, string>;
    expect(proy.fueraDelEquipo).toBe("Ese ejecutivo no está en tu equipo. Elige a alguien de la lista.");
    expect(plan.fueraDelEquipo).toBe("Ese ejecutivo no está en tu equipo. Elige a alguien de la lista.");
    expect(proy.prospectoNoElegibleEquipo).toBe(
      "Ese inversionista no está entre los prospectos activos del pipeline de este ejecutivo; elige uno de la lista.",
    );
    expect(proy.borradorEnCurso).toBe("Alguien más acaba de empezar esta proyección. Recarga la página para ver el borrador.");
    expect(plan.borradorEnCurso).toBe("Alguien más acaba de empezar este plan. Recarga la página para ver el borrador.");
  });
});

describe.each(Object.entries(ACCIONES))("7a: %s con un ejecutivoId que no es un UUID", (_nombre, { llamar, mensajes }) => {
  it.each([["texto", "no-es-uuid"], ["número", 123], ["objeto", { id: E }]])(
    "con un %s responde forma inválida sin tocar la base",
    async (_tipo, valor) => {
      expect(await llamar(valor)).toMatchObject({ ok: false, mensaje: mensajes.formaInvalida });
      expect(estado.llamadasBase).toBe(0);
    },
  );
});

describe.each(Object.entries(ACCIONES))("7b: %s del gerente para alguien fuera de su equipo", (_nombre, { llamar, mensajes }) => {
  it.each([
    ["un ejecutivo de otra cadena", F],
    ["un gerente que le reporta", GG],
    ["un ejecutivo inactivo", H],
    ["un ejecutivo de otra organización (visible por la bandera Sistemas)", X],
    ["alguien que no existe", "e9000000-0000-4000-8000-000000000099"],
  ])("con %s responde «fuera del equipo» y no escribe nada", async (_caso, id) => {
    expect(await llamar(id)).toMatchObject({ ok: false, mensaje: mensajes.fueraDelEquipo });
    expect(escrituras()).toEqual([]);
  });
});

describe("7c: crearFilaProyeccion del gerente para su ejecutivo", () => {
  it("sin versión: crea la versión del ejecutivo (manda su ejecutivo_id) y agrega la fila", async () => {
    expect(await conEjecutivo(crearFilaProyeccion)(valida, E)).toEqual({ ok: true });
    const [version] = de("proyeccion_versiones", "insert");
    expect(version.carga).toEqual({ semana: LUNES, numero: 1, ejecutivo_id: E });
    expect(de("proyeccion_versiones", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
    expect(de("prospectos", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
    const [nueva] = de("proyeccion_filas", "insert");
    expect(nueva.carga).toMatchObject({ version_id: NUEVA, prospecto_id: PE });
  });

  it("con borrador del ejecutivo: agrega la fila a ese borrador, sin crear versión", async () => {
    mundo.proyecciones.push({ id: VERSION_PROY, ejecutivo: E, semana: LUNES, numero: 1, estado: "borrador" });
    expect(await conEjecutivo(crearFilaProyeccion)(valida, E)).toEqual({ ok: true });
    expect(de("proyeccion_versiones", "insert")).toEqual([]);
    expect(de("proyeccion_filas", "insert")[0].carga).toMatchObject({ version_id: VERSION_PROY });
  });

  it("si la última versión del ejecutivo ya se envió, no escribe (congelado)", async () => {
    mundo.proyecciones.push({ id: VERSION_PROY, ejecutivo: E, semana: LUNES, numero: 1, estado: "enviada" });
    expect(await conEjecutivo(crearFilaProyeccion)(valida, E)).toMatchObject({ ok: false, mensaje: MENSAJES_PROYECCION.versionEnviada });
    expect(escrituras()).toEqual([]);
  });

  it("P1: con un prospecto que no es del ejecutivo, el mensaje habla del pipeline del ejecutivo", async () => {
    const r = await conEjecutivo(crearFilaProyeccion)({ ...valida, prospectoId: PG }, E);
    expect(r).toMatchObject({
      ok: false,
      errores: { prospectoId: (MENSAJES_PROYECCION as Record<string, string>).prospectoNoElegibleEquipo },
    });
    expect(escrituras()).toEqual([]);
  });
});

describe("7d: las demás acciones del gerente escriben en la versión del ejecutivo", () => {
  it("guardarBloque sin versión: crea el plan del ejecutivo (manda su ejecutivo_id) y agrega el bloque", async () => {
    expect(await conEjecutivo(guardarBloque)(valido, E)).toEqual({ ok: true });
    expect(de("plan_versiones", "insert")[0].carga).toEqual({ semana: LUNES, ejecutivo_id: E });
    expect(de("plan_versiones", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
    expect(de("plan_bloques", "insert")[0].carga).toMatchObject({ version_id: NUEVA, fecha: "2026-12-15", hora: "09:00" });
  });

  it("guardarBloque con un bloque ya guardado en el borrador del ejecutivo: lo cambia", async () => {
    mundo.planes.push({
      id: VERSION_PLAN,
      ejecutivo: E,
      semana: LUNES,
      numero: 1,
      estado: "borrador",
      bloques: [{ id: "b-1", fecha: "2026-12-15", hora: "09:00:00", donde: "CAMPO", que: "COMIDA" }],
    });
    expect(await conEjecutivo(guardarBloque)(valido, E)).toEqual({ ok: true });
    const [cambio] = de("plan_bloques", "update");
    expect(cambio.filtros.id).toBe("b-1");
    expect(de("plan_versiones", "insert")).toEqual([]);
  });

  it("crearVersionNueva: con la última del ejecutivo enviada, crea la siguiente a su nombre y copia sus filas", async () => {
    mundo.proyecciones.push({
      id: VERSION_PROY,
      ejecutivo: E,
      semana: LUNES,
      numero: 1,
      estado: "enviada",
      filas: [{ id: FILA_E, prospecto_id: PE, fecha: "2026-12-15", cantidad: "1000.00", cierre: 40 }],
    });
    expect(await conEjecutivo(crearVersionNueva)(E)).toEqual({ ok: true });
    expect(de("proyeccion_versiones", "insert")[0].carga).toEqual({ semana: LUNES, numero: 2, ejecutivo_id: E });
    expect(de("proyeccion_filas", "insert")[0].carga).toEqual([
      { version_id: NUEVA, prospecto_id: PE, fecha: "2026-12-15", cantidad: "1000.00", cierre: 40 },
    ]);
  });

  it("crearVersionNuevaPlan: con la última del ejecutivo enviada, crea la siguiente a su nombre y copia sus bloques", async () => {
    mundo.planes.push({
      id: VERSION_PLAN,
      ejecutivo: E,
      semana: LUNES,
      numero: 1,
      estado: "enviada",
      bloques: [{ id: "b-1", fecha: "2026-12-15", hora: "09:00:00", donde: "SUCURSAL", que: "LLAMADAS" }],
    });
    expect(await conEjecutivo(crearVersionNuevaPlan)(E)).toEqual({ ok: true });
    expect(de("plan_versiones", "insert")[0].carga).toEqual({ semana: LUNES, ejecutivo_id: E });
    expect(de("plan_bloques", "insert")[0].carga).toEqual([
      { version_id: NUEVA, fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" },
    ]);
  });
});

describe("7e: copiarSemanaAnterior del gerente sobre el borrador del ejecutivo", () => {
  beforeEach(() => {
    mundo.planes.push(
      {
        id: "f3000000-0000-4000-8000-000000000003",
        ejecutivo: E,
        semana: LUNES_ANTERIOR,
        numero: 1,
        estado: "enviada",
        bloques: [{ id: "b-ant", fecha: "2026-12-08", hora: "10:00:00", donde: "CAMPO", que: "LLAMADAS" }],
      },
      {
        id: VERSION_PLAN,
        ejecutivo: E,
        semana: LUNES,
        numero: 1,
        estado: "borrador",
        bloques: [{ id: "b-hoy", fecha: "2026-12-15", hora: "09:00:00", donde: "SUCURSAL", que: "LLAMADAS" }],
      },
    );
  });

  it("sin confirmar: pide confirmación porque el borrador del ejecutivo tiene bloques, y no borra nada", async () => {
    expect(await conEjecutivo(copiarSemanaAnterior)(false, E)).toMatchObject({ ok: false, confirmar: true });
    expect(escrituras()).toEqual([]);
    expect(de("plan_versiones", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
  });

  it("confirmado: reemplaza los bloques del borrador del ejecutivo con los de su semana anterior", async () => {
    expect(await conEjecutivo(copiarSemanaAnterior)(true, E)).toEqual({ ok: true, omitidos: 0 });
    expect(de("plan_bloques", "delete")[0].filtros.version_id).toBe(VERSION_PLAN);
    expect(de("plan_bloques", "insert")[0].carga).toEqual([
      { version_id: VERSION_PLAN, fecha: "2026-12-15", hora: "10:00", donde: "CAMPO", que: "LLAMADAS" },
    ]);
  });
});

describe("7f: versión nueva del superior solo si la última del ejecutivo está enviada", () => {
  beforeEach(() => {
    // El gerente tiene SUS propias versiones enviadas: hoy la acción las toma por error.
    mundo.proyecciones.push(
      { id: "f4000000-0000-4000-8000-000000000004", ejecutivo: G, semana: LUNES, numero: 1, estado: "enviada" },
      { id: VERSION_PROY, ejecutivo: E, semana: LUNES, numero: 1, estado: "borrador" },
    );
    mundo.planes.push(
      { id: "f5000000-0000-4000-8000-000000000005", ejecutivo: G, semana: LUNES, numero: 1, estado: "enviada" },
      { id: VERSION_PLAN, ejecutivo: E, semana: LUNES, numero: 1, estado: "borrador" },
    );
  });

  it("crearVersionNueva: la última del ejecutivo es borrador, responde que no hay versión enviada y no inserta", async () => {
    expect(await conEjecutivo(crearVersionNueva)(E)).toMatchObject({ ok: false, mensaje: MENSAJES_PROYECCION.sinVersionEnviada });
    expect(escrituras()).toEqual([]);
  });

  it("crearVersionNuevaPlan: la última del ejecutivo es borrador, responde que no hay versión enviada y no inserta", async () => {
    expect(await conEjecutivo(crearVersionNuevaPlan)(E)).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.sinVersionEnviada });
    expect(escrituras()).toEqual([]);
  });
});

describe("7g: carrera al crear el borrador (23505 del índice de borrador único)", () => {
  const duplicado = (indice: string) => ({ code: "23505", message: `duplicate key value violates unique constraint "${indice}"` });

  it("mensajeDeErrorProyeccion traduce el 23505 de proyeccion_versiones_un_borrador", () => {
    expect(mensajeDeErrorProyeccion(duplicado("proyeccion_versiones_un_borrador"))).toBe(
      (MENSAJES_PROYECCION as Record<string, string>).borradorEnCurso,
    );
  });

  it("mensajeDeErrorPlan traduce el 23505 de plan_versiones_un_borrador", () => {
    expect(mensajeDeErrorPlan(duplicado("plan_versiones_un_borrador"))).toBe((MENSAJES_PLAN as Record<string, string>).borradorEnCurso);
  });

  it("un 23505 de otra restricción sigue siendo el error general", () => {
    expect(mensajeDeErrorProyeccion(duplicado("otra_restriccion"))).toBe(MENSAJES_PROYECCION.errorBase);
    expect(mensajeDeErrorPlan(duplicado("otra_restriccion"))).toBe(MENSAJES_PLAN.errorBase);
  });

  it("crearFilaProyeccion del gerente: si el ejecutivo creó el borrador al mismo tiempo, lo dice", async () => {
    mundo.errores["proyeccion_versiones:insert"] = duplicado("proyeccion_versiones_un_borrador");
    expect(await conEjecutivo(crearFilaProyeccion)(valida, E)).toMatchObject({
      ok: false,
      mensaje: (MENSAJES_PROYECCION as Record<string, string>).borradorEnCurso,
    });
  });

  it("guardarBloque del gerente: si el ejecutivo creó el borrador al mismo tiempo, lo dice", async () => {
    mundo.errores["plan_versiones:insert"] = duplicado("plan_versiones_un_borrador");
    expect(await conEjecutivo(guardarBloque)(valido, E)).toMatchObject({
      ok: false,
      mensaje: (MENSAJES_PLAN as Record<string, string>).borradorEnCurso,
    });
  });
});

describe("7h: el ejecutivo dueño, sin ejecutivoId, sigue igual que hoy", () => {
  beforeEach(() => {
    estado.usuario = EJECUTIVO;
  });

  it("crearFilaProyeccion: lee lo suyo y crea su versión SIN mandar ejecutivo_id", async () => {
    expect(await crearFilaProyeccion(valida)).toEqual({ ok: true });
    expect(de("proyeccion_versiones", "insert")[0].carga).toEqual({ semana: LUNES, numero: 1 });
    expect(de("proyeccion_versiones", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
    expect(de("prospectos", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
  });

  it("guardarBloque: crea su plan SIN mandar ejecutivo_id", async () => {
    expect(await guardarBloque(valido)).toEqual({ ok: true });
    expect(de("plan_versiones", "insert")[0].carga).toEqual({ semana: LUNES });
  });

  it("editarFilaProyeccion de su fila con su prospecto: cambia la fila", async () => {
    expect(await editarFilaProyeccion(FILA_E, valida)).toEqual({ ok: true });
    expect(de("proyeccion_filas", "update")[0].filtros.id).toBe(FILA_E);
  });

  it("editarFilaProyeccion con un prospecto que no es suyo: el mensaje de siempre («tu pipeline»)", async () => {
    expect(await editarFilaProyeccion(FILA_E, { ...valida, prospectoId: PG })).toMatchObject({
      ok: false,
      errores: { prospectoId: MENSAJES_PROYECCION.prospectoNoElegible },
    });
    expect(escrituras()).toEqual([]);
  });

  it("P2 no aplica a lo propio: un 42501 sobre su propia semana sigue siendo el error general", async () => {
    mundo.errores["plan_bloques:insert"] = { code: "42501", message: "new row violates row-level security policy" };
    expect(await guardarBloque(valido)).toMatchObject({ ok: false, mensaje: MENSAJES_PLAN.errorBase });
  });

  it("borrarFilaProyeccion no cambia: solo manda el id", async () => {
    expect(await borrarFilaProyeccion(FILA_E)).toEqual({ ok: true });
    expect(de("proyeccion_filas", "delete")[0].filtros).toEqual({ id: FILA_E });
  });
});

describe("7i: el envío no cambia (solo el dueño envía)", () => {
  it("enviarPlanYProyeccion sigue recibiendo un solo argumento", () => {
    expect(enviarPlanYProyeccion.length).toBe(1);
  });

  it("solo manda p_version a enviar_proyeccion y enviar_plan, aunque lo llame el gerente", async () => {
    expect(await enviarPlanYProyeccion({ plan: VERSION_PLAN, proyeccion: VERSION_PROY })).toEqual({
      ok: true,
      enviados: ["proyeccion", "plan"],
    });
    const rpc = estado.consultas.filter((c) => c.operacion === "rpc").map((c) => [c.tabla, c.carga]);
    expect(rpc).toEqual([
      ["enviar_proyeccion", { p_version: VERSION_PROY }],
      ["enviar_plan", { p_version: VERSION_PLAN }],
    ]);
  });

  it("un ejecutivo_id en la entrada sigue siendo forma inválida", async () => {
    expect(await enviarPlanYProyeccion({ plan: VERSION_PLAN, proyeccion: VERSION_PROY, ejecutivo_id: E })).toMatchObject({
      ok: false,
      mensaje: MENSAJES_PLAN.formaInvalida,
    });
    expect(estado.llamadasBase).toBe(0);
  });
});

describe("7j (P2): un 42501 al escribir para otra persona se dice como «fuera del equipo»", () => {
  it("guardarBloque del gerente", async () => {
    mundo.errores["plan_bloques:insert"] = { code: "42501", message: "new row violates row-level security policy" };
    expect(await conEjecutivo(guardarBloque)(valido, E)).toMatchObject({
      ok: false,
      mensaje: (MENSAJES_PLAN as Record<string, string>).fueraDelEquipo,
    });
  });

  it("crearFilaProyeccion del gerente", async () => {
    mundo.errores["proyeccion_filas:insert"] = { code: "42501", message: "new row violates row-level security policy" };
    expect(await conEjecutivo(crearFilaProyeccion)(valida, E)).toMatchObject({
      ok: false,
      mensaje: (MENSAJES_PROYECCION as Record<string, string>).fueraDelEquipo,
    });
  });
});

describe("8: editarFilaProyeccion del gerente revisa el inversionista contra el dueño de la fila (defecto 1)", () => {
  it("8: con un prospecto del ejecutivo, pasa la validación y cambia la fila", async () => {
    expect(await editarFilaProyeccion(FILA_E, valida)).toEqual({ ok: true });
    const [cambio] = de("proyeccion_filas", "update");
    expect(cambio.filtros.id).toBe(FILA_E);
    expect(de("prospectos", "select").every((c) => c.filtros.ejecutivo_id === E)).toBe(true);
  });

  it("8b: con un prospecto del gerente, lo rechaza con el mensaje del pipeline del ejecutivo y no cambia nada", async () => {
    expect(await editarFilaProyeccion(FILA_E, { ...valida, prospectoId: PG })).toMatchObject({
      ok: false,
      errores: { prospectoId: (MENSAJES_PROYECCION as Record<string, string>).prospectoNoElegibleEquipo },
    });
    expect(de("proyeccion_filas", "update")).toEqual([]);
  });

  it("una fila que el gerente no ve: «no se encontró», sin cambiar nada", async () => {
    expect(await editarFilaProyeccion(FILA_AJENA, { ...valida, prospectoId: PG })).toMatchObject({
      ok: false,
      mensaje: MENSAJES_PROYECCION.filaNoEncontrada,
    });
    expect(escrituras().filter((c) => c.operacion === "update" && c.filtros.id === FILA_AJENA)).toEqual([]);
  });
});
