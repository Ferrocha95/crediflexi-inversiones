import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Biblioteca, versiones (C:\dev\informes\biblioteca_versiones_plan.md §3.1,
 * BV-5): POST /biblioteca/[id]/version, con dobles de la sesión y de las
 * consultas (la RLS y el bucket de verdad van en tests/rls y en las e2e).
 * Decisiones del 21/12/2026:
 * - solo Director y Gerente suben versiones; la anterior pasa al historial (1);
 * - la fecha de vencimiento es del documento: al subir, se confirma si se
 *   conserva o se cambia (2), y si se cambia debe ser futura (7);
 * - un ENLACE no tiene versiones (9);
 * - la versión puede cambiar el archivo y su nombre; la categoría y la carpeta
 *   son del documento y no cambian (10);
 * - tope de 4 MiB en este tramo, la constante actual TOPE_BYTES (15).
 * Bytes sintéticos.
 */

const sesion = vi.hoisted(() => ({ usuario: null as null | { id: string; nombre: string; rol: string } }));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => sesion.usuario }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => ({}) }));

const ORG = "11111111-2222-4333-8444-555555555555";
const ID = "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f";

const base = vi.hoisted(() => ({
  documento: null as null | { tipo: string; archivado: boolean; categoria: string; carpeta_id: string | null; fecha_vencimiento: string | null },
  subidas: [] as { ruta: string; bytes: number; mime: string }[],
  versiones: [] as Record<string, unknown>[],
}));
vi.mock("../../../src/servidor/biblioteca/consultas", () => ({
  organizacionDelUsuario: async () => "11111111-2222-4333-8444-555555555555",
  leerDocumento: async () => base.documento,
  subirObjeto: async (_c: unknown, ruta: string, bytes: Uint8Array, mime: string) => {
    base.subidas.push({ ruta, bytes: bytes.length, mime });
    return null;
  },
  insertarVersion: async (_c: unknown, fila: Record<string, unknown>) => {
    base.versiones.push(fila);
    return { ok: true, numero: 2 };
  },
}));

import { TOPE_BYTES } from "../../../src/aplicacion/biblioteca/reglas";

const cargar = () => import("../../../src/app/(app)/biblioteca/[id]/version/route");

const HOST = "127.0.0.1:3000";
const GERENTE = { id: "g-1", nombre: "Gerente Sintético", rol: "GERENTE" };
const DIRECTOR = { id: "d-1", nombre: "Director Sintético", rol: "DIRECTOR_REGIONAL" };
const EJECUTIVO = { id: "e-1", nombre: "Ejecutiva Sintética", rol: "EJECUTIVO" };
const EXTERNO = { id: "x-1", nombre: "Externo Sintético", rol: "EXTERNO" };

function pdf(largo = 64): Uint8Array {
  const b = new Uint8Array(largo).fill(0x20);
  b.set(new TextEncoder().encode("%PDF-1.7\n"));
  return b;
}

async function pedir(campos: { bytes?: Uint8Array; nombreArchivo?: string; vigencia?: string | null; fecha?: string; extra?: Record<string, string> } = {}) {
  const datos = new FormData();
  datos.set("archivo", new File([(campos.bytes ?? pdf()) as BlobPart], campos.nombreArchivo ?? "manual-2027.pdf", { type: "application/pdf" }));
  if (campos.vigencia !== null) datos.set("vigencia", campos.vigencia ?? "conservar");
  if (campos.fecha !== undefined) datos.set("fecha", campos.fecha);
  datos.set("confirmacion", "si");
  for (const [k, v] of Object.entries(campos.extra ?? {})) datos.set(k, v);
  const r = new Response(datos);
  const cuerpo = new Uint8Array(await r.arrayBuffer());
  const { POST } = await cargar();
  return POST(
    new Request(`http://${HOST}/biblioteca/${ID}/version`, {
      method: "POST",
      headers: { host: HOST, origin: `http://${HOST}`, "content-type": r.headers.get("content-type")!, "content-length": String(cuerpo.length) },
      body: cuerpo,
    }),
    { params: Promise.resolve({ id: ID }) },
  );
}

beforeEach(() => {
  sesion.usuario = GERENTE;
  base.documento = { tipo: "ARCHIVO", archivado: false, categoria: "CAPACITACION", carpeta_id: null, fecha_vencimiento: "2027-06-30" };
  base.subidas = [];
  base.versiones = [];
});

describe("BV-5: POST /biblioteca/[id]/version", () => {
  it("el Gerente y el Director suben una versión nueva: se sube el objeto y se inserta la versión, con el archivo y su nombre nuevos", async () => {
    for (const quien of [GERENTE, DIRECTOR]) {
      sesion.usuario = quien;
      base.subidas = [];
      base.versiones = [];
      const r = await pedir();
      expect(r.status, quien.rol).toBe(200);
      expect(base.subidas).toHaveLength(1);
      expect(base.subidas[0].ruta).toMatch(new RegExp(`^${ORG}/[0-9a-f-]{36}\\.pdf$`));
      expect(base.versiones).toHaveLength(1);
      expect(base.versiones[0]).toMatchObject({ elemento_id: ID, ruta: base.subidas[0].ruta, tipo_mime: "application/pdf", nombre_archivo: "manual-2027.pdf" });
    }
  });

  it("EJECUTIVO y EXTERNO: 403, sin subir ni insertar nada", async () => {
    for (const quien of [EJECUTIVO, EXTERNO]) {
      sesion.usuario = quien;
      const r = await pedir();
      expect(r.status, quien.rol).toBe(403);
    }
    expect(base.subidas).toEqual([]);
    expect(base.versiones).toEqual([]);
  });

  it("un ENLACE o un documento archivado no reciben versiones: 400 con mensaje claro", async () => {
    base.documento = { ...base.documento!, tipo: "ENLACE" };
    expect((await pedir()).status).toBe(400);
    base.documento = { ...base.documento!, tipo: "ARCHIVO", archivado: true };
    expect((await pedir()).status).toBe(400);
    expect(base.versiones).toEqual([]);
  });

  it("por encima de 4 MiB (TOPE_BYTES): 413, sin subir nada", async () => {
    const r = await pedir({ bytes: pdf(TOPE_BYTES + 1) });
    expect(r.status).toBe(413);
    expect(base.subidas).toEqual([]);
  });

  it("la categoría y la carpeta son del documento: lo que llegue en el formulario no pasa a la versión", async () => {
    await pedir({ extra: { categoria: "EMPRESA", carpeta: "3c3c3c3c-0000-4000-8000-000000000003" } });
    expect(base.versiones).toHaveLength(1);
    expect(Object.keys(base.versiones[0])).not.toContain("categoria");
    expect(Object.keys(base.versiones[0])).not.toContain("carpeta_id");
  });

  it("la fecha de vencimiento exige confirmar si se conserva o se cambia; sin esa confirmación, 400 con mensaje claro", async () => {
    const r = await pedir({ vigencia: null });
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).toMatch(/vencimiento/i);
    expect(base.versiones).toEqual([]);
  });

  it("cambiar la fecha exige una fecha futura; con una pasada, 400 y nada se inserta", async () => {
    expect((await pedir({ vigencia: "cambiar", fecha: "2020-01-01" })).status).toBe(400);
    expect(base.versiones).toEqual([]);
    expect((await pedir({ vigencia: "cambiar", fecha: "2030-01-01" })).status).toBe(200);
    expect(base.versiones[0]).toMatchObject({ fecha_vencimiento: "2030-01-01" });
  });
});
