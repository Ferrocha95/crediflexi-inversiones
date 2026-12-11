import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { VersionPlan } from "../../../src/servidor/planSemanal/plan";
import type { VersionProyeccion } from "../../../src/servidor/planSemanal/proyeccion";

// Rebanada 3: GET /plan-semanal/excel?ejecutivo=<id> descarga el Excel de plan y
// proyección de la semana del plan, con la última versión ENVIADA de cada uno
// (pregunta 2). Gerente y director también descargan, solo lo enviado
// (pregunta 3). Dobles de la sesión y de las lecturas; lo que pasa por RLS de
// verdad se prueba en tests/rls y en las e2e. Datos sintéticos.

const sesion = vi.hoisted(() => ({
  usuario: null as null | { id: string; nombre: string; rol: string },
}));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => sesion.usuario }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => ({}) }));

const datos = vi.hoisted(() => ({
  planes: [] as unknown[],
  proyecciones: [] as unknown[],
  ejecutivos: [] as { id: string; nombre: string }[],
  lecturas: [] as { que: string; ejecutivoId: string; lunes: string }[],
  falla: false,
}));
vi.mock("../../../src/servidor/planSemanal/plan", async (original) => ({
  ...(await original<object>()),
  leerVersionesPlan: async (_c: unknown, ejecutivoId: string, lunes: string) => {
    datos.lecturas.push({ que: "plan", ejecutivoId, lunes });
    if (datos.falla) throw new Error("error sintético de la base");
    return datos.planes;
  },
}));
vi.mock("../../../src/servidor/planSemanal/proyeccion", async (original) => ({
  ...(await original<object>()),
  leerVersiones: async (_c: unknown, ejecutivoId: string, lunes: string) => {
    datos.lecturas.push({ que: "proyeccion", ejecutivoId, lunes });
    return datos.proyecciones;
  },
}));
vi.mock("../../../src/servidor/pipeline/consultas", async (original) => ({
  ...(await original<object>()),
  ejecutivosVisibles: async () => datos.ejecutivos,
}));

import { GET } from "../../../src/app/(app)/plan-semanal/excel/route";
import { MENSAJES_ENVIO_PLAN } from "../../../src/aplicacion/envio/planYProyeccion";
import { MENSAJE_SESION_EXPIRADA } from "../../../src/componentes/acceso/textos";
import { Decimal } from "../../../src/domain/comun/decimal";
import { MENSAJE_HOST_NO_AUTORIZADO } from "../../../src/servidor/guardiaHost";
import { leerLibro } from "./ayudas";

const EJECUTIVO = { id: "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e51", nombre: "Ejecutiva Sintética", rol: "EJECUTIVO" };
const GERENTE = { id: "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e52", nombre: "Gerente Sintético", rol: "GERENTE" };
const OTRO = { id: "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e53", nombre: "Ejecutivo Sintético Dos" };
const HOST = "127.0.0.1:3000";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const versionPlan = (id: string, numero: number, estado: "borrador" | "enviada", que = "LLAMADAS"): VersionPlan => ({
  id,
  numero,
  estado,
  enviadaEn: estado === "enviada" ? "2026-12-11T15:00:00Z" : null,
  bloques: [{ id: `${id}-b`, fecha: "2026-12-14", hora: "09:00", donde: "SUCURSAL", que }],
});
const versionProyeccion = (id: string, numero: number, estado: "borrador" | "enviada"): VersionProyeccion => ({
  id,
  numero,
  estado,
  enviadaEn: estado === "enviada" ? "2026-12-11T15:00:00Z" : null,
  filas: [
    {
      id: `${id}-f`,
      prospectoId: "p-1",
      inversionista: "Inversionista Sintético",
      fecha: "2026-12-15",
      cantidad: new Decimal("1000.00"),
      cierre: new Decimal("40"),
      prospectoArchivado: false,
    },
  ],
});

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Jueves 10/12/2026: la semana del plan es la del lunes 14 al viernes 18.
  vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
});
afterAll(() => vi.useRealTimers());

beforeEach(() => {
  sesion.usuario = EJECUTIVO;
  datos.planes = [versionPlan("p1", 1, "enviada")];
  datos.proyecciones = [versionProyeccion("q1", 1, "enviada")];
  datos.ejecutivos = [GERENTE, EJECUTIVO, OTRO].map(({ id, nombre }) => ({ id, nombre }));
  datos.lecturas = [];
  datos.falla = false;
});

const pedir = (consulta = "", host = HOST) => GET(new Request(`http://${host}/plan-semanal/excel${consulta}`, { headers: { host } }));
const error = async (r: Response) => ((await r.json()) as { error: string }).error;

describe("GET /plan-semanal/excel: guardias", () => {
  it("con Host no local responde 403 sin leer nada", async () => {
    const r = await pedir("", "crediflexi.example");
    expect(r.status).toBe(403);
    expect(await r.text()).toBe(MENSAJE_HOST_NO_AUTORIZADO);
    expect(datos.lecturas).toEqual([]);
  });

  it("sin usuario activo responde 401 con el mensaje de sesión expirada", async () => {
    sesion.usuario = null;
    const r = await pedir();
    expect(r.status).toBe(401);
    expect(await error(r)).toBe(MENSAJE_SESION_EXPIRADA);
    expect(datos.lecturas).toEqual([]);
  });

  it("un ejecutivo no puede pedir el archivo de otro (403)", async () => {
    const r = await pedir(`?ejecutivo=${OTRO.id}`);
    expect(r.status).toBe(403);
    expect(await error(r)).toBe(MENSAJES_ENVIO_PLAN.soloElPropio);
    expect(datos.lecturas).toEqual([]);
  });

  it("un superior sin elegir ejecutivo recibe 400", async () => {
    sesion.usuario = GERENTE;
    const r = await pedir();
    expect(r.status).toBe(400);
    expect(await error(r)).toBe(MENSAJES_ENVIO_PLAN.eligeEjecutivo);
  });

  it("un superior que pide a alguien que no ve recibe 404", async () => {
    sesion.usuario = GERENTE;
    datos.ejecutivos = [];
    const r = await pedir(`?ejecutivo=${OTRO.id}`);
    expect(r.status).toBe(404);
    expect(await error(r)).toBe(MENSAJES_ENVIO_PLAN.ejecutivoNoVisible);
  });
});

describe("GET /plan-semanal/excel: solo lo enviado (pregunta 2)", () => {
  it("si el plan nunca se envió responde 409 y dice qué falta", async () => {
    datos.planes = [versionPlan("p1", 1, "borrador")];
    const r = await pedir();
    expect(r.status).toBe(409);
    expect(await error(r)).toBe(MENSAJES_ENVIO_PLAN.faltaEnviar);
  });

  it("si la proyección no existe responde 409", async () => {
    datos.proyecciones = [];
    const r = await pedir();
    expect(r.status).toBe(409);
    expect(await error(r)).toBe(MENSAJES_ENVIO_PLAN.faltaEnviar);
  });
});

describe("GET /plan-semanal/excel: descarga", () => {
  it("el ejecutivo descarga lo suyo de la semana del plan: xlsx adjunto, sin caché, con el nombre del archivo real", async () => {
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe(XLSX);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="PLAN Y PROYECCION SEMANAL DEL 14 AL 18 DE DICIEMBRE DEL 2026.xlsx"');
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(datos.lecturas).toEqual(
      expect.arrayContaining([
        { que: "plan", ejecutivoId: EJECUTIVO.id, lunes: "2026-12-14" },
        { que: "proyeccion", ejecutivoId: EJECUTIVO.id, lunes: "2026-12-14" },
      ]),
    );
    const libro = await leerLibro(await r.arrayBuffer());
    expect(libro.worksheets.map((h) => h.name)).toEqual(["PLANEACIÓN SEMANAL", "PROYECCIÓN SEMANAL"]);
    expect(libro.worksheets[0].getCell("E2").value).toBe("EJECUTIVO: EJECUTIVA SINTÉTICA");
  });

  it("con un borrador más nuevo, el archivo lleva la última versión ENVIADA", async () => {
    datos.planes = [versionPlan("p1", 1, "enviada", "LLAMADAS"), versionPlan("p2", 2, "borrador", "GESTION CARTERA")];
    const r = await pedir();
    expect(r.status).toBe(200);
    const hoja = (await leerLibro(await r.arrayBuffer())).worksheets[0];
    expect(hoja.getCell("C7").value).toBe("LLAMADAS");
  });

  it("un gerente descarga el archivo enviado de un ejecutivo que ve (pregunta 3)", async () => {
    sesion.usuario = GERENTE;
    const r = await pedir(`?ejecutivo=${OTRO.id}`);
    expect(r.status).toBe(200);
    expect(datos.lecturas.every((l) => l.ejecutivoId === OTRO.id)).toBe(true);
    expect((await leerLibro(await r.arrayBuffer())).worksheets[0].getCell("E2").value).toBe("EJECUTIVO: EJECUTIVO SINTÉTICO DOS");
  });

  it("si la lectura falla responde 500 con un mensaje claro, sin el error de la base", async () => {
    datos.falla = true;
    const r = await pedir();
    expect(r.status).toBe(500);
    expect(await error(r)).toBe(MENSAJES_ENVIO_PLAN.fallaLectura);
  });
});
