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
import { consultarCatalogo } from "./catalogo";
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

// Vista de equipo (rebanada 6, T4; C:\dev\informes\vista_equipo_plan.md §4.2).
// La sección de Inicio lee el plan del equipo con la sesión: estas pruebas fijan
// quién más lo ve. Nacen en verde; la mutación M-1 a M-4 (scripts/mutacion.mjs)
// comprueba que fallan por la razón correcta.
describe("vista de equipo: quién más ve el plan (rebanada 6)", () => {
  let version: string;
  let bloqueId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    bloqueId = await nuevoBloque(c, version);
  });

  async function veNada(c: SupabaseClient, versionId: string, bloque: string) {
    const versiones = await c.from("plan_versiones").select("id").eq("id", versionId);
    const bloques = await c.from("plan_bloques").select("id").eq("id", bloque);
    expect(versiones.error).toBeNull();
    expect(versiones.data).toEqual([]);
    expect(bloques.error).toBeNull();
    expect(bloques.data).toEqual([]);
  }

  it("S1: un EXTERNO patrocinado por el ejecutivo no ve su plan", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    await veNada(await como(externo), version, bloqueId);
  });

  it("S2: un EXTERNO bajo el gerente no ve el plan de los ejecutivos de ese gerente", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(gerente), rol: "EXTERNO", jefeId: gerente.id });
    await veNada(await como(externo), version, bloqueId);
  });

  it("S4: un gerente inactivo no ve el plan de su equipo", async () => {
    const c = await como(gerente);
    const antes = await c.from("plan_versiones").select("id").eq("id", version);
    expect(antes.data?.map((x) => x.id)).toEqual([version]);
    const baja = await admin.from("usuarios").update({ activo: false }).eq("id", gerente.id);
    expect(baja.error).toBeNull();
    await veNada(c, version, bloqueId);
  });

  it("S5: el gerente ve el plan de un ejecutivo suyo de otra sucursal (E6); el gerente de esa sucursal no", async () => {
    const e6 = await reg.crearUsuario({ sucursalId: await sucursalDe(otroGerente), jefeId: gerente.id });
    const c6 = await como(e6);
    const versionE6 = await nuevaVersion(c6);
    const bloqueE6 = await nuevoBloque(c6, versionE6);

    const g1 = await como(gerente);
    const versiones = await g1.from("plan_versiones").select("id").eq("id", versionE6);
    const bloques = await g1.from("plan_bloques").select("id").eq("id", bloqueE6);
    expect(versiones.data?.map((x) => x.id)).toEqual([versionE6]);
    expect(bloques.data?.map((x) => x.id)).toEqual([bloqueE6]);

    await veNada(await como(otroGerente), versionE6, bloqueE6);
  });
});

describe("el gerente y el director editan el plan de su equipo (rebanada 4)", () => {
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
  ])("%s agrega, cambia y borra bloques del borrador del ejecutivo", async (_quien, u) => {
    const c = await como(u());
    const insertar = await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00" })).select("id").single();
    expect(insertar.error).toBeNull();

    const cambiar = await c.from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId).select("id");
    expect(cambiar.error).toBeNull();
    expect(cambiar.data).toHaveLength(1);
    expect(await bloqueAdmin(bloqueId)).toMatchObject({ que: "LLAMADAS" });

    const borrar = await c.from("plan_bloques").delete().eq("id", bloqueId).select("id");
    expect(borrar.error).toBeNull();
    expect(borrar.data).toHaveLength(1);
  });

  it.each([
    ["el gerente", () => gerente],
    ["el Director Regional", () => director],
  ])("%s crea la versión del plan del ejecutivo: queda a nombre del ejecutivo, número 1, borrador", async (_quien, u) => {
    const quitar = await admin.from("plan_versiones").delete().eq("id", version);
    if (quitar.error) throw new Error(quitar.error.message);
    const c = await como(u());
    const { data, error } = await c.from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id }).select("id").single();
    expect(error).toBeNull();
    const { data: creada } = await admin.from("plan_versiones").select("ejecutivo_id, estado, numero").eq("id", (data as { id: string }).id).single();
    expect(creada).toEqual({ ejecutivo_id: ejecutivo.id, estado: "borrador", numero: 1 });
  });
});

// Rebanada 4 (plan C:\dev\informes\rebanada4_plan_edicion_equipo.md, decisiones del
// 11/12/2026): el ámbito de escritura es el de lectura (gerente por cadena de
// mando, director por organización), solo sobre ejecutivos activos; el
// superior edita pero no envía; la base guarda quién creó y quién cambió.

async function sucursalDe(u: UsuarioCreado): Promise<string> {
  const { data, error } = await admin.from("usuarios").select("sucursal_id").eq("id", u.id).single();
  if (error) throw new Error(error.message);
  return data.sucursal_id as string;
}

describe("el superior edita el plan de su equipo: ámbito", () => {
  it("el director edita a un ejecutivo de otra sucursal de su organización; el gerente de otra cadena no", async () => {
    const lejano = await reg.crearUsuario({ sucursalId: await sucursalDe(otroGerente), jefeId: otroGerente.id });
    const version = await nuevaVersion(await como(lejano));

    const delDirector = await (await como(director)).from("plan_bloques").insert(bloqueDe(version)).select("id").single();
    expect(delDirector.error).toBeNull();

    const delGerente = await (await como(gerente)).from("plan_bloques").insert(bloqueDe(version, { hora: "11:00" }));
    expect(delGerente.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("fuera del ámbito no se edita el plan", () => {
  let version: string;
  let bloqueId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    bloqueId = await nuevoBloque(c, version);
  });

  it.each([
    ["otro gerente (otra cadena de mando)", () => otroGerente],
    ["el director de otra organización", () => directorAjeno],
    ["un compañero ejecutivo", () => companero],
    ["un usuario con la bandera Sistemas", () => sistemas],
  ])("%s no agrega, cambia ni borra bloques, ni crea la versión del ejecutivo", async (_quien, u) => {
    const c = await como(u());
    const insertar = await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00" }));
    expect(insertar.error?.code).toBe(PERMISO_DENEGADO);

    const cambiar = await c.from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId).select("id");
    expect(cambiar.data ?? []).toEqual([]);
    const borrar = await c.from("plan_bloques").delete().eq("id", bloqueId).select("id");
    expect(borrar.data ?? []).toEqual([]);
    expect(await bloqueAdmin(bloqueId)).toMatchObject({ que: "GESTION CARTERA" });

    const quitar = await admin.from("plan_versiones").delete().eq("id", version);
    if (quitar.error) throw new Error(quitar.error.message);
    const crear = await c.from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id });
    expect(crear.error?.code).toBe(PERMISO_DENEGADO);
  });

  it("ni el gerente ni el director editan a un ejecutivo inactivo", async () => {
    const inactivo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), jefeId: gerente.id });
    const suya = await nuevaVersion(await como(inactivo));
    const baja = await admin.from("usuarios").update({ activo: false }).eq("id", inactivo.id);
    if (baja.error) throw new Error(baja.error.message);

    for (const u of [gerente, director]) {
      const { error } = await (await como(u)).from("plan_bloques").insert(bloqueDe(suya));
      expect(error?.code).toBe(PERMISO_DENEGADO);
    }
  });

  it("el director no edita el plan de un gerente (solo se edita a ejecutivos)", async () => {
    // Decisión 2 (15/12/2026): el gerente ya no crea su plan; la versión la crea el administrador.
    const { data: versionGerente, error: errorAdmin } = await admin
      .from("plan_versiones")
      .insert({ ejecutivo_id: gerente.id, semana: SEMANA, numero: 1 })
      .select("id")
      .single();
    if (errorAdmin) throw new Error(`No se pudo crear la versión del gerente: ${errorAdmin.message}`);
    const delGerente = (versionGerente as { id: string }).id;
    const c = await como(director);
    const { error } = await c.from("plan_bloques").insert(bloqueDe(delGerente));
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const crear = await c.from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: otroGerente.id });
    expect(crear.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("el superior no envía el plan ni toca lo enviado", () => {
  it.each([
    ["el gerente", () => gerente],
    ["el Director Regional", () => director],
  ])("%s no envía el plan del ejecutivo y no cambia una versión enviada", async (_quien, u) => {
    const delEjecutivo = await como(ejecutivo);
    const version = await nuevaVersion(delEjecutivo);
    const bloqueId = await nuevoBloque(delEjecutivo, version);
    const c = await como(u());

    const envio = await c.rpc("enviar_plan", { p_version: version });
    expect(envio.error?.code).toBe(PERMISO_DENEGADO);
    expect(envio.error?.message).toMatch(/dueño/);
    expect((await estadoDe(version)).estado).toBe("borrador");

    await enviar(version);
    const insertar = await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00" }));
    expect(insertar.error?.code).toBe(CHECK_VIOLADO);
    expect(insertar.error?.message).toMatch(/^plan_version_enviada/);
    const cambiar = await c.from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId);
    expect(cambiar.error?.code).toBe(CHECK_VIOLADO);
    expect(await bloqueAdmin(bloqueId)).toMatchObject({ que: "GESTION CARTERA" });
  });
});

describe("rastro: la base guarda quién creó y quién cambió el plan", () => {
  async function rastroBloque(id: string) {
    const { data, error } = await admin.from("plan_bloques").select("creado_por, actualizado_por, creado_en, actualizado_en").eq("id", id).single();
    if (error) throw new Error(error.message);
    return data as { creado_por: string | null; actualizado_por: string | null; creado_en: string; actualizado_en: string };
  }

  it("el bloque que agrega el gerente queda a su nombre; al cambiarlo el ejecutivo cambian actualizado_por y la fecha, no creado_por", async () => {
    const version = await nuevaVersion(await como(ejecutivo));
    const bloqueId = await nuevoBloque(await como(gerente), version);
    const creado = await rastroBloque(bloqueId);
    expect(creado).toMatchObject({ creado_por: gerente.id, actualizado_por: gerente.id });

    const cambiar = await (await como(ejecutivo)).from("plan_bloques").update({ que: "LLAMADAS" }).eq("id", bloqueId).select("id");
    expect(cambiar.error).toBeNull();
    const cambiado = await rastroBloque(bloqueId);
    expect(cambiado).toMatchObject({ creado_por: gerente.id, actualizado_por: ejecutivo.id, creado_en: creado.creado_en });
    expect(new Date(cambiado.actualizado_en).getTime()).toBeGreaterThan(new Date(creado.actualizado_en).getTime());
  });

  it("la versión que crea el gerente para su ejecutivo guarda quién la creó", async () => {
    const { data, error } = await (await como(gerente)).from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id }).select("id").single();
    expect(error).toBeNull();
    const { data: v } = await admin.from("plan_versiones").select("ejecutivo_id, creado_por, actualizado_por").eq("id", (data as { id: string }).id).single();
    expect(v).toEqual({ ejecutivo_id: ejecutivo.id, creado_por: gerente.id, actualizado_por: gerente.id });
  });

  it("el cliente no puede escribir creado_por ni actualizado_por", async () => {
    const c = await como(ejecutivo);
    const version = await nuevaVersion(c);
    const bloqueId = await nuevoBloque(c, version);
    const insertar = await c.from("plan_bloques").insert(bloqueDe(version, { hora: "10:00", creado_por: companero.id }));
    expect(insertar.error?.code).toBe(PERMISO_DENEGADO);
    const cambiar = await c.from("plan_bloques").update({ actualizado_por: companero.id }).eq("id", bloqueId);
    expect(cambiar.error?.code).toBe(PERMISO_DENEGADO);
    const crear = await (await como(companero)).from("plan_versiones").insert({ semana: SEMANA, creado_por: ejecutivo.id });
    expect(crear.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("catálogo: privado.puede_editar_semana_de", () => {
  // authenticated necesita ejecutarla: las políticas corren con los permisos de
  // quien consulta, como pasa con subordinados y usuarios_de_mi_organizacion.
  // Por la API no se alcanza: el esquema privado no está expuesto.
  it("es security definer, con search_path vacío; execute para authenticated y no para anon ni public", () => {
    expect(
      consultarCatalogo(`
        select p.prosecdef, array_to_string(p.proconfig, ','),
               has_function_privilege('anon', p.oid, 'execute'),
               has_function_privilege('authenticated', p.oid, 'execute'),
               exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'privado' and p.proname = 'puede_editar_semana_de'`),
    ).toEqual([["t", 'search_path=""', "f", "t", "f"]]);
  });

  it("no se puede llamar por la API (el esquema privado no está expuesto)", async () => {
    const c = await como(gerente);
    const r = await c.schema("privado").rpc("puede_editar_semana_de", { p_ejecutivo: ejecutivo.id });
    expect(r.error?.code).toBe("PGRST106");
    expect(r.data).toBeNull();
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

// Decisiones de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md §12):
// A1, solo un EJECUTIVO envía su plan (el gerente y el director ya no envían el
// propio); A2, un EXTERNO no crea ni envía plan. Las versiones de los envíos las
// crea el administrador, para que cada prueba mida solo la regla de envío.
async function versionConBloqueDe(u: UsuarioCreado): Promise<string> {
  const { data, error } = await admin.from("plan_versiones").insert({ ejecutivo_id: u.id, semana: SEMANA, numero: 1 }).select("id").single();
  if (error) throw new Error(`No se pudo crear la versión de prueba: ${error.message}`);
  const id = (data as { id: string }).id;
  const bloque = await admin.from("plan_bloques").insert(bloqueDe(id));
  if (bloque.error) throw new Error(`No se pudo crear el bloque de prueba: ${bloque.error.message}`);
  return id;
}

describe("solo el ejecutivo envía su plan; el externo no tiene plan (A1, A2)", () => {
  it("un ejecutivo sigue pudiendo enviar su plan", async () => {
    const version = await versionConBloqueDe(ejecutivo);
    const { error } = await (await como(ejecutivo)).rpc("enviar_plan", { p_version: version });
    expect(error).toBeNull();
    expect((await estadoDe(version)).estado).toBe("enviada");
  });

  it.each([
    ["un gerente", () => gerente],
    ["un Director Regional", () => director],
  ])("A1: %s no envía su propio plan", async (_quien, u) => {
    const version = await versionConBloqueDe(u());
    const { error } = await (await como(u())).rpc("enviar_plan", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("A2: un externo no crea una versión de plan", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    const { data, error } = await (await como(externo)).from("plan_versiones").insert({ semana: SEMANA }).select("id");
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(data).toBeNull();
    const { data: quedo } = await admin.from("plan_versiones").select("id").eq("ejecutivo_id", externo.id);
    expect(quedo).toEqual([]);
  });

  it("A2: un externo no agrega bloques a una versión a su nombre", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    const { data: v, error: e } = await admin.from("plan_versiones").insert({ ejecutivo_id: externo.id, semana: SEMANA, numero: 1 }).select("id").single();
    if (e) throw new Error(e.message);
    const version = (v as { id: string }).id;
    const { error } = await (await como(externo)).from("plan_bloques").insert(bloqueDe(version)).select("id");
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const { data: bloques } = await admin.from("plan_bloques").select("id").eq("version_id", version);
    expect(bloques).toEqual([]);
  });

  it("A2: un externo no envía un plan a su nombre", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    const version = await versionConBloqueDe(externo);
    const { error } = await (await como(externo)).rpc("enviar_plan", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });
});

// Decisión 2 de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md §15):
// el gerente y el director dejan de crear su propio plan; siguen creando y
// editando el de su equipo, como en la rebanada 4.
describe("solo el ejecutivo crea su propio plan; el superior sigue con el de su equipo (decisión 2)", () => {
  it.each([
    ["un gerente", () => gerente],
    ["un Director Regional", () => director],
  ])("%s no crea un plan propio", async (_quien, u) => {
    const { data, error } = await (await como(u())).from("plan_versiones").insert({ semana: SEMANA }).select("id");
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(data).toBeNull();
    const { data: quedo } = await admin.from("plan_versiones").select("id").eq("ejecutivo_id", u().id);
    expect(quedo).toEqual([]);
  });

  it.each([
    ["su gerente", () => gerente],
    ["el Director Regional de su organización", () => director],
  ])("(no regresión) %s crea el plan de un ejecutivo de su equipo y le agrega y cambia un bloque", async (_quien, u) => {
    const c = await como(u());
    const { data, error } = await c.from("plan_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id }).select("id").single();
    expect(error).toBeNull();
    const version = (data as { id: string }).id;
    const bloque = await nuevoBloque(c, version);
    const cambio = await c.from("plan_bloques").update({ donde: "CAMPO" }).eq("id", bloque).select("id");
    expect(cambio.error).toBeNull();
    expect(cambio.data).toHaveLength(1);
    expect(await bloqueAdmin(bloque)).toMatchObject({ donde: "CAMPO" });
  });
});
