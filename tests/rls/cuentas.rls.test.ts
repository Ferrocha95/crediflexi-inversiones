// Cuentas y Red de externos en la base (migración cuentas_red, R3 del plan
// paso 71): bandera Sistemas, historial de rol y patrocinio, reglas de la red
// (solo un Ejecutivo pasa a externo, un externo no vuelve a interno, un externo
// no es jefe de un interno y la red es de un solo nivel: H4-a), bitácora de
// cuentas, solicitudes y autorizaciones del alta de un Director, y que
// authenticated y anon no tocan ninguna de las tablas nuevas.
//
// Las escrituras van con el administrador (service_role): todavía no hay
// permisos de escritura para authenticated (llegan en R4, con sus funciones).
// Lo que solo se ve en el catálogo (security definer, políticas restrictivas,
// permisos) se lee con catalogo.ts, en solo lectura.
// Datos sintéticos: nombres con MARCA o "Usuario <sufijo>", correos @rls.test.

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Registro, comoAdmin, sufijo } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO, UNICO_VIOLADO } from "./ayudas";
import { consultarCatalogo } from "./catalogo";
import { comoAnonimo, comoUsuario, comoUsuarioSinFactor } from "./clientes";
import { DOMINIO_PRUEBAS, MARCA } from "./fixtures";

const admin = comoAdmin();
const reg = new Registro(admin);
const solicitudes: string[] = [];

const TABLAS_NUEVAS = [
  "usuarios_historial",
  "bitacora_cuentas",
  "solicitudes_alta_director",
  "autorizaciones_alta_director",
] as const;

afterEach(async () => {
  // autorizaciones y solicitudes apuntan a usuarios y sucursales ("on delete
  // restrict"): se borran antes que lo que crea el registro.
  if (solicitudes.length > 0) {
    const a = await admin.from("autorizaciones_alta_director").delete().in("solicitud_id", solicitudes);
    const s = await admin.from("solicitudes_alta_director").delete().in("id", solicitudes);
    solicitudes.length = 0;
    if (a.error || s.error) throw new Error(`No se pudieron borrar las solicitudes de prueba: ${(a.error ?? s.error)!.message}`);
  }
  await reg.limpiar();
});

function esperarRechazo(error: PostgrestError | null, codigo: string, contiene: string) {
  expect(error, "se esperaba que la operación fuera rechazada").not.toBeNull();
  expect(error?.code).toBe(codigo);
  expect(`${error?.message} ${error?.details ?? ""}`).toContain(contiene);
}

async function sucursalNueva(): Promise<string> {
  return reg.crearSucursal(await reg.crearOrganizacion());
}

async function leerUsuario(id: string) {
  const { data, error } = await admin.from("usuarios").select("*").eq("id", id).single();
  expect(error).toBeNull();
  return data!;
}

async function periodos(usuarioId: string) {
  const { data, error } = await admin
    .from("usuarios_historial")
    .select("*")
    .eq("usuario_id", usuarioId)
    .order("vigente_desde");
  expect(error).toBeNull();
  return data!;
}

async function bitacora(usuarioId: string) {
  const { data, error } = await admin
    .from("bitacora_cuentas")
    .select("*")
    .eq("usuario_id", usuarioId)
    .order("id");
  expect(error).toBeNull();
  return data!;
}

const cambiar = (id: string, cambios: Record<string, unknown>) => admin.from("usuarios").update(cambios).eq("id", id);

// Un externo de primer nivel (patrocinado por un interno) y uno de segundo
// nivel (patrocinado por el primero), en la misma sucursal.
async function redDeDosNiveles() {
  const sucursalId = await sucursalNueva();
  const ejecutivo = await reg.crearUsuario({ sucursalId, rol: "EJECUTIVO" });
  const externo1 = await reg.crearUsuario({ sucursalId, rol: "EXTERNO", jefeId: ejecutivo.id });
  const externo2 = await reg.crearUsuario({ sucursalId, rol: "EXTERNO", jefeId: externo1.id });
  return { sucursalId, ejecutivo, externo1, externo2 };
}

describe("Cuentas: bandera Sistemas", () => {
  it("un usuario nuevo nace sin la bandera", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    expect((await leerUsuario(u.id)).sistemas).toBe(false);
  });

  it("es independiente del rol: un Ejecutivo puede tenerla (se asigna por SQL o con la llave secreta)", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const { error } = await cambiar(u.id, { sistemas: true });
    expect(error).toBeNull();
    const fila = await leerUsuario(u.id);
    expect(fila.sistemas).toBe(true);
    expect(fila.rol).toBe("EJECUTIVO");
  });

  it("no acepta vacío", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const { error } = await cambiar(u.id, { sistemas: null });
    expect(error?.code).toBe("23502"); // not_null_violation
  });

  it("una sesión con aal2 no puede asignársela (sin permiso de escritura en usuarios)", async () => {
    const e1 = await comoUsuario("E1");
    const { error } = await e1.from("usuarios").update({ sistemas: true }).neq("id", "00000000-0000-0000-0000-000000000000");
    expect(error?.code).toBe(PERMISO_DENEGADO);
  });
});

describe("Cuentas: historial de rol y patrocinio", () => {
  it("cada usuario de la base tiene exactamente un periodo abierto", async () => {
    const usuarios = await admin.from("usuarios").select("id");
    const abiertos = await admin.from("usuarios_historial").select("usuario_id").is("vigente_hasta", null);
    expect(usuarios.error).toBeNull();
    expect(abiertos.error).toBeNull();
    const ids = usuarios.data!.map((u) => u.id as string).sort();
    expect(abiertos.data!.map((p) => p.usuario_id as string).sort()).toEqual(ids);
  });

  it("el alta abre un periodo con su rol y su jefe, desde su creación", async () => {
    const sucursalId = await sucursalNueva();
    const jefe = await reg.crearUsuario({ sucursalId, rol: "GERENTE" });
    const u = await reg.crearUsuario({ sucursalId, jefeId: jefe.id });
    const [p, ...resto] = await periodos(u.id);
    expect(resto).toEqual([]);
    expect(p).toMatchObject({ rol: "EJECUTIVO", jefe_id: jefe.id, vigente_hasta: null, cambiado_por: null });
    expect(new Date(p.vigente_desde).getTime()).toBe(new Date((await leerUsuario(u.id)).creado_en).getTime());
  });

  it("cambiar el jefe cierra el periodo en el momento exacto del cambio y abre otro, sin tocar el anterior", async () => {
    const sucursalId = await sucursalNueva();
    const jefeA = await reg.crearUsuario({ sucursalId, rol: "GERENTE" });
    const jefeB = await reg.crearUsuario({ sucursalId, rol: "GERENTE" });
    const u = await reg.crearUsuario({ sucursalId, jefeId: jefeA.id });
    const [antes] = await periodos(u.id);

    expect((await cambiar(u.id, { jefe_id: jefeB.id })).error).toBeNull();

    const [viejo, nuevo, ...resto] = await periodos(u.id);
    expect(resto).toEqual([]);
    expect(viejo).toMatchObject({ id: antes.id, rol: "EJECUTIVO", jefe_id: jefeA.id, vigente_desde: antes.vigente_desde });
    expect(viejo.vigente_hasta).not.toBeNull();
    expect(nuevo).toMatchObject({ rol: "EJECUTIVO", jefe_id: jefeB.id, vigente_hasta: null });
    expect(nuevo.vigente_desde).toBe(viejo.vigente_hasta);
  });

  it("pasar a un Ejecutivo a externo abre un periodo EXTERNO desde ese momento y conserva el periodo interno", async () => {
    const sucursalId = await sucursalNueva();
    const jefe = await reg.crearUsuario({ sucursalId, rol: "GERENTE" });
    const u = await reg.crearUsuario({ sucursalId, jefeId: jefe.id });

    expect((await cambiar(u.id, { rol: "EXTERNO" })).error).toBeNull();

    const [interno, externo] = await periodos(u.id);
    expect(interno).toMatchObject({ rol: "EJECUTIVO", jefe_id: jefe.id });
    expect(externo).toMatchObject({ rol: "EXTERNO", jefe_id: jefe.id, vigente_hasta: null });
    expect(externo.vigente_desde).toBe(interno.vigente_hasta);
  });

  it("cambiar otro campo (nombre, nivel, activo, bandera) no abre un periodo", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    expect((await cambiar(u.id, { nombre: `Usuario ${sufijo()}`, nivel_comision: "N2", activo: false, sistemas: true })).error).toBeNull();
    expect(await periodos(u.id)).toHaveLength(1);
  });

  it("no se puede editar un periodo: ni su rol, ni su jefe, ni su inicio", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const [p] = await periodos(u.id);
    for (const cambio of [{ rol: "GERENTE" }, { jefe_id: u.id }, { vigente_desde: "2020-01-01T00:00:00Z" }]) {
      const { error } = await admin.from("usuarios_historial").update(cambio).eq("id", p.id);
      esperarRechazo(error, CHECK_VIOLADO, "historial");
    }
    expect((await periodos(u.id))[0]).toEqual(p);
  });

  it("no se puede reabrir ni mover el cierre de un periodo cerrado", async () => {
    const sucursalId = await sucursalNueva();
    const jefe = await reg.crearUsuario({ sucursalId, rol: "GERENTE" });
    const u = await reg.crearUsuario({ sucursalId });
    await cambiar(u.id, { jefe_id: jefe.id });
    const [cerrado] = await periodos(u.id);
    for (const cambio of [{ vigente_hasta: null }, { vigente_hasta: "2099-01-01T00:00:00Z" }]) {
      const { error } = await admin.from("usuarios_historial").update(cambio).eq("id", cerrado.id);
      esperarRechazo(error, CHECK_VIOLADO, "historial");
    }
  });

  it("no acepta un segundo periodo abierto ni un periodo que se encime", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const [p] = await periodos(u.id);
    const abierto = await admin
      .from("usuarios_historial")
      .insert({ usuario_id: u.id, rol: "EJECUTIVO", vigente_desde: new Date(Date.now() + 60_000).toISOString() });
    esperarRechazo(abierto.error, CHECK_VIOLADO, "historial");
    const encimado = await admin.from("usuarios_historial").insert({
      usuario_id: u.id,
      rol: "EJECUTIVO",
      vigente_desde: "2020-01-01T00:00:00Z",
      vigente_hasta: new Date(new Date(p.vigente_desde).getTime() + 1000).toISOString(),
    });
    esperarRechazo(encimado.error, CHECK_VIOLADO, "historial");
    expect(await periodos(u.id)).toHaveLength(1);
  });
});

describe("Red de externos: cambios de rol", () => {
  for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"] as const) {
    it(`un ${rol} no puede pasar a externo (solo un Ejecutivo)`, async () => {
      const u = await reg.crearUsuario({ sucursalId: await sucursalNueva(), rol });
      const { error } = await cambiar(u.id, { rol: "EXTERNO" });
      esperarRechazo(error, CHECK_VIOLADO, "Solo un Ejecutivo puede pasar a externo");
      expect((await leerUsuario(u.id)).rol).toBe(rol);
      expect(await periodos(u.id)).toHaveLength(1);
    });
  }

  for (const rol of ["EJECUTIVO", "GERENTE", "DIRECTOR_REGIONAL"] as const) {
    it(`un externo no puede volver a ${rol} (pregunta 4 abierta: solo de ida)`, async () => {
      const u = await reg.crearUsuario({ sucursalId: await sucursalNueva(), rol: "EXTERNO" });
      const { error } = await cambiar(u.id, { rol });
      esperarRechazo(error, CHECK_VIOLADO, "Un externo no puede volver a ser interno");
      expect((await leerUsuario(u.id)).rol).toBe("EXTERNO");
    });
  }

  it("un externo se puede dar de alta directo, con un interno como patrocinador", async () => {
    const sucursalId = await sucursalNueva();
    const ejecutivo = await reg.crearUsuario({ sucursalId });
    const externo = await reg.crearUsuario({ sucursalId, rol: "EXTERNO", jefeId: ejecutivo.id });
    expect((await leerUsuario(externo.id)).jefe_id).toBe(ejecutivo.id);
  });
});

describe("Red de externos: un externo nunca es jefe de un interno", () => {
  it("no se puede dar de alta a un interno con un externo como jefe", async () => {
    const sucursalId = await sucursalNueva();
    const externo = await reg.crearUsuario({ sucursalId, rol: "EXTERNO" });
    const cuenta = await reg.crearCuenta();
    const { data, error } = await admin
      .from("usuarios")
      .insert({ auth_id: cuenta.authId, nombre: `Usuario ${sufijo()}`, rol: "EJECUTIVO", sucursal_id: sucursalId, jefe_id: externo.id })
      .select("id");
    reg.anotar("usuarios", data);
    esperarRechazo(error, CHECK_VIOLADO, "Un externo no puede ser jefe de un interno");
  });

  it("no se puede poner a un externo como jefe de un interno que ya existe", async () => {
    const sucursalId = await sucursalNueva();
    const externo = await reg.crearUsuario({ sucursalId, rol: "EXTERNO" });
    const ejecutivo = await reg.crearUsuario({ sucursalId });
    const { error } = await cambiar(ejecutivo.id, { jefe_id: externo.id });
    esperarRechazo(error, CHECK_VIOLADO, "Un externo no puede ser jefe de un interno");
    expect((await leerUsuario(ejecutivo.id)).jefe_id).toBeNull();
  });

  it("un Ejecutivo con un interno a su cargo no puede pasar a externo", async () => {
    const sucursalId = await sucursalNueva();
    const ejecutivo = await reg.crearUsuario({ sucursalId });
    await reg.crearUsuario({ sucursalId, jefeId: ejecutivo.id });
    const { error } = await cambiar(ejecutivo.id, { rol: "EXTERNO" });
    esperarRechazo(error, CHECK_VIOLADO, "Un externo no puede ser jefe de un interno");
    expect((await leerUsuario(ejecutivo.id)).rol).toBe("EJECUTIVO");
  });
});

describe("Red de externos: un solo nivel (H4-a)", () => {
  it("un externo puede reclutar a otro externo (dos niveles)", async () => {
    const { externo1, externo2 } = await redDeDosNiveles();
    expect((await leerUsuario(externo2.id)).jefe_id).toBe(externo1.id);
  });

  it("un externo reclutado por otro externo no puede reclutar (alta de un tercer nivel)", async () => {
    const { sucursalId, externo2 } = await redDeDosNiveles();
    const cuenta = await reg.crearCuenta();
    const { data, error } = await admin
      .from("usuarios")
      .insert({ auth_id: cuenta.authId, nombre: `Usuario ${sufijo()}`, rol: "EXTERNO", sucursal_id: sucursalId, jefe_id: externo2.id })
      .select("id");
    reg.anotar("usuarios", data);
    esperarRechazo(error, CHECK_VIOLADO, "la red es de un solo nivel");
  });

  it("no se puede mover a un externo de primer nivel con reclutas debajo de otro externo", async () => {
    const { sucursalId, externo1 } = await redDeDosNiveles();
    const otroEjecutivo = await reg.crearUsuario({ sucursalId });
    const otroExterno = await reg.crearUsuario({ sucursalId, rol: "EXTERNO", jefeId: otroEjecutivo.id });
    const { error } = await cambiar(externo1.id, { jefe_id: otroExterno.id });
    esperarRechazo(error, CHECK_VIOLADO, "la red es de un solo nivel");
  });

  it("un Ejecutivo cuyos externos ya reclutaron no puede pasar a externo", async () => {
    const { ejecutivo } = await redDeDosNiveles();
    const { error } = await cambiar(ejecutivo.id, { rol: "EXTERNO" });
    esperarRechazo(error, CHECK_VIOLADO, "la red es de un solo nivel");
    expect((await leerUsuario(ejecutivo.id)).rol).toBe("EJECUTIVO");
  });

  it("un Ejecutivo con externos que no reclutaron sí puede pasar a externo (quedan en dos niveles)", async () => {
    const sucursalId = await sucursalNueva();
    const ejecutivo = await reg.crearUsuario({ sucursalId });
    await reg.crearUsuario({ sucursalId, rol: "EXTERNO", jefeId: ejecutivo.id });
    expect((await cambiar(ejecutivo.id, { rol: "EXTERNO" })).error).toBeNull();
  });
});

describe("Cuentas: bitácora", () => {
  it("el alta queda registrada, sin valores", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const [fila, ...resto] = await bitacora(u.id);
    expect(resto).toEqual([]);
    expect(fila).toMatchObject({ accion: "ALTA", usuario_id: u.id, actor_id: null, origen: "service_role", campos: [] });
  });

  it("cada cambio guarda solo los nombres de los campos que cambiaron", async () => {
    const sucursalId = await sucursalNueva();
    const jefe = await reg.crearUsuario({ sucursalId, rol: "GERENTE" });
    const u = await reg.crearUsuario({ sucursalId });
    await cambiar(u.id, { jefe_id: jefe.id });
    await cambiar(u.id, { nombre: `Usuario ${sufijo()}`, sistemas: true });
    // Una cuenta con la bandera no puede ser externa (R4b, opción b): al pasar a
    // externo se apaga la bandera en el mismo cambio.
    await cambiar(u.id, { rol: "EXTERNO", sistemas: false });
    const filas = await bitacora(u.id);
    expect(filas.map((f) => [f.accion, [...(f.campos as string[])].sort()])).toEqual([
      ["ALTA", []],
      ["CAMBIO", ["jefe_id"]],
      ["CAMBIO", ["nombre", "sistemas"]],
      ["CAMBIO", ["rol", "sistemas"]],
    ]);
  });

  it("no guarda ninguna columna con valores de la cuenta", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const [fila] = await bitacora(u.id);
    expect(Object.keys(fila).sort()).toEqual(["accion", "actor_id", "campos", "id", "momento", "origen", "solicitud_id", "usuario_id"]);
  });

  it("un cambio que no cambia nada no deja renglón", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    await cambiar(u.id, { activo: true });
    expect(await bitacora(u.id)).toHaveLength(1);
  });

  it("no se puede editar un renglón", async () => {
    const u = await reg.crearUsuario({ sucursalId: await sucursalNueva() });
    const [fila] = await bitacora(u.id);
    const { error } = await admin.from("bitacora_cuentas").update({ accion: "CAMBIO" }).eq("id", fila.id);
    esperarRechazo(error, CHECK_VIOLADO, "bitácora");
    expect((await bitacora(u.id))[0]).toEqual(fila);
  });
});

describe("Alta de un Director: solicitudes y autorizaciones", () => {
  async function escenario() {
    const sucursalId = await sucursalNueva();
    const pide = await reg.crearUsuario({ sucursalId, rol: "DIRECTOR_REGIONAL" });
    const autorizador = await reg.crearUsuario({ sucursalId, rol: "DIRECTOR_REGIONAL" });
    const sistemas = await reg.crearUsuario({ sucursalId });
    await cambiar(sistemas.id, { sistemas: true });
    const { data, error } = await admin
      .from("solicitudes_alta_director")
      .insert({
        nombre: `Director Sintético ${sufijo()} ${MARCA}`,
        correo: `director-${sufijo()}${DOMINIO_PRUEBAS}`,
        sucursal_id: sucursalId,
        solicitada_por: pide.id,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    solicitudes.push(data!.id as string);
    return { solicitudId: data!.id as string, pide, autorizador, sistemas };
  }

  const firmar = (solicitudId: string, autorizadoPor: string, enCalidadDe: "AUTORIZADOR" | "SISTEMAS") =>
    admin
      .from("autorizaciones_alta_director")
      .insert({ solicitud_id: solicitudId, autorizado_por: autorizadoPor, en_calidad_de: enCalidadDe })
      .select("id");

  it("nace pendiente y acepta una firma de cada calidad", async () => {
    const { solicitudId, autorizador, sistemas } = await escenario();
    const s = await admin.from("solicitudes_alta_director").select("estado").eq("id", solicitudId).single();
    expect(s.data?.estado).toBe("PENDIENTE");
    expect((await firmar(solicitudId, autorizador.id, "AUTORIZADOR")).error).toBeNull();
    expect((await firmar(solicitudId, sistemas.id, "SISTEMAS")).error).toBeNull();
  });

  it("la misma persona no cuenta como dos firmas distintas (índice único por solicitud y persona)", async () => {
    const { solicitudId, sistemas } = await escenario();
    expect((await firmar(solicitudId, sistemas.id, "SISTEMAS")).error).toBeNull();
    const { error } = await firmar(solicitudId, sistemas.id, "AUTORIZADOR");
    esperarRechazo(error, UNICO_VIOLADO, "autorizaciones_alta_director_persona_unica");
  });

  it("no hay dos firmas en la misma calidad", async () => {
    const { solicitudId, autorizador, pide } = await escenario();
    expect((await firmar(solicitudId, autorizador.id, "AUTORIZADOR")).error).toBeNull();
    const { error } = await firmar(solicitudId, pide.id, "AUTORIZADOR");
    esperarRechazo(error, UNICO_VIOLADO, "autorizaciones_alta_director_calidad_unica");
  });

  it("la firma de Sistemas exige la bandera Sistemas", async () => {
    const { solicitudId, autorizador } = await escenario();
    const { error } = await firmar(solicitudId, autorizador.id, "SISTEMAS");
    esperarRechazo(error, CHECK_VIOLADO, "bandera Sistemas");
  });

  it("la firma de Sistemas exige que la cuenta esté activa", async () => {
    const { solicitudId, sistemas } = await escenario();
    await cambiar(sistemas.id, { activo: false });
    const { error } = await firmar(solicitudId, sistemas.id, "SISTEMAS");
    esperarRechazo(error, CHECK_VIOLADO, "bandera Sistemas");
  });

  it("no se firma una solicitud que ya no está pendiente", async () => {
    const { solicitudId, autorizador } = await escenario();
    await admin.from("solicitudes_alta_director").update({ estado: "CANCELADA" }).eq("id", solicitudId);
    const { error } = await firmar(solicitudId, autorizador.id, "AUTORIZADOR");
    esperarRechazo(error, CHECK_VIOLADO, "pendiente");
  });

  it("la solicitud y cada firma quedan en la bitácora", async () => {
    const { solicitudId, autorizador } = await escenario();
    await firmar(solicitudId, autorizador.id, "AUTORIZADOR");
    const { data, error } = await admin.from("bitacora_cuentas").select("accion, campos").eq("solicitud_id", solicitudId).order("id");
    expect(error).toBeNull();
    expect(data).toEqual([
      { accion: "SOLICITUD_DIRECTOR", campos: [] },
      { accion: "AUTORIZACION_DIRECTOR", campos: [] },
    ]);
  });
});

describe("Tablas nuevas: nadie fuera del administrador las lee ni las escribe", () => {
  let aal2: SupabaseClient;
  let aal1: SupabaseClient;
  beforeAll(async () => {
    aal2 = await comoUsuario("D1");
    aal1 = await comoUsuarioSinFactor("D1");
  });

  for (const tabla of TABLAS_NUEVAS) {
    it(`${tabla}: un Director con aal2, el mismo con aal1 y anon reciben permiso denegado al leer e insertar`, async () => {
      for (const cliente of [aal2, aal1, comoAnonimo()]) {
        const lectura = await cliente.from(tabla).select("*").limit(1);
        expect(lectura.error?.code).toBe(PERMISO_DENEGADO);
        const insercion = await cliente.from(tabla).insert({});
        expect(insercion.error?.code).toBe(PERMISO_DENEGADO);
      }
    });
  }
});

describe("Catálogo: funciones y políticas", () => {
  it("validar_cadena_de_mando es security definer con search_path vacío (pendiente c)", () => {
    expect(
      consultarCatalogo(
        `select prosecdef, array_to_string(proconfig, ',') from pg_proc where oid = 'public.validar_cadena_de_mando()'::regprocedure`,
      ),
    ).toEqual([["t", 'search_path=""']]);
  });

  it("las funciones de trigger de cuentas son security definer, con search_path vacío y sin ejecución para anon ni authenticated", () => {
    const filas = consultarCatalogo(`
      select p.proname, p.prosecdef, array_to_string(p.proconfig, ','),
             has_function_privilege('anon', p.oid, 'execute'),
             has_function_privilege('authenticated', p.oid, 'execute')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'privado' and p.prorettype = 'trigger'::regtype
      order by p.proname`);
    expect(filas.map((f) => f[0])).toEqual([
      "bitacora_autorizaciones_alta_director",
      "bitacora_parametros_cuentas",
      "bitacora_solicitudes_alta_director",
      "bitacora_usuarios",
      "historial_usuarios",
      "impedir_editar_bitacora",
      "proteger_historial",
      "proteger_parametros_cuentas",
      "validar_autorizacion_alta_director",
      "validar_cambio_de_rol",
      "validar_red_externos",
    ]);
    for (const [nombre, definer, config, anon, autenticado] of filas) {
      expect([nombre, definer, config, anon, autenticado]).toEqual([nombre, "t", 'search_path=""', "f", "f"]);
    }
  });

  it("cada tabla con RLS en public y storage.objects tiene su política restrictiva de aal2 para authenticated", () => {
    const sinPolitica = consultarCatalogo(`
      select n.nspname || '.' || c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and c.relrowsecurity
        and (n.nspname = 'public' or (n.nspname = 'storage' and c.relname = 'objects'))
        and not exists (
          select 1 from pg_policies p
          where p.schemaname = n.nspname and p.tablename = c.relname
            and p.permissive = 'RESTRICTIVE' and p.roles = '{authenticated}' and p.cmd = 'ALL'
            and p.with_check is null
            and replace(p.qual, ' ', '') = $$((SELECT(auth.jwt()->>'aal'::text))='aal2'::text)$$
        )
      order by 1`);
    expect(sinPolitica).toEqual([]);
  });

  it("las tablas nuevas tienen RLS y ningún permiso para anon ni authenticated", () => {
    const filas = consultarCatalogo(`
      select t, c.relrowsecurity,
             has_table_privilege('anon', t, 'select,insert,update,delete'),
             has_table_privilege('authenticated', t, 'select,insert,update,delete')
      from unnest(array[${TABLAS_NUEVAS.map((t) => `'public.${t}'`).join(", ")}]) t
      join pg_class c on c.oid = t::regclass
      order by t`);
    expect(filas).toEqual(TABLAS_NUEVAS.map((t) => `public.${t}`).sort().map((t) => [t, "t", "f", "f"]));
  });
});
