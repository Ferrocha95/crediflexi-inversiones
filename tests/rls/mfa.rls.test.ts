// Segundo factor en la base (migración mfa_aal2): 7 políticas restrictivas,
// solo con using y sin with check. Una sesión aal1 (solo contraseña) no lee
// ni escribe nada; la misma persona con aal2 sí. Estas pruebas confirman que
// el using sin with check también bloquea las escrituras: un insert con aal1
// falla con la violación de RLS y un update con aal1 no toca ninguna fila.
//
// organizaciones, sucursales y usuarios no tienen permisos de escritura para
// authenticated: ahí el insert y el update con aal1 fallan por los permisos
// (permission denied), antes de llegar a la política. Esas pruebas comprueban
// que no se puede escribir, no la política (ver pendientes (d) y (l)).
//
// Todo lo que crean las pruebas se borra en afterEach con el administrador.
// Datos sintéticos: nombres con MARCA y bytes de relleno.

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import { comoAdmin, sufijo } from "./admin";
import { PERMISO_DENEGADO } from "./ayudas";
import { comoUsuario, comoUsuarioSinFactor } from "./clientes";
import { MARCA } from "./fixtures";

const BUCKET = "biblioteca";
const PDF = "application/pdf";
const VIOLACION_RLS = /row-level security/i;
const SIN_PERMISO = /permission denied/i;

const admin = comoAdmin();
const aal1 = {} as Record<"E1" | "G1" | "D1", SupabaseClient>;
const aal2 = {} as Record<"E1" | "G1", SupabaseClient>;
const prospectosCreados: string[] = [];
const filasCreadas: string[] = [];
const carpetasCreadas: string[] = [];
const objetosCreados: string[] = [];
const versionesCreadas: string[] = [];
const planesCreados: string[] = [];

beforeAll(async () => {
  for (const actor of ["E1", "G1", "D1"] as const) aal1[actor] = await comoUsuarioSinFactor(actor);
  for (const actor of ["E1", "G1"] as const) aal2[actor] = await comoUsuario(actor);
});

afterEach(async () => {
  const errores: string[] = [];
  const anotar = (accion: string, e: { message: string } | null) => {
    if (e) errores.push(`${accion}: ${e.message}`);
  };
  // proyeccion_filas.prospecto_id es "on delete restrict": las versiones (y sus filas, en cascada) van antes que los prospectos.
  if (versionesCreadas.length > 0) anotar("borrar proyecciones", (await admin.from("proyeccion_versiones").delete().in("id", versionesCreadas)).error);
  // Los bloques del plan caen en cascada con su versión.
  if (planesCreados.length > 0) anotar("borrar planes", (await admin.from("plan_versiones").delete().in("id", planesCreados)).error);
  if (prospectosCreados.length > 0) anotar("borrar prospectos", (await admin.from("prospectos").delete().in("id", prospectosCreados)).error);
  // biblioteca.carpeta_id es "on delete restrict": los elementos van primero.
  if (filasCreadas.length > 0) anotar("borrar filas", (await admin.from("biblioteca").delete().in("id", filasCreadas)).error);
  if (carpetasCreadas.length > 0) anotar("borrar carpetas", (await admin.from("biblioteca_carpetas").delete().in("id", carpetasCreadas)).error);
  if (objetosCreados.length > 0) anotar("borrar objetos", (await admin.storage.from(BUCKET).remove(objetosCreados)).error);
  prospectosCreados.length = 0;
  filasCreadas.length = 0;
  carpetasCreadas.length = 0;
  objetosCreados.length = 0;
  versionesCreadas.length = 0;
  planesCreados.length = 0;
  if (errores.length > 0) throw new Error(`La limpieza de la prueba quedó incompleta (${errores.join("; ")}).`);
});

const ids = () => inject("rls");
const orgA = () => ids().idsOrganizaciones.A;
const nombreNuevo = (base: string) => `${base} ${sufijo()} ${MARCA}`;
const rutaNueva = () => `${orgA()}/${randomUUID()}.pdf`;
const bytesPdf = () => {
  const b = new Uint8Array(64);
  b.set(new TextEncoder().encode("%PDF-1.7\n"));
  return b;
};

function enlaceNuevo(): Record<string, unknown> {
  return {
    categoria: "MULTIMEDIA",
    nombre: nombreNuevo("Video Sintético"),
    descripcion: "Video sintético de prueba.",
    tipo: "ENLACE",
    enlace: "https://videos.ejemplo.test/capacitacion",
  };
}

async function contarPorNombre(tabla: "prospectos" | "biblioteca" | "biblioteca_carpetas", nombre: string): Promise<number> {
  const { count, error } = await admin.from(tabla).select("id", { count: "exact", head: true }).eq("nombre", nombre);
  if (error) throw new Error(`No se pudo contar en ${tabla}: ${error.message}`);
  return count ?? 0;
}

async function existeObjeto(ruta: string): Promise<boolean> {
  const { data, error } = await admin.storage.from(BUCKET).download(ruta);
  return error === null && data !== null;
}

/** Proyección (versión borrador con una fila) creada por el administrador a nombre de E1, con su prospecto PE1. Datos sintéticos. */
async function crearProyeccion(): Promise<void> {
  const version = await admin
    .from("proyeccion_versiones")
    .insert({ ejecutivo_id: ids().idsUsuarios.E1, semana: "2026-12-14", numero: 1 })
    .select("id")
    .single();
  if (version.error) throw new Error(`No se pudo crear una versión de proyección de prueba: ${version.error.message}`);
  versionesCreadas.push(version.data.id as string);
  const fila = await admin
    .from("proyeccion_filas")
    .insert({ version_id: version.data.id, prospecto_id: ids().idsProspectos.PE1, fecha: "2026-12-15", cantidad: "1000.00", cierre: 50 });
  if (fila.error) throw new Error(`No se pudo crear una fila de proyección de prueba: ${fila.error.message}`);
}

/** Plan semanal (versión borrador con un bloque) creado por el administrador a nombre de E1. Datos sintéticos. */
async function crearPlan(): Promise<void> {
  const version = await admin
    .from("plan_versiones")
    .insert({ ejecutivo_id: ids().idsUsuarios.E1, semana: "2026-12-14", numero: 1 })
    .select("id")
    .single();
  if (version.error) throw new Error(`No se pudo crear una versión de plan de prueba: ${version.error.message}`);
  planesCreados.push(version.data.id as string);
  const bloque = await admin
    .from("plan_bloques")
    .insert({ version_id: version.data.id, fecha: "2026-12-15", hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" });
  if (bloque.error) throw new Error(`No se pudo crear un bloque de plan de prueba: ${bloque.error.message}`);
}

/** Fila de biblioteca (enlace) creada por el administrador en la organización A, a nombre de G1. */
async function crearFila(): Promise<string> {
  const { data, error } = await admin
    .from("biblioteca")
    .insert({ ...enlaceNuevo(), organizacion_id: orgA(), subido_por: ids().idsUsuarios.G1 })
    .select("id")
    .single();
  if (error) throw new Error(`No se pudo crear una fila de prueba: ${error.message}`);
  filasCreadas.push(data.id as string);
  return data.id as string;
}

/** Carpeta creada por el administrador en la organización A, a nombre de G1. */
async function crearCarpeta(): Promise<string> {
  const { data, error } = await admin
    .from("biblioteca_carpetas")
    .insert({ organizacion_id: orgA(), creado_por: ids().idsUsuarios.G1, categoria: "CAPACITACION", nombre: nombreNuevo("Carpeta") })
    .select("id")
    .single();
  if (error) throw new Error(`No se pudo crear una carpeta de prueba: ${error.message}`);
  carpetasCreadas.push(data.id as string);
  return data.id as string;
}

async function archivadoEn(tabla: "biblioteca" | "biblioteca_carpetas", id: string): Promise<string | null> {
  const { data, error } = await admin.from(tabla).select("archivado_en").eq("id", id).single();
  if (error) throw new Error(`No se pudo leer ${tabla}: ${error.message}`);
  return data.archivado_en as string | null;
}

describe("MFA en la base: lecturas con aal1", () => {
  for (const tabla of ["organizaciones", "sucursales", "usuarios", "prospectos", "biblioteca", "biblioteca_carpetas", "proyeccion_versiones", "proyeccion_filas", "plan_versiones", "plan_bloques"] as const) {
    it(`${tabla}: con aal1 no ve ninguna fila`, async () => {
      if (tabla === "biblioteca") await crearFila();
      if (tabla === "biblioteca_carpetas") await crearCarpeta();
      if (tabla === "proyeccion_versiones" || tabla === "proyeccion_filas") await crearProyeccion();
      if (tabla === "plan_versiones" || tabla === "plan_bloques") await crearPlan();
      const { data, error } = await aal1.D1.from(tabla).select("id");
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });
  }

  it("storage.objects: con aal1 no descarga un objeto de su organización", async () => {
    const ruta = rutaNueva();
    const subida = await admin.storage.from(BUCKET).upload(ruta, bytesPdf(), { contentType: PDF });
    expect(subida.error).toBeNull();
    objetosCreados.push(ruta);
    const { data, error } = await aal1.D1.storage.from(BUCKET).download(ruta);
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });
});

describe("MFA en la base: escrituras con aal1 (using sin with check)", () => {
  it("prospectos: el insert con aal1 falla por RLS; con aal2 pasa", async () => {
    const fila = { nombre: nombreNuevo("Prospecto Sintético"), contacto: "5500000098", estatus: "INTERESADO" };
    const sinFactor = await aal1.E1.from("prospectos").insert(fila).select("id");
    expect(sinFactor.error?.code).toBe(PERMISO_DENEGADO);
    expect(sinFactor.error?.message).toMatch(VIOLACION_RLS);
    expect(await contarPorNombre("prospectos", fila.nombre)).toBe(0);

    const conFactor = await aal2.E1.from("prospectos").insert(fila).select("id").single();
    expect(conFactor.error).toBeNull();
    prospectosCreados.push(conFactor.data!.id as string);
    expect(await contarPorNombre("prospectos", fila.nombre)).toBe(1);
  });

  it("prospectos: el update con aal1 no toca ninguna fila (su propio prospecto)", async () => {
    const id = ids().idsProspectos.PE1;
    const { data, error } = await aal1.E1.from("prospectos").update({ comentarios: "cambio sin segundo factor" }).eq("id", id).select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
    const fila = await admin.from("prospectos").select("comentarios").eq("id", id).single();
    expect(fila.data?.comentarios).not.toBe("cambio sin segundo factor");
  });

  it("biblioteca: el insert con aal1 falla por RLS; con aal2 pasa", async () => {
    const fila = enlaceNuevo();
    const sinFactor = await aal1.G1.from("biblioteca").insert(fila).select("id");
    expect(sinFactor.error?.code).toBe(PERMISO_DENEGADO);
    expect(sinFactor.error?.message).toMatch(VIOLACION_RLS);
    expect(await contarPorNombre("biblioteca", fila.nombre as string)).toBe(0);

    const conFactor = await aal2.G1.from("biblioteca").insert(fila).select("id").single();
    expect(conFactor.error).toBeNull();
    filasCreadas.push(conFactor.data!.id as string);
  });

  it("biblioteca: el update (archivar) con aal1 no toca la fila; con aal2 sí", async () => {
    const id = await crearFila();
    const sinFactor = await aal1.G1.from("biblioteca").update({ archivado_en: new Date().toISOString() }).eq("id", id).select("id");
    expect(sinFactor.error).toBeNull();
    expect(sinFactor.data).toEqual([]);
    expect(await archivadoEn("biblioteca", id)).toBeNull();

    const conFactor = await aal2.G1.from("biblioteca").update({ archivado_en: new Date().toISOString() }).eq("id", id).select("id");
    expect(conFactor.error).toBeNull();
    expect(conFactor.data).toEqual([{ id }]);
  });

  it("biblioteca_carpetas: el insert con aal1 falla por RLS; con aal2 pasa", async () => {
    const fila = { categoria: "CAPACITACION", nombre: nombreNuevo("Carpeta") };
    const sinFactor = await aal1.G1.from("biblioteca_carpetas").insert(fila).select("id");
    expect(sinFactor.error?.code).toBe(PERMISO_DENEGADO);
    expect(sinFactor.error?.message).toMatch(VIOLACION_RLS);
    expect(await contarPorNombre("biblioteca_carpetas", fila.nombre)).toBe(0);

    const conFactor = await aal2.G1.from("biblioteca_carpetas").insert(fila).select("id").single();
    expect(conFactor.error).toBeNull();
    carpetasCreadas.push(conFactor.data!.id as string);
  });

  it("biblioteca_carpetas: el update (archivar) con aal1 no toca la carpeta; con aal2 sí", async () => {
    const id = await crearCarpeta();
    const sinFactor = await aal1.G1.from("biblioteca_carpetas").update({ archivado_en: new Date().toISOString() }).eq("id", id).select("id");
    expect(sinFactor.error).toBeNull();
    expect(sinFactor.data).toEqual([]);
    expect(await archivadoEn("biblioteca_carpetas", id)).toBeNull();

    const conFactor = await aal2.G1.from("biblioteca_carpetas").update({ archivado_en: new Date().toISOString() }).eq("id", id).select("id");
    expect(conFactor.error).toBeNull();
    expect(conFactor.data).toEqual([{ id }]);
  });

  it("storage.objects: subir con aal1 falla y no deja objeto; con aal2 pasa", async () => {
    const ruta = rutaNueva();
    const sinFactor = await aal1.G1.storage.from(BUCKET).upload(ruta, bytesPdf(), { contentType: PDF });
    expect(sinFactor.error).not.toBeNull();
    expect(sinFactor.error?.message).toMatch(VIOLACION_RLS);
    expect(await existeObjeto(ruta)).toBe(false);

    const conFactor = await aal2.G1.storage.from(BUCKET).upload(ruta, bytesPdf(), { contentType: PDF });
    expect(conFactor.error).toBeNull();
    objetosCreados.push(ruta);
    expect(await existeObjeto(ruta)).toBe(true);
  });

  // Sin permisos de escritura para authenticated: falla por los permisos.
  it("organizaciones: insert y update con aal1 fallan (sin permisos de escritura)", async () => {
    const alta = await aal1.D1.from("organizaciones").insert({ nombre: nombreNuevo("Org") }).select("id");
    expect(alta.error?.code).toBe(PERMISO_DENEGADO);
    expect(alta.error?.message).toMatch(SIN_PERMISO);
    const cambio = await aal1.D1.from("organizaciones").update({ nombre: nombreNuevo("Org") }).eq("id", orgA()).select("id");
    expect(cambio.error?.code).toBe(PERMISO_DENEGADO);
    expect(cambio.error?.message).toMatch(SIN_PERMISO);
  });

  it("sucursales: insert y update con aal1 fallan (sin permisos de escritura)", async () => {
    const alta = await aal1.D1.from("sucursales").insert({ organizacion_id: orgA(), nombre: nombreNuevo("Suc") }).select("id");
    expect(alta.error?.code).toBe(PERMISO_DENEGADO);
    expect(alta.error?.message).toMatch(SIN_PERMISO);
    const cambio = await aal1.D1.from("sucursales").update({ nombre: nombreNuevo("Suc") }).eq("id", ids().idsSucursales.A1).select("id");
    expect(cambio.error?.code).toBe(PERMISO_DENEGADO);
    expect(cambio.error?.message).toMatch(SIN_PERMISO);
  });

  it("usuarios: insert y update con aal1 fallan (sin permisos de escritura)", async () => {
    const alta = await aal1.D1.from("usuarios").insert({ nombre: "Usuario Sintético", rol: "EJECUTIVO", sucursal_id: ids().idsSucursales.A1 }).select("id");
    expect(alta.error?.code).toBe(PERMISO_DENEGADO);
    expect(alta.error?.message).toMatch(SIN_PERMISO);
    const cambio = await aal1.D1.from("usuarios").update({ nombre: "Otro Nombre" }).eq("id", ids().idsUsuarios.D1).select("id");
    expect(cambio.error?.code).toBe(PERMISO_DENEGADO);
    expect(cambio.error?.message).toMatch(SIN_PERMISO);
  });
});
