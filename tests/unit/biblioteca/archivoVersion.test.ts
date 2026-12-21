import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Biblioteca, versiones (C:\dev\informes\biblioteca_versiones_plan.md §3.1,
 * BV-6). Dos descargas, con dobles de la sesión, de las consultas y de fetch:
 * - GET /biblioteca/[id]/version/[n]/archivo firma la ruta de ESA versión del
 *   historial (decisión 1: se conservan y se descargan);
 * - GET /biblioteca/[id]/archivo, la descarga normal, sirve siempre la versión
 *   VIGENTE (decisión 9), no la ruta con la que nació el documento.
 * Quién puede leer lo decide la RLS (tests/rls): aquí solo el camino de la app.
 */

const sesion = vi.hoisted(() => ({ usuario: { id: "e-1", nombre: "Ejecutiva Sintética", rol: "EJECUTIVO" } as null | { id: string; nombre: string; rol: string } }));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => sesion.usuario }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => ({}) }));

const ORG = "11111111-2222-4333-8444-555555555555";
const RUTA_ORIGINAL = `${ORG}/aaaaaaaa-bbbb-4ccc-8ddd-000000000001.pdf`;
const RUTA_V2 = `${ORG}/aaaaaaaa-bbbb-4ccc-8ddd-000000000002.pdf`;
const RUTA_V3 = `${ORG}/aaaaaaaa-bbbb-4ccc-8ddd-000000000003.pdf`;

const base = vi.hoisted(() => ({
  firmadas: [] as string[],
  versiones: {} as Record<number, { numero: number; ruta: string; tipo_mime: string; nombre_archivo: string }>,
  falla: false,
}));
vi.mock("../../../src/servidor/biblioteca/consultas", () => ({
  // La fila del documento conserva la ruta con la que nació (versión 1).
  leerElemento: async () => ({ nombre: "Manual de ventas", tipo: "ARCHIVO", ruta: "11111111-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-000000000001.pdf", tipo_mime: "application/pdf" }),
  leerVersion: async (_c: unknown, _id: string, numero: number) => {
    if (base.falla) throw new Error("falla sintética de la base");
    return base.versiones[numero] ?? null;
  },
  leerVersionVigente: async () => base.versiones[3] ?? null,
  firmarDescarga: async (_c: unknown, ruta: string) => {
    base.firmadas.push(ruta);
    return "http://127.0.0.1:55421/storage/v1/object/sign/biblioteca/x.pdf?token=firma-sintetica";
  },
}));

import { MENSAJES_BIBLIOTECA } from "../../../src/aplicacion/biblioteca/reglas";
import { GET as descargaNormal } from "../../../src/app/(app)/biblioteca/[id]/archivo/route";

const cargarVersion = () => import("../../../src/app/(app)/biblioteca/[id]/version/[n]/archivo/route");

const HOST = "127.0.0.1:3000";
const ID = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f";

beforeEach(() => {
  base.firmadas = [];
  base.falla = false;
  base.versiones = {
    1: { numero: 1, ruta: RUTA_ORIGINAL, tipo_mime: "application/pdf", nombre_archivo: "manual.pdf" },
    2: { numero: 2, ruta: RUTA_V2, tipo_mime: "application/pdf", nombre_archivo: "manual-2026.pdf" },
    3: { numero: 3, ruta: RUTA_V3, tipo_mime: "application/pdf", nombre_archivo: "manual-2027.pdf" },
  };
  vi.stubGlobal("fetch", async () => new Response(new TextEncoder().encode("%PDF-1.7 sintético"), { status: 200, headers: { "content-length": "18" } }));
});
afterEach(() => vi.unstubAllGlobals());

async function pedirVersion(n: string) {
  const { GET } = await cargarVersion();
  return GET(new Request(`http://${HOST}/biblioteca/${ID}/version/${n}/archivo`, { headers: { host: HOST } }), { params: Promise.resolve({ id: ID, n }) });
}

describe("BV-6: descargar una versión concreta y la vigente", () => {
  it("GET /biblioteca/[id]/version/2/archivo firma la ruta de la versión 2, no la vigente", async () => {
    const r = await pedirVersion("2");
    expect(r.status).toBe(200);
    expect(base.firmadas).toEqual([RUTA_V2]);
  });

  it("una versión que no existe o un número inválido: 404, sin firmar nada", async () => {
    expect((await pedirVersion("9")).status).toBe(404);
    expect((await pedirVersion("abc")).status).toBe(404);
    expect(base.firmadas).toEqual([]);
  });

  it("si la base falla: el mensaje fijo de la app, nada técnico", async () => {
    base.falla = true;
    const r = await pedirVersion("2");
    expect(r.status).toBeGreaterThanOrEqual(500);
    const texto = await r.text();
    expect(texto).not.toContain("falla sintética");
    expect(Object.values(MENSAJES_BIBLIOTECA).some((m) => typeof m === "string" && texto.includes(m))).toBe(true);
  });

  it("la descarga normal GET /biblioteca/[id]/archivo sirve siempre la versión vigente (la 3), no la ruta con la que nació", async () => {
    const r = await descargaNormal(new Request(`http://${HOST}/biblioteca/${ID}/archivo`, { headers: { host: HOST } }), { params: Promise.resolve({ id: ID }) });
    expect(r.status).toBe(200);
    expect(base.firmadas).toEqual([RUTA_V3]);
  });
});
