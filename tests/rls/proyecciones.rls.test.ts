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

describe("gerente y director solo leen (la edición es la rebanada 4)", () => {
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
  ])("%s no agrega, edita ni borra filas del ejecutivo", async (_quien, u) => {
    const c = await como(u());
    const insertar = await c.from("proyeccion_filas").insert(filaDe(version));
    expect(insertar.error?.code).toBe(PERMISO_DENEGADO);

    const editar = await c.from("proyeccion_filas").update({ cierre: 90 }).eq("id", filaId).select("id");
    expect(editar.data ?? []).toEqual([]);
    const borrar = await c.from("proyeccion_filas").delete().eq("id", filaId).select("id");
    expect(borrar.data ?? []).toEqual([]);
    expect(await filaAdmin(filaId)).toMatchObject({ cierre: 40 });

    const crearVersion = await c.from("proyeccion_versiones").insert({ semana: LUNES_SIGUIENTE, numero: 1, ejecutivo_id: ejecutivo.id });
    expect(crearVersion.error?.code).toBe(PERMISO_DENEGADO);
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
