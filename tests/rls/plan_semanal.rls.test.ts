// Rebanada 2, «Plan semanal guardado»: RLS y reglas en la base de
// public.plan_versiones y public.plan_bloques.
// Plan: C:\dev\informes\rebanada2_plan_guardado.md (decisiones de Fernando del 10/12/2026):
// - Solo el ejecutivo DUEÑO escribe. Su gerente (cadena de mando) y el Director
//   Regional de su organización solo LEEN. La bandera Sistemas no da acceso.
// - Un bloque por versión, fecha y hora. La fecha va de lunes a viernes de la
//   semana de la versión; la hora, de 9:00 a 18:00 sin medias horas. ¿DÓNDE?
//   (SUCURSAL, CAMPO, COMIDA) y QUÉ (GESTION CARTERA, CARTA INVITACION, COMIDA,
//   LLAMADAS) son obligatorios en cada bloque: un bloque vacío no se guarda.
// - Como en la proyección (migraciones 20261210120000 y 20261210130000): la base
//   pone la semana (la del plan) y el número; nadie de la app actualiza una
//   versión; el envío solo pasa por public.enviar_plan; una versión enviada se
//   congela; el administrador puede borrar (limpieza de pruebas).
// Datos sintéticos; todo se borra en afterEach con el administrador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sumarDias } from "../../src/aplicacion/pipeline/semana";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";
import { Registro, comoAdmin, type UsuarioCreado } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO, UNICO_VIOLADO } from "./ayudas";
import { comoAnonimo, iniciarSesion, iniciarSesionConFactor } from "./clientes";

const admin = comoAdmin();
const reg = new Registro(admin);

// La base solo acepta versiones de la semana del plan (la siguiente, en hora de
// la Ciudad de México): las fechas salen de ahí, no de un calendario fijo.
const SEMANA = semanaDelPlan(new Date()).lunes;
const MARTES = sumarDias(SEMANA, 1);
const VIERNES = sumarDias(SEMANA, 4);
const SABADO = sumarDias(SEMANA, 5);
const VIERNES_ANTERIOR = sumarDias(SEMANA, -3);
const LUNES_SIGUIENTE = sumarDias(SEMANA, 7);
const LUNES_ANTERIOR = sumarDias(SEMANA, -7);

let ejecutivo: UsuarioCreado;
let companero: UsuarioCreado;
let gerente: UsuarioCreado;
let otroGerente: UsuarioCreado;
let director: UsuarioCreado;
let directorAjeno: UsuarioCreado;
let sistemas: UsuarioCreado;

const como = (u: UsuarioCreado): Promise<SupabaseClient> => iniciarSesionConFactor(u.correo, u.contrasena, admin);

beforeEach(async () => {
  const org = await reg.crearOrganizacion("Plan");
  const suc = await reg.crearSucursal(org, "Plan");
  const suc2 = await reg.crearSucursal(org, "Plan 2");
  director = await reg.crearUsuario({ sucursalId: suc, rol: "DIRECTOR_REGIONAL" });
  gerente = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE" });
  otroGerente = await reg.crearUsuario({ sucursalId: suc2, rol: "GERENTE" });
  ejecutivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  companero = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  sistemas = await reg.crearUsuario({ sucursalId: suc2, jefeId: otroGerente.id });
  const marca = await admin.from("usuarios").update({ sistemas: true }).eq("id", sistemas.id);
  if (marca.error) throw new Error(`No se pudo marcar la bandera Sistemas: ${marca.error.message}`);

  const orgAjena = await reg.crearOrganizacion("Ajena");
  directorAjeno = await reg.crearUsuario({ sucursalId: await reg.crearSucursal(orgAjena, "Ajena"), rol: "DIRECTOR_REGIONAL" });
});

afterEach(async () => {
  // Los bloques cuelgan de su versión (on delete cascade); las versiones, del
  // usuario (restrict): se borran antes que el Registro. El administrador puede
  // borrar también versiones enviadas (limpieza).
  let errorPlan: string | null = null;
  try {
    if (reg.usuarios.length > 0) {
      const { error } = await admin.from("plan_versiones").delete().in("ejecutivo_id", reg.usuarios);
      if (error) errorPlan = error.message;
    }
  } finally {
    await reg.limpiar();
  }
  if (errorPlan !== null) throw new Error(`No se pudieron borrar los planes de prueba: ${errorPlan}`);
});

async function nuevaVersion(cliente: SupabaseClient): Promise<string> {
  const { data, error } = await cliente.from("plan_versiones").insert({ semana: SEMANA }).select("id").single();
  if (error) throw new Error(`No se pudo crear la versión del plan: ${error.message}`);
  return data.id as string;
}

const bloqueDe = (versionId: string, cambios: Record<string, unknown> = {}) => ({
  version_id: versionId,
  fecha: MARTES,
  hora: "09:00",
  donde: "SUCURSAL",
  que: "GESTION CARTERA",
  ...cambios,
});

async function nuevoBloque(cliente: SupabaseClient, versionId: string, cambios: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await cliente.from("plan_bloques").insert(bloqueDe(versionId, cambios)).select("id").single();
  if (error) throw new Error(`No se pudo crear el bloque: ${error.message}`);
  return data.id as string;
}

async function enviar(versionId: string): Promise<void> {
  const { error } = await admin.from("plan_versiones").update({ estado: "enviada", enviada_en: new Date().toISOString() }).eq("id", versionId);
  if (error) throw new Error(`No se pudo marcar la versión como enviada: ${error.message}`);
}

async function bloqueAdmin(id: string) {
  const { data, error } = await admin.from("plan_bloques").select("fecha, hora, donde, que").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}

async function estadoDe(id: string) {
  const { data, error } = await admin.from("plan_versiones").select("estado, enviada_en").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data as { estado: string; enviada_en: string | null };
}

describe("el dueño escribe su plan", () => {
  it("crea la versión (borrador, a su nombre, número 1), agrega, lee, cambia y borra bloques", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { data: version } = await admin.from("plan_versiones").select("ejecutivo_id, estado, numero, semana").eq("id", v).single();
    expect(version).toEqual({ ejecutivo_id: ejecutivo.id, estado: "borrador", numero: 1, semana: SEMANA });

    const b = await nuevoBloque(c, v);
    const leidos = await c.from("plan_bloques").select("id").eq("version_id", v);
    expect(leidos.error).toBeNull();
    expect(leidos.data?.map((x) => x.id)).toEqual([b]);

    const cambiado = await c.from("plan_bloques").update({ donde: "CAMPO", que: "LLAMADAS" }).eq("id", b).select("id");
    expect(cambiado.error).toBeNull();
    expect(cambiado.data).toHaveLength(1);
    expect(await bloqueAdmin(b)).toMatchObject({ donde: "CAMPO", que: "LLAMADAS" });

    const borrado = await c.from("plan_bloques").delete().eq("id", b).select("id");
    expect(borrado.error).toBeNull();
    expect(borrado.data).toHaveLength(1);
  });

  it("lunes a las 9:00 y viernes a las 18:00 son válidos; COMIDA vale en ¿DÓNDE? y en QUÉ; LLAMADAS es una tarea", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    await nuevoBloque(c, v, { fecha: SEMANA, hora: "09:00" });
    await nuevoBloque(c, v, { fecha: VIERNES, hora: "18:00", donde: "COMIDA", que: "COMIDA" });
    await nuevoBloque(c, v, { hora: "10:00", donde: "CAMPO", que: "LLAMADAS" });
    await nuevoBloque(c, v, { hora: "11:00", donde: "CAMPO", que: "CARTA INVITACION" });
    const { data } = await admin.from("plan_bloques").select("id").eq("version_id", v);
    expect(data).toHaveLength(4);
  });

  it("un solo bloque por fecha y hora en la versión", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    await nuevoBloque(c, v);
    const { error } = await c.from("plan_bloques").insert(bloqueDe(v, { donde: "CAMPO", que: "LLAMADAS" }));
    expect(error?.code).toBe(UNICO_VIOLADO);
  });

  it("un solo borrador por persona y semana", async () => {
    const c = await como(ejecutivo);
    await nuevaVersion(c);
    const { error } = await c.from("plan_versiones").insert({ semana: SEMANA });
    expect(error?.code).toBe(UNICO_VIOLADO);
  });

  it("no crea una versión a nombre de otra persona", async () => {
    const c = await como(ejecutivo);
    const { error } = await c.from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: companero.id });
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("la base pone la semana y el número; nadie de la app actualiza una versión", () => {
  it("el número lo asigna la base: pide el 7 y queda el 1", async () => {
    const c = await como(ejecutivo);
    const { data, error } = await c.from("plan_versiones").insert({ semana: SEMANA, numero: 7 }).select("numero").single();
    expect(error).toBeNull();
    expect(data?.numero).toBe(1);
  });

  it("sin semana, la base pone la de la semana del plan", async () => {
    const c = await como(ejecutivo);
    const { data, error } = await c.from("plan_versiones").insert({ numero: 1 }).select("semana, numero").single();
    expect(error).toBeNull();
    expect(data).toEqual({ semana: SEMANA, numero: 1 });
  });

  it.each([
    ["el lunes siguiente a la semana del plan", () => LUNES_SIGUIENTE],
    ["el lunes anterior a la semana del plan", () => LUNES_ANTERIOR],
    ["un martes", () => MARTES],
  ])("rechaza una versión para %s", async (_caso, semana) => {
    const c = await como(ejecutivo);
    const { error } = await c.from("plan_versiones").insert({ semana: semana() });
    expect(error?.code).toBe(CHECK_VIOLADO);
    const { data } = await admin.from("plan_versiones").select("id").eq("ejecutivo_id", ejecutivo.id);
    expect(data).toEqual([]);
  });

  it.each([
    ["pasarla a enviada", { estado: "enviada" }],
    ["cambiarle la semana", { semana: LUNES_SIGUIENTE }],
    ["pasarla a otra persona", { ejecutivo_id: "00000000-0000-4000-8000-000000000000" }],
  ])("el dueño no puede %s con un UPDATE directo", async (_caso, cambio) => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("plan_versiones").update(cambio).eq("id", v);
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const { data } = await admin.from("plan_versiones").select("estado, semana, ejecutivo_id").eq("id", v).single();
    expect(data).toEqual({ estado: "borrador", semana: SEMANA, ejecutivo_id: ejecutivo.id });
  });
});

describe("reglas de cada bloque, en la base", () => {
  it.each([
    ["sábado de la semana", { fecha: SABADO }],
    ["viernes de la semana anterior", { fecha: VIERNES_ANTERIOR }],
    ["hora antes de las 9:00", { hora: "08:00" }],
    ["hora después de las 18:00", { hora: "19:00" }],
    ["media hora", { hora: "09:30" }],
    ["¿DÓNDE? fuera de la lista", { donde: "OFICINA" }],
    ["QUÉ fuera de la lista (sin texto libre)", { que: "CITA CON PROSPECTO SINTETICO" }],
    ["QUÉ en minúsculas", { que: "llamadas" }],
  ])("rechaza %s", async (_caso, cambio) => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("plan_bloques").insert(bloqueDe(v, cambio));
    expect(error?.code).toBe(CHECK_VIOLADO);
  });

  it.each([
    ["sin fecha", { fecha: null }],
    ["sin hora", { hora: null }],
    ["sin ¿DÓNDE? (un bloque vacío no se guarda)", { donde: null }],
    ["sin QUÉ", { que: null }],
  ])("rechaza un bloque %s", async (_caso, cambio) => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("plan_bloques").insert(bloqueDe(v, cambio));
    expect(error?.code === CHECK_VIOLADO || error?.code === "23502").toBe(true);
  });

  it("no mueve un bloque a la versión de otra persona", async () => {
    const cEjecutivo = await como(ejecutivo);
    const cCompanero = await como(companero);
    const v = await nuevaVersion(cEjecutivo);
    const ajena = await nuevaVersion(cCompanero);
    const b = await nuevoBloque(cEjecutivo, v);
    const r = await cEjecutivo.from("plan_bloques").update({ version_id: ajena }).eq("id", b).select("id");
    expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    const { data } = await admin.from("plan_bloques").select("version_id").eq("id", b).single();
    expect(data?.version_id).toBe(v);
  });
});

describe("quién ve el plan", () => {
  let version: string;
  let bloqueId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    bloqueId = await nuevoBloque(c, version);
  });

  it.each([
    ["el gerente del ejecutivo", () => gerente],
    ["el Director Regional de su organización", () => director],
  ])("%s ve la versión y el bloque", async (_quien, u) => {
    const c = await como(u());
    const versiones = await c.from("plan_versiones").select("id").eq("id", version);
    const bloques = await c.from("plan_bloques").select("id").eq("id", bloqueId);
    expect(versiones.data?.map((x) => x.id)).toEqual([version]);
    expect(bloques.data?.map((x) => x.id)).toEqual([bloqueId]);
  });

  it.each([
    ["un compañero de la misma sucursal", () => companero],
    ["un gerente que no es su jefe", () => otroGerente],
    ["un Director Regional de otra organización", () => directorAjeno],
    ["alguien con la bandera Sistemas (no da acceso)", () => sistemas],
  ])("%s no ve nada", async (_quien, u) => {
    const c = await como(u());
    const versiones = await c.from("plan_versiones").select("id").eq("id", version);
    const bloques = await c.from("plan_bloques").select("id").eq("id", bloqueId);
    expect(versiones.error).toBeNull();
    expect(versiones.data).toEqual([]);
    expect(bloques.data).toEqual([]);
  });

  it("anon no ve nada (la tabla existe y le niega la lectura)", async () => {
    const c = comoAnonimo();
    const versiones = await c.from("plan_versiones").select("id");
    const bloques = await c.from("plan_bloques").select("id");
    // Sin la tabla, PostgREST responde PGRST205; con la tabla, anon no tiene permiso o no ve filas.
    expect(versiones.error?.code).not.toBe("PGRST205");
    expect(bloques.error?.code).not.toBe("PGRST205");
    expect(versiones.data ?? []).toEqual([]);
    expect(bloques.data ?? []).toEqual([]);
  });

  it("el dueño sin segundo factor (aal1) no ve nada", async () => {
    const c = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    const { data, error } = await c.from("plan_bloques").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

describe("gerente y director solo leen (la edición es la rebanada 4)", () => {
  let version: string;
  let bloqueId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    bloqueId = await nuevoBloque(c, version);
  });

  it.each([
    ["el gerente", () => gerente],
    ["el Director Regional", () => director],
  ])("%s no agrega, cambia ni borra bloques del ejecutivo", async (_quien, u) => {
    const c = await como(u());
    const insertar = await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00" }));
    expect(insertar.error?.code).toBe(PERMISO_DENEGADO);

    const cambiar = await c.from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId).select("id");
    expect(cambiar.data ?? []).toEqual([]);
    const borrar = await c.from("plan_bloques").delete().eq("id", bloqueId).select("id");
    expect(borrar.data ?? []).toEqual([]);
    expect(await bloqueAdmin(bloqueId)).toMatchObject({ que: "GESTION CARTERA" });

    const crearVersion = await c.from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id });
    expect(crearVersion.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("enviar_plan: el único camino de borrador a enviada", () => {
  let version: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    await nuevoBloque(c, version);
  });

  it("el dueño envía su borrador de la semana del plan; la hora la pone la base", async () => {
    const c = await como(ejecutivo);
    const { error } = await c.rpc("enviar_plan", { p_version: version });
    expect(error).toBeNull();
    const v = await estadoDe(version);
    expect(v.estado).toBe("enviada");
    expect(v.enviada_en).not.toBeNull();
  });

  it.each([
    ["un compañero", () => companero],
    ["su gerente", () => gerente],
    ["el Director Regional de su organización", () => director],
    ["un Director Regional de otra organización", () => directorAjeno],
  ])("%s no lo envía", async (_quien, u) => {
    const c = await como(u());
    const { error } = await c.rpc("enviar_plan", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("el dueño sin segundo factor (aal1) no lo envía", async () => {
    const c = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    const { error } = await c.rpc("enviar_plan", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("una versión ya enviada no se vuelve a enviar", async () => {
    const c = await como(ejecutivo);
    expect((await c.rpc("enviar_plan", { p_version: version })).error).toBeNull();
    const { error } = await c.rpc("enviar_plan", { p_version: version });
    expect(error?.code).toBe(CHECK_VIOLADO);
  });

  it("no envía una versión que no es de la semana del plan", async () => {
    // Solo el administrador puede crear una versión de otra semana (preparación de la prueba).
    const { data, error: errorAdmin } = await admin
      .from("plan_versiones")
      .insert({ ejecutivo_id: ejecutivo.id, semana: LUNES_SIGUIENTE, numero: 1 })
      .select("id")
      .single();
    if (errorAdmin) throw new Error(errorAdmin.message);
    const otra = (data as { id: string }).id;
    const c = await como(ejecutivo);
    const { error } = await c.rpc("enviar_plan", { p_version: otra });
    expect(error?.code).toBe(CHECK_VIOLADO);
    expect((await estadoDe(otra)).estado).toBe("borrador");
  });
});

// Aprobado por Fernando (10/12/2026): la base exige al menos un bloque para
// enviar el plan (antes solo lo revisaba la pantalla del Envío del viernes).
describe("enviar_plan: un plan sin bloques no se envía", () => {
  it("una versión sin bloques no se envía y lo dice con su prefijo plan_sin_bloques", async () => {
    const c = await como(ejecutivo);
    const version = await nuevaVersion(c);
    const { error } = await c.rpc("enviar_plan", { p_version: version });
    expect(error?.code).toBe(CHECK_VIOLADO);
    expect(error?.message.startsWith("plan_sin_bloques")).toBe(true);
    expect(error?.message).toMatch(/bloque/);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("si se borra su único bloque, tampoco se envía", async () => {
    const c = await como(ejecutivo);
    const version = await nuevaVersion(c);
    const bloque = await nuevoBloque(c, version);
    expect((await c.from("plan_bloques").delete().eq("id", bloque)).error).toBeNull();
    const { error } = await c.rpc("enviar_plan", { p_version: version });
    expect(error?.message.startsWith("plan_sin_bloques")).toBe(true);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });
});

describe("una versión enviada se congela", () => {
  let version: string;
  let bloqueId: string;
  let c: SupabaseClient;

  beforeEach(async () => {
    c = await como(ejecutivo);
    version = await nuevaVersion(c);
    bloqueId = await nuevoBloque(c, version);
    await enviar(version);
  });

  it("el dueño ya no agrega, cambia ni borra bloques", async () => {
    expect((await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00" }))).error?.code).toBe(CHECK_VIOLADO);
    expect((await c.from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId)).error?.code).toBe(CHECK_VIOLADO);
    expect((await c.from("plan_bloques").delete().eq("id", bloqueId)).error?.code).toBe(CHECK_VIOLADO);
    expect(await bloqueAdmin(bloqueId)).toMatchObject({ que: "GESTION CARTERA" });
  });

  it("el congelado lo dice con su prefijo, para que la app muestre su mensaje", async () => {
    const { error } = await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00" }));
    expect(error?.message.startsWith("plan_version_enviada")).toBe(true);
  });

  it("para cambiarlo se crea la versión 2 (borrador) de la misma semana; las dos quedan visibles", async () => {
    const v2 = await nuevaVersion(c);
    await nuevoBloque(c, v2, { que: "LLAMADAS" });
    const { data } = await c.from("plan_versiones").select("id, numero, estado").eq("semana", SEMANA).order("numero");
    expect(data).toEqual([
      { id: version, numero: 1, estado: "enviada" },
      { id: v2, numero: 2, estado: "borrador" },
    ]);
  });

  it.each([
    ["su gerente", () => gerente],
    ["el Director Regional de su organización", () => director],
  ])("%s tampoco la cambia", async (_quien, u) => {
    const otro = await como(u());
    const r = await otro.from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId).select("id");
    expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    expect(await bloqueAdmin(bloqueId)).toMatchObject({ que: "GESTION CARTERA" });
  });

  it("el administrador sí puede borrarla (limpieza de pruebas)", async () => {
    const { error } = await admin.from("plan_versiones").delete().eq("id", version);
    expect(error).toBeNull();
    const { data } = await admin.from("plan_bloques").select("id").eq("id", bloqueId);
    expect(data).toEqual([]);
  });
});
