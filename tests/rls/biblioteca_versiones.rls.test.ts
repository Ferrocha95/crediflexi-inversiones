// Biblioteca, versiones y vigencias (C:\dev\informes\biblioteca_versiones_plan.md
// §3.2, RB-1 a RB-7). Pruebas primero: se escriben antes de la migración y
// deben fallar porque la tabla de versiones, las columnas de vigencia y
// visibilidad y la bitácora todavía no existen.
//
// Contrato que fijan (decisiones de Fernando del 21/12/2026):
// - public.biblioteca_versiones(elemento_id, numero, ruta, tipo_mime,
//   tamano_bytes, nombre_archivo, subido_por, creado_en): la base asigna el
//   número; nadie actualiza ni borra versiones (1).
// - biblioteca.fecha_vencimiento (date, opcional): si se captura, futura (7);
//   un ENLACE no la lleva (9); solo Director y Gerente la cambian.
// - biblioteca.visibilidad 'INTERNO' | 'PUBLICO', 'INTERNO' por defecto (los
//   documentos existentes también); solo el Director marca PUBLICO (12).
//   Interno: DIRECTOR_REGIONAL, GERENTE y EJECUTIVO; el EXTERNO no. Público:
//   todos los activos de la organización, incluido el EXTERNO (12b). Decisión
//   de seguridad: hoy el EXTERNO lee todo lo activo.
// - public.bitacora_biblioteca(elemento_id, evento, usuario_id, creado_en):
//   VERSION, VIGENCIA y ARCHIVO; nadie la edita (13).
// Cada caso negativo va con su positivo, para que una política cerrada del
// todo no pase en vacío. Datos sintéticos (@rls.test); todo se borra con el
// administrador. Solo en la base separada (55421).

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Registro, comoAdmin, sufijo, type UsuarioCreado } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO, esperarSinFilasOPermisoDenegado } from "./ayudas";
import { iniciarSesionConFactor } from "./clientes";
import { MARCA } from "./fixtures";

const admin = comoAdmin();
const reg = new Registro(admin);
const BUCKET = "biblioteca";
const PDF = "application/pdf";
/** «La tabla no existe» (PostgREST y Postgres): solo los tolera la limpieza. */
const TABLA_INEXISTENTE = new Set(["PGRST205", "42P01"]);

// Organización A: director ── gerente ── ejecutivo ── externo. Organización B: ajeno.
let orgA: string;
let director: UsuarioCreado;
let gerente: UsuarioCreado;
let ejecutivo: UsuarioCreado;
let externo: UsuarioCreado;
let ajeno: UsuarioCreado;

const sesiones = new Map<string, SupabaseClient>();
async function como(u: UsuarioCreado): Promise<SupabaseClient> {
  let s = sesiones.get(u.id);
  if (s === undefined) {
    s = await iniciarSesionConFactor(u.correo, u.contrasena, admin);
    sesiones.set(u.id, s);
  }
  return s;
}

beforeAll(async () => {
  orgA = await reg.crearOrganizacion("Biblioteca Versiones");
  const suc = await reg.crearSucursal(orgA, "Biblioteca Versiones");
  director = await reg.crearUsuario({ sucursalId: suc, rol: "DIRECTOR_REGIONAL" });
  gerente = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE", jefeId: director.id });
  ejecutivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  externo = await reg.crearUsuario({ sucursalId: suc, rol: "EXTERNO", jefeId: ejecutivo.id });
  const orgB = await reg.crearOrganizacion("Biblioteca Ajena");
  ajeno = await reg.crearUsuario({ sucursalId: await reg.crearSucursal(orgB, "Biblioteca Ajena") });
}, 180_000);

const filas: string[] = [];
const objetos: string[] = [];

async function borrarTodo(): Promise<void> {
  const errores: string[] = [];
  if (filas.length > 0) {
    for (const tabla of ["bitacora_biblioteca", "biblioteca_versiones"]) {
      const { error } = await admin.from(tabla).delete().in("elemento_id", filas);
      if (error && !TABLA_INEXISTENTE.has(error.code)) errores.push(`${tabla}: ${error.message}`);
    }
    const { error } = await admin.from("biblioteca").delete().in("id", filas);
    if (error) errores.push(`biblioteca: ${error.message}`);
  }
  if (objetos.length > 0) {
    const { error } = await admin.storage.from(BUCKET).remove(objetos);
    if (error) errores.push(`objetos: ${error.message}`);
  }
  filas.length = 0;
  objetos.length = 0;
  if (errores.length > 0) throw new Error(`La limpieza quedó incompleta (${errores.join("; ")}).`);
}
afterEach(borrarTodo);
afterAll(async () => {
  try {
    await borrarTodo();
  } finally {
    await reg.limpiar();
  }
}, 180_000);

const rutaNueva = () => `${orgA}/${randomUUID()}.pdf`;
const bytesPdf = () => {
  const b = new Uint8Array(64);
  b.set(new TextEncoder().encode("%PDF-1.7\n"));
  return b;
};
const futura = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
const pasada = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);

async function subirObjeto(ruta: string): Promise<void> {
  const { error } = await admin.storage.from(BUCKET).upload(ruta, bytesPdf(), { contentType: PDF });
  if (error) throw new Error(`No se pudo subir un objeto de prueba: ${error.message}`);
  objetos.push(ruta);
}

/** Documento ARCHIVO creado por el administrador en la organización A, con su objeto. */
async function documento(extra: Record<string, unknown> = {}): Promise<{ id: string; ruta: string }> {
  const ruta = rutaNueva();
  await subirObjeto(ruta);
  const { data, error } = await admin
    .from("biblioteca")
    .insert({
      organizacion_id: orgA,
      subido_por: gerente.id,
      categoria: "CAPACITACION",
      nombre: `Documento Sintético ${sufijo()} ${MARCA}`,
      tipo: "ARCHIVO",
      ruta,
      tipo_mime: PDF,
      tamano_bytes: 64,
      ...extra,
    })
    .select("id")
    .single();
  if (error) throw new Error(`No se pudo crear el documento de prueba: ${error.message}`);
  filas.push(data.id as string);
  return { id: data.id as string, ruta };
}

/** Versión nueva insertada por `quien` (con su objeto ya subido por el administrador). */
async function nuevaVersion(quien: SupabaseClient, elementoId: string) {
  const ruta = rutaNueva();
  await subirObjeto(ruta);
  const r = await quien
    .from("biblioteca_versiones")
    .insert({ elemento_id: elementoId, ruta, tipo_mime: PDF, tamano_bytes: 64, nombre_archivo: "manual-nuevo.pdf" })
    .select("numero")
    .single();
  return { ...r, ruta };
}

async function idsLeidos(quien: SupabaseClient, ids: readonly string[]): Promise<string[]> {
  const { data, error } = await quien.from("biblioteca").select("id").in("id", ids);
  if (error) throw new Error(`No se pudo leer biblioteca: ${error.message}`);
  return data.map((f) => f.id as string).sort();
}

async function descarga(quien: SupabaseClient, ruta: string): Promise<boolean> {
  const { data, error } = await quien.storage.from(BUCKET).download(ruta);
  return error === null && data !== null;
}

describe("versiones: la base las numera y nadie las cambia", () => {
  it("RB-1: Director y Gerente insertan versiones y la base asigna el número; un documento nuevo nace INTERNO y el Gerente no puede pedir otra cosa", async () => {
    const doc = await documento();
    const v2 = await nuevaVersion(await como(gerente), doc.id);
    expect(v2.error, "el gerente sube la versión 2").toBeNull();
    expect(v2.data?.numero).toBe(2);
    const v3 = await nuevaVersion(await como(director), doc.id);
    expect(v3.error, "el director sube la versión 3").toBeNull();
    expect(v3.data?.numero).toBe(3);

    const leido = await admin.from("biblioteca").select("visibilidad").eq("id", doc.id).single();
    expect(leido.error).toBeNull();
    expect(leido.data?.visibilidad, "nace interno").toBe("INTERNO");

    const pedirPublico = await (await como(gerente))
      .from("biblioteca")
      .insert({ categoria: "CAPACITACION", nombre: `Documento Sintético ${sufijo()} ${MARCA}`, tipo: "ARCHIVO", ruta: rutaNueva(), tipo_mime: PDF, tamano_bytes: 64, visibilidad: "PUBLICO" })
      .select("id");
    expect(pedirPublico.error?.code, "el gerente no fija la visibilidad al crear").toBe(PERMISO_DENEGADO);
  });

  it("RB-2: EJECUTIVO y EXTERNO no insertan versiones; el Gerente sí", async () => {
    const doc = await documento({ visibilidad: "PUBLICO" });
    expect((await nuevaVersion(await como(ejecutivo), doc.id)).error?.code, "ejecutivo").toBe(PERMISO_DENEGADO);
    expect((await nuevaVersion(await como(externo), doc.id)).error?.code, "externo").toBe(PERMISO_DENEGADO);
    expect((await nuevaVersion(await como(gerente), doc.id)).error, "gerente").toBeNull();
  });

  it("RB-3: nadie, ni el Director, actualiza ni borra una versión: el historial es inmutable", async () => {
    const doc = await documento();
    const v2 = await nuevaVersion(await como(gerente), doc.id);
    expect(v2.error).toBeNull();
    const yo = await como(director);
    esperarSinFilasOPermisoDenegado(await yo.from("biblioteca_versiones").update({ nombre_archivo: "cambiado.pdf" }).eq("elemento_id", doc.id).select("numero"));
    esperarSinFilasOPermisoDenegado(await yo.from("biblioteca_versiones").delete().eq("elemento_id", doc.id).select("numero"));
    const quedan = await admin.from("biblioteca_versiones").select("numero, nombre_archivo").eq("elemento_id", doc.id).order("numero");
    expect(quedan.error).toBeNull();
    expect(quedan.data?.map((v) => v.numero)).toEqual([1, 2]);
    expect(quedan.data?.every((v) => v.nombre_archivo !== "cambiado.pdf")).toBe(true);
  });
});

describe("visibilidad: interno y público (decisión de seguridad 12b)", () => {
  it("RB-4: el EXTERNO no lee el interno ni sus versiones y sí el público; EJECUTIVO, GERENTE y DIRECTOR leen el interno; otra organización, ninguno", async () => {
    const interno = await documento();
    const publico = await documento({ visibilidad: "PUBLICO" });
    const ids = [interno.id, publico.id];

    expect(await idsLeidos(await como(externo), ids), "externo: solo el público").toEqual([publico.id]);
    for (const u of [ejecutivo, gerente, director]) expect(await idsLeidos(await como(u), ids)).toEqual([...ids].sort());
    expect(await idsLeidos(await como(ajeno), ids), "otra organización").toEqual([]);

    const versiones = await (await como(externo)).from("biblioteca_versiones").select("elemento_id").in("elemento_id", ids);
    expect(versiones.error).toBeNull();
    expect([...new Set(versiones.data?.map((v) => v.elemento_id as string))], "externo: versiones solo del público").toEqual([publico.id]);
  });

  it("RB-5: el objeto de una versión, vigente o antigua, lo descarga quien ve el documento; el EXTERNO no el de un interno; nadie el de otra organización ni el EJECUTIVO uno archivado", async () => {
    const interno = await documento();
    const v2 = await nuevaVersion(await como(gerente), interno.id);
    expect(v2.error).toBeNull();
    const publico = await documento({ visibilidad: "PUBLICO" });
    const archivado = await documento({ archivado_en: new Date().toISOString() });

    const yo = await como(ejecutivo);
    expect(await descarga(yo, interno.ruta), "ejecutivo: versión 1 (historial)").toBe(true);
    expect(await descarga(yo, v2.ruta), "ejecutivo: versión 2 (vigente)").toBe(true);
    expect(await descarga(yo, archivado.ruta), "ejecutivo: archivado").toBe(false);

    const ext = await como(externo);
    expect(await descarga(ext, interno.ruta), "externo: interno v1").toBe(false);
    expect(await descarga(ext, v2.ruta), "externo: interno v2").toBe(false);
    expect(await descarga(ext, publico.ruta), "externo: público").toBe(true);

    expect(await descarga(await como(ajeno), publico.ruta), "otra organización").toBe(false);
  });
});

describe("vigencia y visibilidad: quién las cambia", () => {
  it("RB-6: solo Director y Gerente cambian la fecha, que debe ser futura; un ENLACE no la lleva; solo el Director marca PUBLICO; las versiones no tienen categoría ni carpeta", async () => {
    const doc = await documento();
    const g = await como(gerente);
    expect((await g.from("biblioteca").update({ fecha_vencimiento: futura(45) }).eq("id", doc.id).select("id")).data, "el gerente la cambia").toHaveLength(1);
    esperarSinFilasOPermisoDenegado(await (await como(ejecutivo)).from("biblioteca").update({ fecha_vencimiento: futura(60) }).eq("id", doc.id).select("id"));
    expect((await g.from("biblioteca").update({ fecha_vencimiento: pasada(1) }).eq("id", doc.id).select("id")).error?.code, "fecha pasada").toBe(CHECK_VIOLADO);
    expect((await g.from("biblioteca").update({ fecha_vencimiento: futura(0) }).eq("id", doc.id).select("id")).error?.code, "hoy no es futura").toBe(CHECK_VIOLADO);

    const enlace = await admin
      .from("biblioteca")
      .insert({ organizacion_id: orgA, subido_por: gerente.id, categoria: "MULTIMEDIA", nombre: `Enlace Sintético ${sufijo()} ${MARCA}`, tipo: "ENLACE", enlace: "https://videos.ejemplo.test/x", fecha_vencimiento: futura(30) })
      .select("id");
    if (enlace.data) filas.push(...enlace.data.map((f) => f.id as string));
    expect(enlace.error?.code, "un enlace no lleva vigencia").toBe(CHECK_VIOLADO);

    expect((await (await como(director)).from("biblioteca").update({ visibilidad: "PUBLICO" }).eq("id", doc.id).select("id")).data, "el director marca público").toHaveLength(1);
    for (const u of [gerente, ejecutivo]) {
      esperarSinFilasOPermisoDenegado(await (await como(u)).from("biblioteca").update({ visibilidad: "INTERNO" }).eq("id", doc.id).select("id"));
    }
    const final = await admin.from("biblioteca").select("visibilidad").eq("id", doc.id).single();
    expect(final.data?.visibilidad).toBe("PUBLICO");

    const sinCategoria = await admin.from("biblioteca_versiones").select("categoria").limit(1);
    expect(sinCategoria.error?.code, "la categoría es del documento").toBe("42703");
  });
});

describe("bitácora de Biblioteca (decisión 13)", () => {
  it("RB-7: registra quién subió la versión, quién cambió la vigencia y quién archivó; nadie la edita; otra organización no la lee", async () => {
    const doc = await documento();
    const g = await como(gerente);
    expect((await nuevaVersion(g, doc.id)).error).toBeNull();
    expect((await g.from("biblioteca").update({ fecha_vencimiento: futura(20) }).eq("id", doc.id).select("id")).error).toBeNull();
    expect((await (await como(director)).from("biblioteca").update({ archivado_en: new Date().toISOString() }).eq("id", doc.id).select("id")).error).toBeNull();

    const bitacora = await admin.from("bitacora_biblioteca").select("evento, usuario_id").eq("elemento_id", doc.id).order("creado_en");
    expect(bitacora.error).toBeNull();
    expect(bitacora.data).toEqual([
      { evento: "VERSION", usuario_id: gerente.id },
      { evento: "VIGENCIA", usuario_id: gerente.id },
      { evento: "ARCHIVO", usuario_id: director.id },
    ]);

    const d = await como(director);
    esperarSinFilasOPermisoDenegado(await d.from("bitacora_biblioteca").update({ evento: "VERSION" }).eq("elemento_id", doc.id).select("evento"));
    esperarSinFilasOPermisoDenegado(await d.from("bitacora_biblioteca").delete().eq("elemento_id", doc.id).select("evento"));
    const ajenos = await (await como(ajeno)).from("bitacora_biblioteca").select("evento").eq("elemento_id", doc.id);
    expect(ajenos.error).toBeNull();
    expect(ajenos.data).toEqual([]);
  });
});
