// Rebanada 1, «Proyección guardada»: RLS y reglas en la base de
// public.proyeccion_versiones y public.proyeccion_filas.
// Plan: C:\dev\informes\rebanada1_proyeccion_guardada.md (decisiones de Fernando del 10/12/2026):
// - Solo el ejecutivo DUEÑO escribe. Su gerente (cadena de mando) y el Director
//   Regional de su organización solo LEEN. La bandera Sistemas no da acceso.
// - El inversionista es un prospecto ACTIVO del dueño (NO_INTERESADO permitido,
//   repetido permitido). Fecha de lunes a viernes de la semana de la versión.
//   % de cierre de 0 a 100 de 10 en 10. Cantidad > 0.
// - Una versión enviada se congela; para cambiarla se crea una versión nueva.
// Datos sintéticos; todo se borra en afterEach con el administrador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Registro, comoAdmin, type UsuarioCreado } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO, UNICO_VIOLADO } from "./ayudas";
import { comoAnonimo, iniciarSesion, iniciarSesionConFactor } from "./clientes";
import { sumarDias } from "../../src/aplicacion/pipeline/semana";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";

const admin = comoAdmin();
const reg = new Registro(admin);

// La base solo acepta versiones de la semana del plan (la siguiente, en hora de
// la Ciudad de México): las fechas salen de ahí, no de un calendario fijo.
const SEMANA = semanaDelPlan(new Date()).lunes;
const MARTES = sumarDias(SEMANA, 1);
const JUEVES = sumarDias(SEMANA, 3);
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
let prospecto: string;
let prospectoNoInteresado: string;
let prospectoArchivado: string;
let prospectoDelCompanero: string;

const como = (u: UsuarioCreado): Promise<SupabaseClient> => iniciarSesionConFactor(u.correo, u.contrasena, admin);

beforeEach(async () => {
  const org = await reg.crearOrganizacion("Proyeccion");
  const suc = await reg.crearSucursal(org, "Proyeccion");
  const suc2 = await reg.crearSucursal(org, "Proyeccion 2");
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

  prospecto = await reg.crearProspecto({ ejecutivoId: ejecutivo.id });
  prospectoNoInteresado = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, estatus: "NO_INTERESADO" });
  prospectoArchivado = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, archivado: true });
  prospectoDelCompanero = await reg.crearProspecto({ ejecutivoId: companero.id });
});

afterEach(async () => {
  // Las filas cuelgan de su versión (on delete cascade); las versiones, del
  // usuario y de los prospectos (restrict): se borran antes que el Registro.
  // El administrador puede borrar también versiones enviadas (limpieza).
  let errorProyecciones: string | null = null;
  try {
    if (reg.usuarios.length > 0) {
      const { error } = await admin.from("proyeccion_versiones").delete().in("ejecutivo_id", reg.usuarios);
      if (error) errorProyecciones = error.message;
    }
  } finally {
    // El Registro se limpia siempre, aunque falle el borrado de las proyecciones.
    await reg.limpiar();
  }
  if (errorProyecciones !== null) throw new Error(`No se pudieron borrar las proyecciones de prueba: ${errorProyecciones}`);
});

async function nuevaVersion(cliente: SupabaseClient, numero = 1, semana = SEMANA): Promise<string> {
  const { data, error } = await cliente.from("proyeccion_versiones").insert({ semana, numero }).select("id").single();
  if (error) throw new Error(`No se pudo crear la versión: ${error.message}`);
  return data.id as string;
}

const filaDe = (versionId: string, cambios: Record<string, unknown> = {}) => ({
  version_id: versionId,
  prospecto_id: prospecto,
  fecha: MARTES,
  cantidad: "150000.50",
  cierre: 40,
  ...cambios,
});

async function nuevaFila(cliente: SupabaseClient, versionId: string, cambios: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await cliente.from("proyeccion_filas").insert(filaDe(versionId, cambios)).select("id").single();
  if (error) throw new Error(`No se pudo crear la fila: ${error.message}`);
  return data.id as string;
}

async function enviar(versionId: string): Promise<void> {
  const { error } = await admin.from("proyeccion_versiones").update({ estado: "enviada", enviada_en: new Date().toISOString() }).eq("id", versionId);
  if (error) throw new Error(`No se pudo marcar la versión como enviada: ${error.message}`);
}

async function filaAdmin(id: string) {
  const { data, error } = await admin.from("proyeccion_filas").select("cantidad, cierre, fecha, prospecto_id").eq("id", id).single();
  if (error) throw new Error(error.message);
  return data;
}

describe("el dueño escribe su proyección", () => {
  it("crea la versión (borrador, a su nombre), agrega, lee, edita y borra filas", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { data: version } = await admin.from("proyeccion_versiones").select("ejecutivo_id, estado, numero").eq("id", v).single();
    expect(version).toEqual({ ejecutivo_id: ejecutivo.id, estado: "borrador", numero: 1 });

    const f = await nuevaFila(c, v);
    const leidas = await c.from("proyeccion_filas").select("id").eq("version_id", v);
    expect(leidas.error).toBeNull();
    expect(leidas.data?.map((x) => x.id)).toEqual([f]);

    const editada = await c.from("proyeccion_filas").update({ cierre: 70, cantidad: "1.00" }).eq("id", f).select("id");
    expect(editada.error).toBeNull();
    expect(editada.data).toHaveLength(1);
    expect(await filaAdmin(f)).toMatchObject({ cierre: 70, cantidad: 1 });

    const borrada = await c.from("proyeccion_filas").delete().eq("id", f).select("id");
    expect(borrada.error).toBeNull();
    expect(borrada.data).toHaveLength(1);
  });

  it("prospecto NO_INTERESADO y el mismo prospecto dos veces en la semana: se aceptan", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    await nuevaFila(c, v, { prospecto_id: prospectoNoInteresado });
    await nuevaFila(c, v);
    await nuevaFila(c, v, { fecha: JUEVES });
    const { data } = await admin.from("proyeccion_filas").select("id").eq("version_id", v);
    expect(data).toHaveLength(3);
  });

  it("el 0% y el 100% son válidos; lunes y viernes también", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    await nuevaFila(c, v, { cierre: 0, fecha: SEMANA });
    await nuevaFila(c, v, { cierre: 100, fecha: VIERNES });
  });

  it("no crea una versión a nombre de otra persona", async () => {
    const c = await como(ejecutivo);
    const { error } = await c.from("proyeccion_versiones").insert({ semana: SEMANA, numero: 1, ejecutivo_id: companero.id });
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });

  it("no pasa su versión a otra persona", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("proyeccion_versiones").update({ ejecutivo_id: companero.id }).eq("id", v);
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const { data } = await admin.from("proyeccion_versiones").select("ejecutivo_id").eq("id", v).single();
    expect(data?.ejecutivo_id).toBe(ejecutivo.id);
  });

  it("un solo borrador por persona y semana", async () => {
    const c = await como(ejecutivo);
    await nuevaVersion(c, 1);
    const { error } = await c.from("proyeccion_versiones").insert({ semana: SEMANA, numero: 2 });
    expect(error?.code).toBe(UNICO_VIOLADO);
  });

  it("la semana de una versión es un lunes", async () => {
    const c = await como(ejecutivo);
    const { error } = await c.from("proyeccion_versiones").insert({ semana: MARTES, numero: 1 });
    expect(error?.code).toBe(CHECK_VIOLADO);
  });
});

describe("reglas de cada fila, en la base", () => {
  it.each([
    ["sábado de la semana", { fecha: SABADO }],
    ["viernes de la semana anterior", { fecha: VIERNES_ANTERIOR }],
    ["sin fecha", { fecha: null }],
    ["% que no es de 10 en 10", { cierre: 35 }],
    ["% mayor que 100", { cierre: 110 }],
    ["% negativo", { cierre: -10 }],
    ["cantidad 0", { cantidad: "0" }],
    ["cantidad negativa", { cantidad: "-1" }],
  ])("rechaza %s", async (_caso, cambio) => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("proyeccion_filas").insert(filaDe(v, cambio));
    expect(error?.code === CHECK_VIOLADO || error?.code === "23502").toBe(true);
  });

  it.each([
    ["un prospecto de otra persona", () => prospectoDelCompanero],
    ["un prospecto archivado", () => prospectoArchivado],
  ])("rechaza %s como inversionista", async (_caso, cual) => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("proyeccion_filas").insert(filaDe(v, { prospecto_id: cual() }));
    expect(error?.code).toBe(CHECK_VIOLADO);
  });

  it("no mueve una fila a la versión de otra persona", async () => {
    const cEjecutivo = await como(ejecutivo);
    const cCompanero = await como(companero);
    const v = await nuevaVersion(cEjecutivo);
    const ajena = await nuevaVersion(cCompanero);
    const f = await nuevaFila(cEjecutivo, v);
    const r = await cEjecutivo.from("proyeccion_filas").update({ version_id: ajena }).eq("id", f).select("id");
    expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    const { data } = await admin.from("proyeccion_filas").select("version_id").eq("id", f).single();
    expect(data?.version_id).toBe(v);
  });
});

describe("quién ve la proyección", () => {
  let version: string;
  let filaId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    filaId = await nuevaFila(c, version);
  });

  it.each([
    ["el gerente del ejecutivo", () => gerente],
    ["el Director Regional de su organización", () => director],
  ])("%s ve la versión y la fila", async (_quien, u) => {
    const c = await como(u());
    const versiones = await c.from("proyeccion_versiones").select("id").eq("id", version);
    const filas = await c.from("proyeccion_filas").select("id").eq("id", filaId);
    expect(versiones.data?.map((x) => x.id)).toEqual([version]);
    expect(filas.data?.map((x) => x.id)).toEqual([filaId]);
  });

  it.each([
    ["un compañero de la misma sucursal", () => companero],
    ["un gerente que no es su jefe", () => otroGerente],
    ["un Director Regional de otra organización", () => directorAjeno],
    ["alguien con la bandera Sistemas (no da acceso)", () => sistemas],
  ])("%s no ve nada", async (_quien, u) => {
    const c = await como(u());
    const versiones = await c.from("proyeccion_versiones").select("id").eq("id", version);
    const filas = await c.from("proyeccion_filas").select("id").eq("id", filaId);
    expect(versiones.error).toBeNull();
    expect(versiones.data).toEqual([]);
    expect(filas.data).toEqual([]);
  });

  it("anon no ve nada", async () => {
    const c = comoAnonimo();
    const versiones = await c.from("proyeccion_versiones").select("id");
    const filas = await c.from("proyeccion_filas").select("id");
    expect(versiones.data ?? []).toEqual([]);
    expect(filas.data ?? []).toEqual([]);
  });

  it("el dueño sin segundo factor (aal1) no ve nada", async () => {
    const c = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    const { data, error } = await c.from("proyeccion_filas").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

// Vista de equipo (rebanada 6, T4; C:\dev\informes\vista_equipo_plan.md §4.2).
// La sección de Inicio lee la proyección del equipo con la sesión: estas pruebas
// fijan quién más la ve. Nacen en verde; la mutación M-1 a M-4
// (scripts/mutacion.mjs) comprueba que fallan por la razón correcta.
describe("vista de equipo: quién más ve la proyección (rebanada 6)", () => {
  let version: string;
  let filaId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    filaId = await nuevaFila(c, version);
  });

  async function veNada(c: SupabaseClient) {
    const versiones = await c.from("proyeccion_versiones").select("id").eq("id", version);
    const filas = await c.from("proyeccion_filas").select("id").eq("id", filaId);
    expect(versiones.error).toBeNull();
    expect(versiones.data).toEqual([]);
    expect(filas.error).toBeNull();
    expect(filas.data).toEqual([]);
  }

  it("S1: un EXTERNO patrocinado por el ejecutivo no ve su proyección", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    await veNada(await como(externo));
  });

  it("S2: un EXTERNO bajo el gerente no ve la proyección de los ejecutivos de ese gerente", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(gerente), rol: "EXTERNO", jefeId: gerente.id });
    await veNada(await como(externo));
  });

  it("S5: el gerente ve la proyección de un ejecutivo suyo de otra sucursal (E6); el gerente de esa sucursal no", async () => {
    const e6 = await reg.crearUsuario({ sucursalId: await sucursalDe(otroGerente), jefeId: gerente.id });
    const versionE6 = await nuevaVersion(await como(e6));

    const g1 = await (await como(gerente)).from("proyeccion_versiones").select("id").eq("id", versionE6);
    expect(g1.data?.map((x) => x.id)).toEqual([versionE6]);

    const g2 = await (await como(otroGerente)).from("proyeccion_versiones").select("id").eq("id", versionE6);
    expect(g2.error).toBeNull();
    expect(g2.data).toEqual([]);
  });
});

describe("el gerente y el director editan la proyección de su equipo (rebanada 4)", () => {
  let version: string;
  let filaId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    filaId = await nuevaFila(c, version);
  });

  it.each([
    ["el gerente", () => gerente],
    ["el Director Regional", () => director],
  ])("%s agrega, edita y borra filas del borrador del ejecutivo", async (_quien, u) => {
    const c = await como(u());
    const insertar = await c.from("proyeccion_filas").insert(filaDe(version, { fecha: JUEVES })).select("id").single();
    expect(insertar.error).toBeNull();

    const editar = await c.from("proyeccion_filas").update({ cierre: 90 }).eq("id", filaId).select("id");
    expect(editar.error).toBeNull();
    expect(editar.data).toHaveLength(1);
    expect(await filaAdmin(filaId)).toMatchObject({ cierre: 90 });

    const borrar = await c.from("proyeccion_filas").delete().eq("id", filaId).select("id");
    expect(borrar.error).toBeNull();
    expect(borrar.data).toHaveLength(1);
  });

  it.each([
    ["el gerente", () => gerente],
    ["el Director Regional", () => director],
  ])("%s crea la versión del ejecutivo: queda a nombre del ejecutivo, número 1, borrador", async (_quien, u) => {
    // Sin versión previa: el beforeEach creó una; el administrador la quita.
    const quitar = await admin.from("proyeccion_versiones").delete().eq("id", version);
    if (quitar.error) throw new Error(quitar.error.message);
    const c = await como(u());
    const { data, error } = await c.from("proyeccion_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id }).select("id").single();
    expect(error).toBeNull();
    const { data: creada } = await admin.from("proyeccion_versiones").select("ejecutivo_id, estado, numero").eq("id", (data as { id: string }).id).single();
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

describe("el superior edita la proyección de su equipo: ámbito e inversionista", () => {
  it("el inversionista es un prospecto del ejecutivo, no del gerente", async () => {
    const version = await nuevaVersion(await como(ejecutivo));
    const prospectoDelGerente = await reg.crearProspecto({ ejecutivoId: gerente.id });
    const c = await como(gerente);

    const delEjecutivo = await c.from("proyeccion_filas").insert(filaDe(version)).select("id").single();
    expect(delEjecutivo.error).toBeNull();

    const delGerente = await c.from("proyeccion_filas").insert(filaDe(version, { prospecto_id: prospectoDelGerente }));
    expect(delGerente.error?.code).toBe(CHECK_VIOLADO);
    expect(delGerente.error?.message).toMatch(/prospecto activo del pipeline del dueño/);
  });

  it("el director edita a un ejecutivo de otra sucursal de su organización; el gerente de otra cadena no", async () => {
    const lejano = await reg.crearUsuario({ sucursalId: await sucursalDe(otroGerente), jefeId: otroGerente.id });
    const prospectoLejano = await reg.crearProspecto({ ejecutivoId: lejano.id });
    const version = await nuevaVersion(await como(lejano));

    const delDirector = await (await como(director)).from("proyeccion_filas").insert(filaDe(version, { prospecto_id: prospectoLejano })).select("id").single();
    expect(delDirector.error).toBeNull();

    const delGerente = await (await como(gerente)).from("proyeccion_filas").insert(filaDe(version, { prospecto_id: prospectoLejano }));
    expect(delGerente.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("fuera del ámbito no se edita la proyección", () => {
  let version: string;
  let filaId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    filaId = await nuevaFila(c, version);
  });

  it.each([
    ["otro gerente (otra cadena de mando)", () => otroGerente],
    ["el director de otra organización", () => directorAjeno],
    ["un compañero ejecutivo", () => companero],
    ["un usuario con la bandera Sistemas", () => sistemas],
  ])("%s no agrega, edita ni borra filas, ni crea la versión del ejecutivo", async (_quien, u) => {
    const c = await como(u());
    const insertar = await c.from("proyeccion_filas").insert(filaDe(version, { fecha: JUEVES }));
    expect(insertar.error?.code).toBe(PERMISO_DENEGADO);

    const editar = await c.from("proyeccion_filas").update({ cierre: 90 }).eq("id", filaId).select("id");
    expect(editar.data ?? []).toEqual([]);
    const borrar = await c.from("proyeccion_filas").delete().eq("id", filaId).select("id");
    expect(borrar.data ?? []).toEqual([]);
    expect(await filaAdmin(filaId)).toMatchObject({ cierre: 40 });

    const quitar = await admin.from("proyeccion_versiones").delete().eq("id", version);
    if (quitar.error) throw new Error(quitar.error.message);
    const crear = await c.from("proyeccion_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id });
    expect(crear.error?.code).toBe(PERMISO_DENEGADO);
  });

  it("ni el gerente ni el director editan a un ejecutivo inactivo", async () => {
    const inactivo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), jefeId: gerente.id });
    const prospectoInactivo = await reg.crearProspecto({ ejecutivoId: inactivo.id });
    const suya = await nuevaVersion(await como(inactivo));
    const baja = await admin.from("usuarios").update({ activo: false }).eq("id", inactivo.id);
    if (baja.error) throw new Error(baja.error.message);

    for (const u of [gerente, director]) {
      const { error } = await (await como(u)).from("proyeccion_filas").insert(filaDe(suya, { prospecto_id: prospectoInactivo }));
      expect(error?.code).toBe(PERMISO_DENEGADO);
    }
  });

  it("el director no edita la proyección de un gerente (solo se edita a ejecutivos)", async () => {
    const prospectoDelGerente = await reg.crearProspecto({ ejecutivoId: gerente.id });
    // Decisión 2 (15/12/2026): el gerente ya no crea su proyección; la versión la crea el administrador.
    const delGerente = await versionDe(gerente);
    const c = await como(director);
    const { error } = await c.from("proyeccion_filas").insert(filaDe(delGerente, { prospecto_id: prospectoDelGerente }));
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const crear = await c.from("proyeccion_versiones").insert({ semana: SEMANA, ejecutivo_id: otroGerente.id });
    expect(crear.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("el superior no envía ni toca lo enviado", () => {
  it.each([
    ["el gerente", () => gerente],
    ["el Director Regional", () => director],
  ])("%s no envía la proyección del ejecutivo y no cambia una versión enviada", async (_quien, u) => {
    const delEjecutivo = await como(ejecutivo);
    const version = await nuevaVersion(delEjecutivo);
    const filaId = await nuevaFila(delEjecutivo, version);
    const c = await como(u());

    const envio = await c.rpc("enviar_proyeccion", { p_version: version });
    expect(envio.error?.code).toBe(PERMISO_DENEGADO);
    expect(envio.error?.message).toMatch(/dueño/);
    expect((await admin.from("proyeccion_versiones").select("estado").eq("id", version).single()).data).toEqual({ estado: "borrador" });

    await enviar(version);
    const insertar = await c.from("proyeccion_filas").insert(filaDe(version, { fecha: JUEVES }));
    expect(insertar.error?.code).toBe(CHECK_VIOLADO);
    expect(insertar.error?.message).toMatch(/^proyeccion_version_enviada/);
    const editar = await c.from("proyeccion_filas").update({ cierre: 90 }).eq("id", filaId);
    expect(editar.error?.code).toBe(CHECK_VIOLADO);
    expect(await filaAdmin(filaId)).toMatchObject({ cierre: 40 });
  });
});

describe("rastro: la base guarda quién creó y quién cambió la proyección", () => {
  async function rastroFila(id: string) {
    const { data, error } = await admin.from("proyeccion_filas").select("creado_por, actualizado_por, creado_en, actualizado_en").eq("id", id).single();
    if (error) throw new Error(error.message);
    return data as { creado_por: string | null; actualizado_por: string | null; creado_en: string; actualizado_en: string };
  }

  it("la fila que agrega el gerente queda a su nombre; al editarla el ejecutivo cambian actualizado_por y la fecha, no creado_por", async () => {
    const version = await nuevaVersion(await como(ejecutivo));
    const filaId = await nuevaFila(await como(gerente), version);
    const creada = await rastroFila(filaId);
    expect(creada).toMatchObject({ creado_por: gerente.id, actualizado_por: gerente.id });

    const editar = await (await como(ejecutivo)).from("proyeccion_filas").update({ cierre: 70 }).eq("id", filaId).select("id");
    expect(editar.error).toBeNull();
    const editada = await rastroFila(filaId);
    expect(editada).toMatchObject({ creado_por: gerente.id, actualizado_por: ejecutivo.id, creado_en: creada.creado_en });
    expect(new Date(editada.actualizado_en).getTime()).toBeGreaterThan(new Date(creada.actualizado_en).getTime());
  });

  it("la versión que crea el gerente para su ejecutivo guarda quién la creó", async () => {
    const { data, error } = await (await como(gerente)).from("proyeccion_versiones").insert({ semana: SEMANA, ejecutivo_id: ejecutivo.id }).select("id").single();
    expect(error).toBeNull();
    const { data: v } = await admin.from("proyeccion_versiones").select("ejecutivo_id, creado_por, actualizado_por").eq("id", (data as { id: string }).id).single();
    expect(v).toEqual({ ejecutivo_id: ejecutivo.id, creado_por: gerente.id, actualizado_por: gerente.id });
  });

  it("el cliente no puede escribir creado_por ni actualizado_por", async () => {
    const c = await como(ejecutivo);
    const version = await nuevaVersion(c);
    const filaId = await nuevaFila(c, version);
    const insertar = await c.from("proyeccion_filas").insert(filaDe(version, { creado_por: companero.id }));
    expect(insertar.error?.code).toBe(PERMISO_DENEGADO);
    const editar = await c.from("proyeccion_filas").update({ actualizado_por: companero.id }).eq("id", filaId);
    expect(editar.error?.code).toBe(PERMISO_DENEGADO);
    const crear = await (await como(companero)).from("proyeccion_versiones").insert({ semana: SEMANA, creado_por: ejecutivo.id });
    expect(crear.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("una versión enviada se congela", () => {
  let version: string;
  let filaId: string;
  let c: SupabaseClient;

  beforeEach(async () => {
    c = await como(ejecutivo);
    version = await nuevaVersion(c);
    filaId = await nuevaFila(c, version);
    await enviar(version);
  });

  it("el dueño ya no agrega, edita ni borra filas", async () => {
    expect((await c.from("proyeccion_filas").insert(filaDe(version))).error?.code).toBe(CHECK_VIOLADO);
    expect((await c.from("proyeccion_filas").update({ cierre: 90 }).eq("id", filaId)).error?.code).toBe(CHECK_VIOLADO);
    expect((await c.from("proyeccion_filas").delete().eq("id", filaId)).error?.code).toBe(CHECK_VIOLADO);
    expect(await filaAdmin(filaId)).toMatchObject({ cierre: 40 });
  });

  it("el dueño no la regresa a borrador ni le cambia la semana", async () => {
    // Bloqueado por el permiso (42501) o por el disparador de congelado (23514).
    for (const cambio of [{ estado: "borrador" }, { semana: LUNES_SIGUIENTE }]) {
      const { error } = await c.from("proyeccion_versiones").update(cambio).eq("id", version);
      expect([PERMISO_DENEGADO, CHECK_VIOLADO]).toContain(error?.code);
    }
    const { data } = await admin.from("proyeccion_versiones").select("estado, semana").eq("id", version).single();
    expect(data).toEqual({ estado: "enviada", semana: SEMANA });
  });

  it("para cambiarla se crea la versión 2 (borrador) de la misma semana; las dos quedan visibles", async () => {
    const v2 = await nuevaVersion(c, 2);
    await nuevaFila(c, v2, { cierre: 90 });
    const { data } = await c.from("proyeccion_versiones").select("id, numero, estado").eq("semana", SEMANA).order("numero");
    expect(data).toEqual([
      { id: version, numero: 1, estado: "enviada" },
      { id: v2, numero: 2, estado: "borrador" },
    ]);
  });

  it("el número lo pone la base: pedir el 1 cuando ya existe la 1 enviada da la 2", async () => {
    const { data, error } = await c.from("proyeccion_versiones").insert({ semana: SEMANA, numero: 1 }).select("numero").single();
    expect(error).toBeNull();
    expect(data?.numero).toBe(2);
  });
});

// Hueco de seguridad de la migración 20261210120000 (revisión del 10/12/2026):
// llamando directo a la base, el dueño podía marcar su borrador como enviada,
// crear versiones de cualquier lunes y elegir el número de versión. La semana y
// el número los pone la base; el envío solo pasa por public.enviar_proyeccion.
describe("candados de versiones: el dueño no decide estado, semana ni número", () => {
  it("el dueño no pasa su borrador a enviada con un UPDATE directo", async () => {
    const c = await como(ejecutivo);
    const v = await nuevaVersion(c);
    const { error } = await c.from("proyeccion_versiones").update({ estado: "enviada" }).eq("id", v);
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const { data } = await admin.from("proyeccion_versiones").select("estado, enviada_en").eq("id", v).single();
    expect(data).toEqual({ estado: "borrador", enviada_en: null });
  });

  it("el número de versión lo asigna la base: pide el 7 y queda el 1", async () => {
    const c = await como(ejecutivo);
    const { data, error } = await c.from("proyeccion_versiones").insert({ semana: SEMANA, numero: 7 }).select("numero").single();
    expect(error).toBeNull();
    expect(data?.numero).toBe(1);
  });

  it("sin semana, la base pone la de la semana del plan", async () => {
    const c = await como(ejecutivo);
    const { data, error } = await c.from("proyeccion_versiones").insert({ numero: 1 }).select("semana, numero").single();
    expect(error).toBeNull();
    expect(data).toEqual({ semana: SEMANA, numero: 1 });
  });

  it.each([
    ["el lunes siguiente a la semana del plan", () => LUNES_SIGUIENTE],
    ["el lunes anterior a la semana del plan", () => LUNES_ANTERIOR],
  ])("rechaza una versión para %s", async (_caso, lunes) => {
    const c = await como(ejecutivo);
    const { error } = await c.from("proyeccion_versiones").insert({ semana: lunes(), numero: 1 });
    expect(error?.code).toBe(CHECK_VIOLADO);
    const { data } = await admin.from("proyeccion_versiones").select("id").eq("ejecutivo_id", ejecutivo.id);
    expect(data).toEqual([]);
  });
});

describe("enviar_proyeccion: el único camino de borrador a enviada", () => {
  let version: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    await nuevaFila(c, version);
  });

  const estadoDe = async (id: string) => {
    const { data, error } = await admin.from("proyeccion_versiones").select("estado, enviada_en").eq("id", id).single();
    if (error) throw new Error(error.message);
    return data as { estado: string; enviada_en: string | null };
  };

  it("el dueño envía su borrador de la semana del plan; la hora la pone la base", async () => {
    const c = await como(ejecutivo);
    const { error } = await c.rpc("enviar_proyeccion", { p_version: version });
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
  ])("%s no la envía", async (_quien, u) => {
    const c = await como(u());
    const { error } = await c.rpc("enviar_proyeccion", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("el dueño sin segundo factor (aal1) no la envía", async () => {
    const c = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    const { error } = await c.rpc("enviar_proyeccion", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("anon no la envía", async () => {
    const { error } = await comoAnonimo().rpc("enviar_proyeccion", { p_version: version });
    expect(error).not.toBeNull();
    expect((await estadoDe(version)).estado).toBe("borrador");
  });

  it("una versión ya enviada no se vuelve a enviar", async () => {
    const c = await como(ejecutivo);
    expect((await c.rpc("enviar_proyeccion", { p_version: version })).error).toBeNull();
    const { error } = await c.rpc("enviar_proyeccion", { p_version: version });
    expect(error?.code).toBe(CHECK_VIOLADO);
  });

  it("no envía una versión que no es de la semana del plan", async () => {
    // Solo el administrador puede crear una versión de otra semana (preparación de la prueba).
    const { data, error: errorAdmin } = await admin
      .from("proyeccion_versiones")
      .insert({ ejecutivo_id: ejecutivo.id, semana: LUNES_SIGUIENTE, numero: 1 })
      .select("id")
      .single();
    if (errorAdmin) throw new Error(errorAdmin.message);
    const otra = (data as { id: string }).id;
    const c = await como(ejecutivo);
    const { error } = await c.rpc("enviar_proyeccion", { p_version: otra });
    expect(error?.code).toBe(CHECK_VIOLADO);
    expect((await estadoDe(otra)).estado).toBe("borrador");
  });
});

describe("una versión enviada no la cambia nadie más que el administrador", () => {
  let version: string;
  let filaId: string;

  beforeEach(async () => {
    const c = await como(ejecutivo);
    version = await nuevaVersion(c);
    filaId = await nuevaFila(c, version);
    await enviar(version);
  });

  it.each([
    ["el dueño", () => ejecutivo],
    ["su gerente", () => gerente],
    ["el Director Regional de su organización", () => director],
  ])("%s no cambia la versión ni sus filas", async (_quien, u) => {
    const c = await como(u());
    for (const cambio of [{ estado: "borrador" }, { semana: LUNES_SIGUIENTE }]) {
      const r = await c.from("proyeccion_versiones").update(cambio).eq("id", version).select("id");
      expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    }
    const ins = await c.from("proyeccion_filas").insert(filaDe(version));
    expect(ins.error).not.toBeNull();
    const upd = await c.from("proyeccion_filas").update({ cierre: 90 }).eq("id", filaId).select("id");
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    const del = await c.from("proyeccion_filas").delete().eq("id", filaId).select("id");
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);

    const { data } = await admin.from("proyeccion_versiones").select("estado, semana").eq("id", version).single();
    expect(data).toEqual({ estado: "enviada", semana: SEMANA });
    expect(await filaAdmin(filaId)).toMatchObject({ cierre: 40 });
  });

  it("el administrador sí puede borrarla (limpieza de pruebas)", async () => {
    const { error } = await admin.from("proyeccion_versiones").delete().eq("id", version);
    expect(error).toBeNull();
    const { data } = await admin.from("proyeccion_filas").select("id").eq("id", filaId);
    expect(data).toEqual([]);
  });
});

// Decisiones de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md §12):
// A1, solo un EJECUTIVO envía su proyección; A2, un EXTERNO no crea ni envía
// proyección. Las versiones de los envíos las crea el administrador, para que
// cada prueba mida solo la regla de envío.
async function versionDe(u: UsuarioCreado): Promise<string> {
  const { data, error } = await admin.from("proyeccion_versiones").insert({ ejecutivo_id: u.id, semana: SEMANA, numero: 1 }).select("id").single();
  if (error) throw new Error(`No se pudo crear la versión de prueba: ${error.message}`);
  return (data as { id: string }).id;
}

async function estadoDeVersion(id: string): Promise<string> {
  const { data, error } = await admin.from("proyeccion_versiones").select("estado").eq("id", id).single();
  if (error) throw new Error(error.message);
  return (data as { estado: string }).estado;
}

describe("solo el ejecutivo envía su proyección; el externo no tiene proyección (A1, A2)", () => {
  it("un ejecutivo sigue pudiendo enviar su proyección", async () => {
    const version = await versionDe(ejecutivo);
    const { error } = await (await como(ejecutivo)).rpc("enviar_proyeccion", { p_version: version });
    expect(error).toBeNull();
    expect(await estadoDeVersion(version)).toBe("enviada");
  });

  it.each([
    ["un gerente", () => gerente],
    ["un Director Regional", () => director],
  ])("A1: %s no envía su propia proyección", async (_quien, u) => {
    const version = await versionDe(u());
    const { error } = await (await como(u())).rpc("enviar_proyeccion", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(await estadoDeVersion(version)).toBe("borrador");
  });

  it("A2: un externo no crea una versión de proyección", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    const { data, error } = await (await como(externo)).from("proyeccion_versiones").insert({ semana: SEMANA, numero: 1 }).select("id");
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(data).toBeNull();
    const { data: quedo } = await admin.from("proyeccion_versiones").select("id").eq("ejecutivo_id", externo.id);
    expect(quedo).toEqual([]);
  });

  it("A2: un externo no agrega filas a una versión a su nombre", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    const suProspecto = await reg.crearProspecto({ ejecutivoId: externo.id });
    const version = await versionDe(externo);
    const { error } = await (await como(externo)).from("proyeccion_filas").insert(filaDe(version, { prospecto_id: suProspecto })).select("id");
    expect(error?.code).toBe(PERMISO_DENEGADO);
    const { data: filas } = await admin.from("proyeccion_filas").select("id").eq("version_id", version);
    expect(filas).toEqual([]);
  });

  it("A2: un externo no envía una proyección a su nombre", async () => {
    const externo = await reg.crearUsuario({ sucursalId: await sucursalDe(ejecutivo), rol: "EXTERNO", jefeId: ejecutivo.id });
    const version = await versionDe(externo);
    const { error } = await (await como(externo)).rpc("enviar_proyeccion", { p_version: version });
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(await estadoDeVersion(version)).toBe("borrador");
  });
});

// Decisión 2 de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md §15):
// el gerente y el director dejan de crear su propia proyección; siguen creando
// y editando la de su equipo, como en la rebanada 4.
describe("solo el ejecutivo crea su propia proyección; el superior sigue con la de su equipo (decisión 2)", () => {
  it.each([
    ["un gerente", () => gerente],
    ["un Director Regional", () => director],
  ])("%s no crea una proyección propia", async (_quien, u) => {
    const { data, error } = await (await como(u())).from("proyeccion_versiones").insert({ semana: SEMANA, numero: 1 }).select("id");
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(data).toBeNull();
    const { data: quedo } = await admin.from("proyeccion_versiones").select("id").eq("ejecutivo_id", u().id);
    expect(quedo).toEqual([]);
  });

  it.each([
    ["su gerente", () => gerente],
    ["el Director Regional de su organización", () => director],
  ])("(no regresión) %s crea la proyección de un ejecutivo de su equipo y le agrega y cambia una fila", async (_quien, u) => {
    const c = await como(u());
    const { data, error } = await c.from("proyeccion_versiones").insert({ semana: SEMANA, numero: 1, ejecutivo_id: ejecutivo.id }).select("id").single();
    expect(error).toBeNull();
    const version = (data as { id: string }).id;
    const fila = await nuevaFila(c, version);
    const cambio = await c.from("proyeccion_filas").update({ cierre: 60 }).eq("id", fila).select("id");
    expect(cambio.error).toBeNull();
    expect(cambio.data).toHaveLength(1);
  });
});
