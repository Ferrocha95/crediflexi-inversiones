// Rebanada 7, tramo 2: RLS y reglas en la base de la cartera propia
// (public.cartera_clientes, public.cartera_inversiones y el historial de
// ejecutivo). Plan: C:\dev\informes\cartera_propia_plan.md §2, §3, §4, §6.1 y §8.
// Pruebas primero: se escriben antes de la migración y deben fallar porque las
// tablas todavía no existen.
//
// Reglas que se prueban (decisiones de Fernando del 16/12/2026):
// - EJECUTIVO y EXTERNO leen y escriben solo sus clientes.
// - GERENTE y DIRECTOR_REGIONAL leen los clientes de su cadena de mando
//   (jefe_id, privado.subordinados): el director no ve toda la organización.
//   No crean, no editan ni eliminan clientes, ni propios ni de su cadena.
// - Nadie borra: eliminar es archivar, y solo lo hace el dueño.
// - Ningún cliente cambia de ejecutivo por escritura directa: solo la
//   importación aprobada (tramo 8) lo cambia, y queda en el historial.
// - El folio lo asigna la base; un cliente sin folio no se guarda.
// - La guardia de CLABE, CURP y RFC (privado.parece_dato_sensible) rechaza
//   esos datos en las notas. Las columnas sensibles no existen.
// - Sesión aal2 obligatoria; un usuario inactivo no lee ni escribe.
// Datos sintéticos (@rls.test); todo se borra con el administrador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Registro, comoAdmin, sufijo, type UsuarioCreado } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO } from "./ayudas";
import { consultarCatalogo } from "./catalogo";
import { iniciarSesion, iniciarSesionConFactor } from "./clientes";
import { MARCA } from "./fixtures";

const admin = comoAdmin();
const reg = new Registro(admin);

/** Códigos de «la tabla no existe» (PostgREST y Postgres): solo los tolera la limpieza. */
const TABLA_INEXISTENTE = new Set(["PGRST205", "42P01"]);

// Valores sintéticos: tienen la forma del dato, no son de personas.
const CLABE = "002180701234567891";
const CURP = "GOMA800101HDFRRN09";
const RFC = "GOMA800101AB1";

const VENCE = "2027-06-30";

// Organización A:
//   director ─┬─ gerente ─┬─ ejecutivo ── externo ── externoRed
//             │           └─ companero
//             └─ gerente2 ── ejecutivo2
//   gerente3 (sin jefe) ── ejecutivo3   (misma organización, fuera de la cadena del director)
//   inactivo (ejecutivo de gerente, desactivado)
// Organización B: ajeno (ejecutivo).
let director: UsuarioCreado;
let gerente: UsuarioCreado;
let gerente2: UsuarioCreado;
let gerente3: UsuarioCreado;
let ejecutivo: UsuarioCreado;
let companero: UsuarioCreado;
let ejecutivo2: UsuarioCreado;
let ejecutivo3: UsuarioCreado;
let externo: UsuarioCreado;
let externoRed: UsuarioCreado;
let inactivo: UsuarioCreado;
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
  const org = await reg.crearOrganizacion("Cartera");
  const suc = await reg.crearSucursal(org, "Cartera");
  const suc2 = await reg.crearSucursal(org, "Cartera 2");
  director = await reg.crearUsuario({ sucursalId: suc, rol: "DIRECTOR_REGIONAL" });
  gerente = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE", jefeId: director.id });
  gerente2 = await reg.crearUsuario({ sucursalId: suc2, rol: "GERENTE", jefeId: director.id });
  gerente3 = await reg.crearUsuario({ sucursalId: suc2, rol: "GERENTE" });
  ejecutivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  companero = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  ejecutivo2 = await reg.crearUsuario({ sucursalId: suc2, jefeId: gerente2.id });
  ejecutivo3 = await reg.crearUsuario({ sucursalId: suc2, jefeId: gerente3.id });
  externo = await reg.crearUsuario({ sucursalId: suc, rol: "EXTERNO", jefeId: ejecutivo.id });
  externoRed = await reg.crearUsuario({ sucursalId: suc, rol: "EXTERNO", jefeId: externo.id });
  inactivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id, activo: false });
  const orgB = await reg.crearOrganizacion("Cartera Ajena");
  ajeno = await reg.crearUsuario({ sucursalId: await reg.crearSucursal(orgB, "Cartera Ajena") });
}, 180_000);

// Borra las filas de cartera de los usuarios de esta corrida (historial,
// inversiones y clientes, en ese orden). Solo tolera «la tabla no existe».
async function borrarCartera(): Promise<void> {
  if (reg.usuarios.length === 0) return;
  const clientes = await admin.from("cartera_clientes").select("id").in("ejecutivo_id", reg.usuarios);
  if (clientes.error) {
    if (TABLA_INEXISTENTE.has(clientes.error.code)) return;
    throw new Error(`No se pudieron leer los clientes de prueba: ${clientes.error.message}`);
  }
  const ids = clientes.data.map((c) => c.id as string);
  if (ids.length === 0) return;
  for (const [tabla, columna] of [
    ["cartera_historial_ejecutivo", "cliente_id"],
    ["cartera_inversiones", "cliente_id"],
    ["cartera_clientes", "id"],
  ] as const) {
    const { error } = await admin.from(tabla).delete().in(columna, ids);
    if (error && !TABLA_INEXISTENTE.has(error.code)) throw new Error(`No se pudo borrar ${tabla} de prueba: ${error.message}`);
  }
}

afterEach(borrarCartera);
afterAll(async () => {
  try {
    await borrarCartera();
  } finally {
    await reg.limpiar();
  }
}, 180_000);

const nombreCliente = () => `Cliente Sintético ${sufijo()} ${MARCA}`;

/** Cliente creado por el administrador a nombre de `dueno`. Devuelve id y folio. */
async function clienteDe(dueno: UsuarioCreado, extra: Record<string, unknown> = {}): Promise<{ id: string; folio: string }> {
  const { data, error } = await admin
    .from("cartera_clientes")
    .insert({ ejecutivo_id: dueno.id, nombre: nombreCliente(), telefono: "5500000201", ...extra })
    .select("id, folio")
    .single();
  if (error) throw new Error(`No se pudo crear el cliente de prueba: ${error.message}`);
  return { id: data.id as string, folio: data.folio as string };
}

/** Inversión creada por el administrador en el cliente `clienteId`. */
async function inversionDe(clienteId: string): Promise<string> {
  const { data, error } = await admin
    .from("cartera_inversiones")
    .insert({ cliente_id: clienteId, monto: "1000.00", fecha_vencimiento: VENCE })
    .select("id")
    .single();
  if (error) throw new Error(`No se pudo crear la inversión de prueba: ${error.message}`);
  return data.id as string;
}

/** Ids de clientes que `quien` lee entre los dados. */
async function leidos(quien: SupabaseClient, ids: readonly string[]): Promise<string[]> {
  const { data, error } = await quien.from("cartera_clientes").select("id").in("id", ids);
  if (error) throw new Error(`No se pudieron leer los clientes: ${error.message}`);
  return data.map((c) => c.id as string).sort();
}

async function ejecutivoActual(clienteId: string): Promise<string> {
  const { data, error } = await admin.from("cartera_clientes").select("ejecutivo_id").eq("id", clienteId).single();
  if (error) throw new Error(`No se pudo leer el cliente: ${error.message}`);
  return data.ejecutivo_id as string;
}

describe("dueños: el ejecutivo y el externo leen y escriben solo sus clientes", () => {
  it("R-1: el ejecutivo crea un cliente propio, la base le asigna folio y él lo lee", async () => {
    const yo = await como(ejecutivo);
    const { data, error } = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000202" }).select("id, folio, ejecutivo_id").single();
    expect(error).toBeNull();
    expect(data?.ejecutivo_id).toBe(ejecutivo.id);
    expect(String(data?.folio ?? "").trim()).not.toBe("");
    expect(await leidos(yo, [data!.id as string])).toEqual([data!.id]);
  });

  it("R-2: el externo crea un cliente propio y lo lee", async () => {
    const yo = await como(externo);
    const { data, error } = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000203" }).select("id, ejecutivo_id").single();
    expect(error).toBeNull();
    expect(data?.ejecutivo_id).toBe(externo.id);
    expect(await leidos(yo, [data!.id as string])).toEqual([data!.id]);
  });

  it("R-3: el ejecutivo no lee los clientes de otro ejecutivo", async () => {
    const delCompanero = await clienteDe(companero);
    expect(await leidos(await como(ejecutivo), [delCompanero.id])).toEqual([]);
  });

  it("R-4: el externo no lee los de su patrocinador ni los de su red; el de la red no lee los suyos", async () => {
    const delPatrocinador = await clienteDe(ejecutivo);
    const deLaRed = await clienteDe(externoRed);
    const delExterno = await clienteDe(externo);
    expect(await leidos(await como(externo), [delPatrocinador.id, deLaRed.id])).toEqual([]);
    expect(await leidos(await como(externoRed), [delExterno.id])).toEqual([]);
  });

  it("R-5: un usuario de otra organización no lee nada", async () => {
    const ids = [(await clienteDe(ejecutivo)).id, (await clienteDe(externo)).id];
    expect(await leidos(await como(ajeno), ids)).toEqual([]);
  });

  it("R-6: el ejecutivo no crea un cliente a nombre de otro", async () => {
    const { error } = await (await como(ejecutivo)).from("cartera_clientes").insert({ ejecutivo_id: companero.id, nombre: nombreCliente(), telefono: "5500000204" });
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });

  it("R-8: el ejecutivo no edita el cliente de otro (0 filas, el dato no cambia)", async () => {
    const delCompanero = await clienteDe(companero, { notas: "original" });
    const { data, error } = await (await como(ejecutivo)).from("cartera_clientes").update({ notas: "cambiada" }).eq("id", delCompanero.id).select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
    const { data: fila } = await admin.from("cartera_clientes").select("notas").eq("id", delCompanero.id).single();
    expect(fila?.notas).toBe("original");
  });
});

describe("historial: ningún cliente cambia de ejecutivo por escritura directa", () => {
  // Decisión de Fernando (16/12/2026): nadie cambia ejecutivo_id directamente.
  // Ni el dueño ni el administrador tienen update sobre esa columna (§4.2):
  // los dos reciben el mismo error de permiso. Solo la importación aprobada lo
  // cambia, y el historial siempre dice quién (cambiado_por) o por qué (motivo,
  // obligatorio cuando el alta la hace el sistema, sin usuario de sesión).
  it("R-7: ni el dueño ni el administrador cambian ejecutivo_id; el historial dice quién o por qué", async () => {
    const yo = await como(ejecutivo);
    const alta = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000211" }).select("id").single();
    expect(alta.error).toBeNull();
    const cliente = { id: alta.data!.id as string };
    const delDueno = await yo.from("cartera_clientes").update({ ejecutivo_id: companero.id }).eq("id", cliente.id).select("id");
    expect(delDueno.error?.code).toBe(PERMISO_DENEGADO);
    const delAdmin = await admin.from("cartera_clientes").update({ ejecutivo_id: companero.id }).eq("id", cliente.id).select("id");
    expect(delAdmin.error?.code).toBe(PERMISO_DENEGADO);
    expect(await ejecutivoActual(cliente.id)).toBe(ejecutivo.id);
    const historial = await admin
      .from("cartera_historial_ejecutivo")
      .select("ejecutivo_anterior_id, ejecutivo_nuevo_id, origen, cambiado_por, motivo")
      .eq("cliente_id", cliente.id);
    expect(historial.error).toBeNull();
    expect(historial.data).toEqual([
      { ejecutivo_anterior_id: null, ejecutivo_nuevo_id: ejecutivo.id, origen: "ALTA", cambiado_por: ejecutivo.id, motivo: null },
    ]);

    // Alta por un proceso del sistema (la llave de servicio, sin usuario de
    // sesión): cambiado_por queda vacío y el motivo es obligatorio.
    const delSistema = await clienteDe(ejecutivo);
    const historialSistema = await admin
      .from("cartera_historial_ejecutivo")
      .select("ejecutivo_anterior_id, ejecutivo_nuevo_id, origen, cambiado_por, motivo")
      .eq("cliente_id", delSistema.id);
    expect(historialSistema.error).toBeNull();
    expect(historialSistema.data).toHaveLength(1);
    expect(historialSistema.data![0]).toMatchObject({ ejecutivo_anterior_id: null, ejecutivo_nuevo_id: ejecutivo.id, origen: "ALTA", cambiado_por: null });
    expect(String(historialSistema.data![0].motivo ?? "").trim()).not.toBe("");
  });
});

describe("nadie borra: eliminar es archivar, y solo lo hace el dueño", () => {
  it("R-9: el dueño no borra su cliente ni su inversión; sí los archiva", async () => {
    const cliente = await clienteDe(ejecutivo);
    const inversion = await inversionDe(cliente.id);
    const yo = await como(ejecutivo);
    expect((await yo.from("cartera_inversiones").delete().eq("id", inversion).select("id")).error?.code).toBe(PERMISO_DENEGADO);
    expect((await yo.from("cartera_clientes").delete().eq("id", cliente.id).select("id")).error?.code).toBe(PERMISO_DENEGADO);
    const archivo = await yo.from("cartera_clientes").update({ archivado_en: new Date().toISOString() }).eq("id", cliente.id).select("id");
    expect(archivo.error).toBeNull();
    expect(archivo.data).toEqual([{ id: cliente.id }]);
  });
});

describe("datos del cliente: folio, teléfono y guardia de datos sensibles", () => {
  it("R-10: el nombre o las notas con una CLABE, una CURP o un RFC no se guardan", async () => {
    const yo = await como(ejecutivo);
    for (const dato of [CLABE, CURP, RFC]) {
      const enNotas = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000205", notas: `Dato del trámite: ${dato}` });
      expect(enNotas.error?.code, `notas ${dato}`).toBe(CHECK_VIOLADO);
      const enNombre = await yo.from("cartera_clientes").insert({ nombre: `${nombreCliente()} ${dato}`, telefono: "5500000205" });
      expect(enNombre.error?.code, `nombre ${dato}`).toBe(CHECK_VIOLADO);
    }
  });

  // Decisión de Fernando (16/12/2026): el folio lo asigna la base con una
  // secuencia por omisión (not null, único). La app no lo manda ni lo edita.
  it("R-11: un teléfono que no tiene 10 dígitos no se guarda; el folio lo asigna la base, distinto en cada alta", async () => {
    const yo = await como(ejecutivo);
    const telefono = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "550000020" });
    expect(telefono.error?.code).toBe(CHECK_VIOLADO);

    const folios: string[] = [];
    for (const tel of ["5500000206", "5500000212"]) {
      const { data, error } = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: tel }).select("id, folio").single();
      expect(error).toBeNull();
      folios.push(String(data?.folio ?? "").trim());
    }
    expect(folios.every((f) => f !== ""), "folio asignado").toBe(true);
    expect(new Set(folios).size, "folios distintos").toBe(2);

    const conFolio = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000213", folio: "INVENTADO-1" });
    expect(conFolio.error?.code, "mandar el folio").toBe(PERMISO_DENEGADO);
    const propio = await yo.from("cartera_clientes").select("id").eq("folio", folios[0]).single();
    const edicion = await yo.from("cartera_clientes").update({ folio: "INVENTADO-2" }).eq("id", propio.data!.id as string).select("id");
    expect(edicion.error?.code, "editar el folio").toBe(PERMISO_DENEGADO);
  });

  it("R-23: las tablas de cartera existen y no tienen columnas de datos sensibles", () => {
    // El cast falla con «relation ... does not exist» mientras no haya tablas.
    const existen = consultarCatalogo(
      "select 'public.cartera_clientes'::regclass is not null, 'public.cartera_inversiones'::regclass is not null, 'public.cartera_historial_ejecutivo'::regclass is not null",
    );
    expect(existen).toEqual([["t", "t", "t"]]);
    const columnas = consultarCatalogo(
      "select table_name || '.' || column_name from information_schema.columns where table_schema = 'public' and table_name like 'cartera\\_%' order by 1",
    ).map((f) => f[0]);
    const PROHIBIDAS = new Set(["rfc", "curp", "clabe", "cuenta", "tarjeta", "ine", "domicilio", "nacimiento", "correo", "email", "actividad", "pep"]);
    const sensibles = columnas.filter((c) => c.split(".")[1].split("_").some((parte) => PROHIBIDAS.has(parte)));
    expect(sensibles).toEqual([]);
  });
});

describe("inversiones: monto, dueño del cliente y archivo", () => {
  it("R-12: una inversión con monto 0 o negativo no se guarda", async () => {
    const cliente = await clienteDe(ejecutivo);
    const yo = await como(ejecutivo);
    for (const monto of ["0", "-1"]) {
      const { error } = await yo.from("cartera_inversiones").insert({ cliente_id: cliente.id, monto, fecha_vencimiento: VENCE });
      expect(error?.code, monto).toBe(CHECK_VIOLADO);
    }
  });

  it("R-13: el ejecutivo no agrega una inversión a un cliente ajeno", async () => {
    const delCompanero = await clienteDe(companero);
    const { error } = await (await como(ejecutivo)).from("cartera_inversiones").insert({ cliente_id: delCompanero.id, monto: "1000.00", fecha_vencimiento: VENCE });
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });

  // Como en R-7: nadie tiene update sobre cliente_id; el dueño y el
  // administrador reciben el mismo error de permiso.
  it("R-14: una inversión no se mueve a otro cliente, ni por el dueño ni por el administrador", async () => {
    const uno = await clienteDe(ejecutivo);
    const dos = await clienteDe(ejecutivo);
    const inversion = await inversionDe(uno.id);
    const delDueno = await (await como(ejecutivo)).from("cartera_inversiones").update({ cliente_id: dos.id }).eq("id", inversion).select("id");
    expect(delDueno.error?.code).toBe(PERMISO_DENEGADO);
    const delAdmin = await admin.from("cartera_inversiones").update({ cliente_id: dos.id }).eq("id", inversion).select("id");
    expect(delAdmin.error?.code).toBe(PERMISO_DENEGADO);
  });

  it("R-15: no se agrega una inversión a un cliente archivado", async () => {
    const archivado = await clienteDe(ejecutivo, { archivado_en: new Date().toISOString() });
    const { error } = await (await como(ejecutivo)).from("cartera_inversiones").insert({ cliente_id: archivado.id, monto: "1000.00", fecha_vencimiento: VENCE });
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("sesión y estado de la cuenta", () => {
  it("R-16: sin segundo factor (aal1) no se lee ni se escribe", async () => {
    const propio = await clienteDe(ejecutivo);
    const sinFactor = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    const lectura = await sinFactor.from("cartera_clientes").select("id").eq("id", propio.id);
    expect(lectura.error).toBeNull();
    expect(lectura.data).toEqual([]);
    const alta = await sinFactor.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000207" });
    expect(alta.error?.code).toBe(PERMISO_DENEGADO);
  });

  it("R-17: un usuario inactivo no lee ni escribe", async () => {
    const suyo = await clienteDe(inactivo);
    const yo = await como(inactivo);
    const lectura = await yo.from("cartera_clientes").select("id").eq("id", suyo.id);
    expect(lectura.error).toBeNull();
    expect(lectura.data).toEqual([]);
    const alta = await yo.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000208" });
    expect(alta.error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("gerente y director: leen los clientes de su cadena de mando (jefe_id)", () => {
  it("R-18: el gerente lee los clientes de su cadena: ejecutivos y externos", async () => {
    const ids = [(await clienteDe(ejecutivo)).id, (await clienteDe(companero)).id, (await clienteDe(externo)).id, (await clienteDe(externoRed)).id];
    expect(await leidos(await como(gerente), ids)).toEqual([...ids].sort());
  });

  it("R-19: el gerente no lee los de un ejecutivo de otro gerente", async () => {
    const deOtro = await clienteDe(ejecutivo2);
    expect(await leidos(await como(gerente), [deOtro.id])).toEqual([]);
  });

  it("R-20: el director lee su cadena (por sus gerentes), no la de un gerente de su organización fuera de su cadena ni la de otra", async () => {
    const enCadena = [(await clienteDe(ejecutivo)).id, (await clienteDe(externo)).id, (await clienteDe(ejecutivo2)).id];
    const fuera = [(await clienteDe(ejecutivo3)).id, (await clienteDe(ajeno)).id];
    expect(await leidos(await como(director), [...enCadena, ...fuera])).toEqual([...enCadena].sort());
  });
});

describe("gerente y director: no crean, no editan ni eliminan clientes", () => {
  it("R-21: no editan, no archivan ni agregan nada a los clientes de su cadena", async () => {
    const cliente = await clienteDe(ejecutivo, { notas: "original" });
    for (const superior of [gerente, director]) {
      const s = await como(superior);
      const edicion = await s.from("cartera_clientes").update({ notas: "cambiada" }).eq("id", cliente.id).select("id");
      expect(edicion.error, "editar").toBeNull();
      expect(edicion.data, "editar").toEqual([]);
      const archivo = await s.from("cartera_clientes").update({ archivado_en: new Date().toISOString() }).eq("id", cliente.id).select("id");
      expect(archivo.data, "archivar").toEqual([]);
      const altaCliente = await s.from("cartera_clientes").insert({ ejecutivo_id: ejecutivo.id, nombre: nombreCliente(), telefono: "5500000209" });
      expect(altaCliente.error?.code, "crear a nombre del ejecutivo").toBe(PERMISO_DENEGADO);
      const altaInversion = await s.from("cartera_inversiones").insert({ cliente_id: cliente.id, monto: "1000.00", fecha_vencimiento: VENCE });
      expect(altaInversion.error?.code, "agregar inversión").toBe(PERMISO_DENEGADO);
    }
    const { data: fila } = await admin.from("cartera_clientes").select("notas, archivado_en").eq("id", cliente.id).single();
    expect(fila).toEqual({ notas: "original", archivado_en: null });
  });

  it("R-22: no crean clientes propios ni borran clientes", async () => {
    const cliente = await clienteDe(ejecutivo);
    for (const superior of [gerente, director]) {
      const s = await como(superior);
      const alta = await s.from("cartera_clientes").insert({ nombre: nombreCliente(), telefono: "5500000210" });
      expect(alta.error?.code, "crear propio").toBe(PERMISO_DENEGADO);
      const borrado = await s.from("cartera_clientes").delete().eq("id", cliente.id).select("id");
      expect(borrado.error?.code, "borrar").toBe(PERMISO_DENEGADO);
    }
    expect(await ejecutivoActual(cliente.id)).toBe(ejecutivo.id);
  });
});

describe("alta atómica: cliente con su primera inversión (decisión de Fernando del 16/12/2026)", () => {
  // public.crear_cliente_con_inversion corre con los permisos del usuario
  // (security invoker) y en una sola transacción: si la inversión falla, no
  // queda el cliente ni su historial.
  it("R-24: si falla la inversión no queda ningún cliente ni historial; si todo es válido se guardan los tres", async () => {
    const yo = await como(ejecutivo);
    const fallido = nombreCliente();
    const falla = await yo.rpc("crear_cliente_con_inversion", {
      p_nombre: fallido,
      p_telefono: "5500000214",
      p_notas: "",
      p_monto: "0",
      p_fecha_vencimiento: VENCE,
      p_fecha_deposito: null,
    });
    expect(falla.error?.code, "la inversión con monto 0 se rechaza").toBe(CHECK_VIOLADO);
    const sinCliente = await admin.from("cartera_clientes").select("id").eq("nombre", fallido);
    expect(sinCliente.error).toBeNull();
    expect(sinCliente.data, "no queda el cliente").toEqual([]);
    const sinHistorial = await admin.from("cartera_historial_ejecutivo").select("id").eq("ejecutivo_nuevo_id", ejecutivo.id);
    expect(sinHistorial.error).toBeNull();
    expect(sinHistorial.data, "no queda historial").toEqual([]);

    const valido = nombreCliente();
    const alta = await yo.rpc("crear_cliente_con_inversion", {
      p_nombre: valido,
      p_telefono: "5500000215",
      p_notas: "",
      p_monto: "1000.00",
      p_fecha_vencimiento: VENCE,
      p_fecha_deposito: null,
    });
    expect(alta.error).toBeNull();
    const id = alta.data as string;
    const cliente = await admin.from("cartera_clientes").select("ejecutivo_id, folio, nombre").eq("id", id).single();
    expect(cliente.data).toMatchObject({ ejecutivo_id: ejecutivo.id, nombre: valido });
    expect(String(cliente.data?.folio ?? "").trim()).not.toBe("");
    const inversiones = await admin.from("cartera_inversiones").select("monto, fecha_vencimiento").eq("cliente_id", id);
    expect(inversiones.data).toEqual([{ monto: 1000, fecha_vencimiento: VENCE }]);
    const historial = await admin.from("cartera_historial_ejecutivo").select("origen, cambiado_por").eq("cliente_id", id);
    expect(historial.data).toEqual([{ origen: "ALTA", cambiado_por: ejecutivo.id }]);

    // Las mismas reglas que el insert directo: el gerente no da de alta.
    const delGerente = await (await como(gerente)).rpc("crear_cliente_con_inversion", {
      p_nombre: nombreCliente(),
      p_telefono: "5500000216",
      p_notas: "",
      p_monto: "1000.00",
      p_fecha_vencimiento: VENCE,
      p_fecha_deposito: null,
    });
    expect(delGerente.error?.code, "el gerente no da de alta").toBe(PERMISO_DENEGADO);
  });
});

// Tramo 5b (C:\dev\informes\cartera_propia_tramo5b_plan.md, riesgo R-1;
// verificación de revisión del 17/12/2026): hasta aquí ninguna prueba hacía
// leer cartera_inversiones ni cartera_historial_ejecutivo a un usuario que no
// fuera el administrador. Cada prueba incluye el caso que SÍ debe leer, para
// que una política cerrada del todo no pase en vacío. Aprobadas por Fernando
// el 21/12/2026; escritas sin correr.

/** Ids de los clientes con filas de `tabla` que `quien` lee, entre los clientes dados. */
async function leidosDe(quien: SupabaseClient, tabla: "cartera_inversiones" | "cartera_historial_ejecutivo", clienteIds: readonly string[]): Promise<string[]> {
  const { data, error } = await quien.from(tabla).select("cliente_id").in("cliente_id", clienteIds);
  if (error) throw new Error(`No se pudo leer ${tabla}: ${error.message}`);
  return [...new Set(data.map((f) => f.cliente_id as string))].sort();
}

describe("lectura de inversiones e historial: solo el dueño y su cadena", () => {
  it("R-25: el ejecutivo y el gerente no leen las inversiones de un cliente que no es suyo ni de su cadena; el dueño y su gerente sí", async () => {
    const propio = await clienteDe(ejecutivo);
    const delCompanero = await clienteDe(companero);
    const deOtraCadena = await clienteDe(ejecutivo2);
    for (const c of [propio, delCompanero, deOtraCadena]) await inversionDe(c.id);
    const todos = [propio.id, delCompanero.id, deOtraCadena.id];

    expect(await leidosDe(await como(ejecutivo), "cartera_inversiones", todos), "el ejecutivo solo lee las de su cliente").toEqual([propio.id]);
    expect(await leidosDe(await como(gerente), "cartera_inversiones", todos), "el gerente lee las de su cadena, no las de otro gerente").toEqual(
      [propio.id, delCompanero.id].sort(),
    );
    expect(await leidosDe(await como(ajeno), "cartera_inversiones", todos), "otra organización no lee nada").toEqual([]);
  });

  it("R-26: un usuario que no es administrador no lee el historial de ejecutivo de otro ejecutivo; el dueño sí lee el suyo", async () => {
    // El alta del cliente deja su fila de historial (disparador cartera_clientes_historial_alta).
    const propio = await clienteDe(ejecutivo);
    const delCompanero = await clienteDe(companero);
    const deOtraCadena = await clienteDe(ejecutivo2);
    const todos = [propio.id, delCompanero.id, deOtraCadena.id];

    expect(await leidosDe(await como(ejecutivo), "cartera_historial_ejecutivo", todos), "el ejecutivo lee solo el historial de su cliente").toEqual([propio.id]);
    expect(await leidosDe(await como(externo), "cartera_historial_ejecutivo", todos), "el externo no lee el de su patrocinador").toEqual([]);
    expect(await leidosDe(await como(gerente2), "cartera_historial_ejecutivo", todos), "un gerente no lee el de otra cadena").toEqual([deOtraCadena.id]);
    expect(await leidosDe(await como(ajeno), "cartera_historial_ejecutivo", todos), "otra organización no lee nada").toEqual([]);
  });
});
