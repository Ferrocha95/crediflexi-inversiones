// Escritura de cuentas (migración cuentas_escritura, R4 del plan paso 71):
// las funciones security definer son la única puerta para escribir cuentas,
// solicitudes y autorizaciones de Director (forma A). authenticated sigue sin
// insert ni update en las tablas.
//
// Decisiones de Fernando del 18/11/2026 que estas pruebas fijan: H1 parámetro
// autorizador_alta_director; H2 quien pide no firma; H3 Director solo su
// organización, Sistemas todas; H6 patrocinador por omisión el jefe de hoy;
// H7 sucursal que elija quien da el alta; H8 desactivar sin borrar, nadie a sí
// mismo, a un Director o a alguien con la bandera solo Sistemas; N1 a otro
// Director solo Sistemas; N2 modificar_cuenta (ascender a Director exige las
// dos firmas); N3 cerrar_solicitud_director; N4 un externo siempre tiene
// patrocinador; reactivar_cuenta con los permisos de desactivar.
//
// Cada actor tiene su propia sesión con aal2 (contraseña y TOTP) y, para los
// que administran, otra con aal1 (solo contraseña). Datos sintéticos.

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Registro, comoAdmin, sufijo, type UsuarioCreado } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO } from "./ayudas";
import { consultarCatalogo } from "./catalogo";
import { comoAnonimo, iniciarSesion, iniciarSesionConFactor } from "./clientes";
import { MARCA } from "./fixtures";

const admin = comoAdmin();
const mundo = new Registro(admin);
const reg = new Registro(admin);
const solicitudes: string[] = [];
const parametros: number[] = [];

// Dominio de los correos de prueba (@rls.test), sin la arroba.
const DOMINIO = "rls.test";

const M = {
  aal2: "Necesitas tu segundo factor",
  inactivo: "Tu cuenta no está activa",
  noAdmin: "Solo un Director Regional o alguien con la bandera Sistemas",
  alcance: "un Director solo administra cuentas de su organización",
  directorSoloSistemas: "A un Director Regional solo lo puede",
  banderaSoloSistemas: "A alguien con la bandera Sistemas solo lo puede",
  aSiMismo: "No puedes desactivar tu propia cuenta",
  sinDominio: "Falta configurar el dominio de correo oficial",
  dominio: "debe ser del dominio oficial",
  sinPatrocinador: "Un externo necesita patrocinador",
  noInvitada: "no fue invitada",
  aceptada: "ya aceptó la invitación",
  yaRegistrada: "ya está registrada en la app",
  sinSolicitud: "necesita una solicitud autorizada",
  solicitudNoAplica: "La solicitud de Director solo aplica",
  soloEjecutivo: "Solo un Ejecutivo puede pasar a externo",
  desactivada: "está desactivada",
  cambioAExterno: "cambio a externo",
  solicitudDuplicada: "Ya hay una solicitud",
  cuentaExiste: "Ya existe una cuenta con ese correo",
  correoNoCoincide: "no es el de esa cuenta",
  externoNoAsciende: "Un externo no puede volver a ser interno",
  sinAutorizador: "Falta configurar quién autoriza",
  noAutorizador: "Solo quien autoriza altas de Director",
  firmaSistemas: "bandera Sistemas",
  quienPidio: "Quien pidió el alta no puede firmarla",
  noPendiente: "pendiente",
  soloQuienPidio: "Solo quien pidió la solicitud puede cancelarla",
  rechazar: "Solo quien autoriza altas de Director o alguien con la bandera Sistemas puede rechazar",
  cerrarEstado: "Solo se puede cerrar una solicitud pendiente o autorizada",
  parametroEditar: "no se puede editar",
  parametroUsuario: "no es un usuario",
  parametroDominio: "El dominio",
  noExterna: "no puede ser externa",
  amarre: "no corresponde a esta alta",
} as const;

interface Actor {
  u: UsuarioCreado;
  aal2: SupabaseClient;
  aal1: SupabaseClient;
}

// Mundo de la prueba: organización X (sucursales X1 y X2) y organización Y.
let orgX: string;
let orgY: string;
let sucX1: string;
let sucX2: string;
let sucY: string;
let dirX: Actor; // Director Regional de X
let dirX2: Actor; // otro Director de X (para N1)
let dirY: Actor; // Director de Y
let gerX: Actor; // Gerente de X
let ejeX: Actor; // Ejecutivo de X, sin bandera
let sisX: Actor; // Ejecutivo de X con la bandera Sistemas
let javi: Actor; // Ejecutivo de Y con la bandera Sistemas; autorizador de altas de Director
let extX: Actor; // externo de X, patrocinado por ejeX
let inactivo: Actor; // Director de X desactivado después de iniciar sesión

async function actor(opciones: Parameters<Registro["crearUsuario"]>[0], sistemas = false): Promise<Actor> {
  const u = await mundo.crearUsuario(opciones);
  if (sistemas) expect((await admin.from("usuarios").update({ sistemas: true }).eq("id", u.id)).error).toBeNull();
  return { u, aal2: await iniciarSesionConFactor(u.correo, u.contrasena, admin), aal1: await iniciarSesion(u.correo, u.contrasena) };
}

async function fijarParametro(clave: string, valor: string | null): Promise<void> {
  const { data, error } = await admin.from("parametros_cuentas").insert({ clave, valor }).select("id").single();
  expect(error).toBeNull();
  parametros.push(data!.id as number);
}

// Borra los renglones de parámetros y sus renglones PARAMETRO de la bitácora
// (mismo momento: los dos se escriben en la misma transacción).
async function borrarParametros(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const { data } = await admin.from("parametros_cuentas").select("vigente_desde").in("id", ids);
  const momentos = (data ?? []).map((p) => p.vigente_desde as string);
  const b = await admin.from("bitacora_cuentas").delete().eq("accion", "PARAMETRO").in("momento", momentos);
  const { error } = await admin.from("parametros_cuentas").delete().in("id", ids);
  if (b.error || error) throw new Error(`No se pudieron borrar los parámetros de prueba: ${(b.error ?? error)!.message}`);
}

beforeAll(async () => {
  orgX = await mundo.crearOrganizacion("Org X");
  sucX1 = await mundo.crearSucursal(orgX, "X1");
  sucX2 = await mundo.crearSucursal(orgX, "X2");
  orgY = await mundo.crearOrganizacion("Org Y");
  sucY = await mundo.crearSucursal(orgY, "Y1");
  dirX = await actor({ sucursalId: sucX1, rol: "DIRECTOR_REGIONAL" });
  dirX2 = await actor({ sucursalId: sucX1, rol: "DIRECTOR_REGIONAL" });
  dirY = await actor({ sucursalId: sucY, rol: "DIRECTOR_REGIONAL" });
  gerX = await actor({ sucursalId: sucX1, rol: "GERENTE", jefeId: dirX.u.id });
  ejeX = await actor({ sucursalId: sucX1, jefeId: gerX.u.id });
  sisX = await actor({ sucursalId: sucX1, jefeId: gerX.u.id }, true);
  javi = await actor({ sucursalId: sucY, jefeId: dirY.u.id }, true);
  extX = await actor({ sucursalId: sucX1, rol: "EXTERNO", jefeId: ejeX.u.id });
  inactivo = await actor({ sucursalId: sucX1, rol: "DIRECTOR_REGIONAL" });
  expect((await admin.from("usuarios").update({ activo: false }).eq("id", inactivo.u.id)).error).toBeNull();
  await fijarParametro("dominio_correo_interno", DOMINIO);
  await fijarParametro("autorizador_alta_director", javi.u.id);
}, 120_000);

afterEach(async () => {
  if (solicitudes.length > 0) {
    await admin.from("autorizaciones_alta_director").delete().in("solicitud_id", solicitudes);
    await admin.from("bitacora_cuentas").delete().in("solicitud_id", solicitudes);
    const { error } = await admin.from("solicitudes_alta_director").delete().in("id", solicitudes);
    solicitudes.length = 0;
    if (error) throw new Error(`No se pudieron borrar las solicitudes de prueba: ${error.message}`);
  }
  // Los parámetros que fija una prueba (por ejemplo, vacíos) se borran y
  // vuelven a valer los del mundo, que se fijan otra vez.
  if (parametros.length > 2) await borrarParametros(parametros.splice(2));
  await reg.limpiar();
});

afterAll(async () => {
  await borrarParametros(parametros.splice(0));
  await admin.from("bitacora_cuentas").delete().in("actor_id", mundo.usuarios);
  await mundo.limpiar();
}, 120_000);

function esperarError(error: PostgrestError | null, codigo: string, contiene: string) {
  expect(error, "se esperaba que la operación fuera rechazada").not.toBeNull();
  expect(error?.code).toBe(codigo);
  expect(`${error?.message} ${error?.details ?? ""}`).toContain(contiene);
}

const negado = (error: PostgrestError | null, contiene: string) => esperarError(error, PERMISO_DENEGADO, contiene);

// anon no tiene permiso de ejecutar la función: Postgres la rechaza antes de
// entrar. Se revisa el mensaje y no solo el código, porque la función, si anon
// llegara a entrar, también respondería 42501 (por no tener aal2).
const sinPermisoDeEjecutar = (error: PostgrestError | null) => {
  expect(error?.code).toBe(PERMISO_DENEGADO);
  expect(error?.message).toMatch(/^permission denied for function /);
};
const regla = (error: PostgrestError | null, contiene: string) => esperarError(error, CHECK_VIOLADO, contiene);

async function leerUsuario(id: string) {
  const { data, error } = await admin.from("usuarios").select("*").eq("id", id).single();
  expect(error).toBeNull();
  return data!;
}

async function leerSolicitud(id: string) {
  const { data, error } = await admin.from("solicitudes_alta_director").select("*").eq("id", id).single();
  expect(error).toBeNull();
  return data!;
}

// Cuenta de Auth invitada y sin confirmar (como la deja inviteUserByEmail),
// creada con generateLink para no mandar correos. El amarre (R5a) va en
// app_metadata.alta: por omisión, invitada por dirX a sucX1/orgX. Con alta=null
// no se escribe amarre (para probar el rechazo cuando falta).
type Alta = { invitado_por: string; organizacion_id: string; sucursal_id: string };
async function cuentaInvitada(
  correo = `inv-${sufijo()}@${DOMINIO}`,
  alta: Partial<Alta> | null = {},
): Promise<{ authId: string; correo: string }> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email: correo });
  expect(error).toBeNull();
  const authId = data.user!.id;
  reg.cuentas.push(authId);
  if (alta !== null) {
    const amarre: Alta = { invitado_por: dirX.u.id, organizacion_id: orgX, sucursal_id: sucX1, ...alta };
    expect((await admin.auth.admin.updateUserById(authId, { app_metadata: { alta: amarre } })).error).toBeNull();
  }
  return { authId, correo };
}

// Una cuenta objetivo, creada con el administrador.
const objetivo = (opciones: Partial<Parameters<Registro["crearUsuario"]>[0]> = {}) =>
  reg.crearUsuario({ sucursalId: sucX1, jefeId: gerX.u.id, ...opciones });

async function registrar(cliente: SupabaseClient, args: Record<string, unknown>) {
  const r = await cliente.rpc("registrar_cuenta", args);
  if (!r.error && typeof r.data === "string") reg.anotar("usuarios", [{ id: r.data }]);
  return r;
}

async function solicitar(cliente: SupabaseClient, args: Partial<Record<string, unknown>> = {}) {
  const r = await cliente.rpc("solicitar_alta_director", {
    p_nombre: `Director Sintético ${sufijo()} ${MARCA}`,
    p_correo: `dir-${sufijo()}@${DOMINIO}`,
    p_sucursal: sucX1,
    p_jefe: null,
    p_usuario: null,
    ...args,
  });
  if (!r.error && typeof r.data === "string") solicitudes.push(r.data);
  return r;
}

// Solicitud que la prueba necesita creada: si no se crea, la prueba falla aquí
// y no más adelante por otra razón.
async function nuevaSolicitud(cliente: SupabaseClient, args: Partial<Record<string, unknown>> = {}): Promise<string> {
  const { data, error } = await solicitar(cliente, args);
  expect(error).toBeNull();
  return data as string;
}

const firmar = (cliente: SupabaseClient, solicitud: string, calidad: "AUTORIZADOR" | "SISTEMAS") =>
  cliente.rpc("autorizar_alta_director", { p_solicitud: solicitud, p_en_calidad_de: calidad });

// Solicitud de dirX con las dos firmas (javi y sisX): queda AUTORIZADA.
async function solicitudAutorizada(args: Partial<Record<string, unknown>> = {}): Promise<string> {
  const { data, error } = await solicitar(dirX.aal2, args);
  expect(error).toBeNull();
  expect((await firmar(javi.aal2, data as string, "AUTORIZADOR")).error).toBeNull();
  expect((await firmar(sisX.aal2, data as string, "SISTEMAS")).error).toBeNull();
  return data as string;
}

// ---------------------------------------------------------------------------
// Permisos comunes: aal2, cuenta activa, quién administra.
// ---------------------------------------------------------------------------

describe("Escritura de cuentas: quién puede llamar", () => {
  // Llamada válida para dirX a cada función; los demás actores reciben un
  // error de permisos antes de que importen los argumentos.
  const llamadas: Record<string, (c: SupabaseClient) => PromiseLike<{ error: PostgrestError | null }>> = {
    registrar_cuenta: (c) =>
      c.rpc("registrar_cuenta", { p_auth_id: ejeX.u.authId, p_nombre: "X", p_rol: "EJECUTIVO", p_sucursal: sucX1 }),
    validar_alta_cuenta: (c) =>
      c.rpc("validar_alta_cuenta", { p_correo: `v@${DOMINIO}`, p_rol: "EJECUTIVO", p_sucursal: sucX1 }),
    cambiar_a_externo: (c) => c.rpc("cambiar_a_externo", { p_usuario: ejeX.u.id }),
    cambiar_patrocinador: (c) => c.rpc("cambiar_patrocinador", { p_usuario: extX.u.id, p_jefe: ejeX.u.id }),
    modificar_cuenta: (c) =>
      c.rpc("modificar_cuenta", { p_usuario: ejeX.u.id, p_nombre: "X", p_nivel: null, p_sucursal: sucX1, p_rol: "EJECUTIVO" }),
    desactivar_cuenta: (c) => c.rpc("desactivar_cuenta", { p_usuario: ejeX.u.id }),
    reactivar_cuenta: (c) => c.rpc("reactivar_cuenta", { p_usuario: ejeX.u.id }),
    solicitar_alta_director: (c) =>
      c.rpc("solicitar_alta_director", { p_nombre: "X", p_correo: `s@${DOMINIO}`, p_sucursal: sucX1 }),
  };

  for (const [funcion, llamar] of Object.entries(llamadas)) {
    it(`${funcion}: Gerente, Ejecutivo sin bandera y externo con aal2 no pueden`, async () => {
      for (const quien of [gerX, ejeX, extX]) negado((await llamar(quien.aal2)).error, M.noAdmin);
    });

    it(`${funcion}: el Director y quien tiene la bandera Sistemas, con aal1, no pueden`, async () => {
      for (const quien of [dirX, sisX]) negado((await llamar(quien.aal1)).error, M.aal2);
    });

    it(`${funcion}: un Director desactivado no puede`, async () => {
      negado((await llamar(inactivo.aal2)).error, M.inactivo);
    });

    it(`${funcion}: anon no puede ejecutarla`, async () => {
      sinPermisoDeEjecutar((await llamar(comoAnonimo())).error);
    });
  }

  it("autorizar_alta_director y cerrar_solicitud_director: con aal1, ni Javi ni Sistemas", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    for (const [quien, calidad] of [[javi, "AUTORIZADOR"], [sisX, "SISTEMAS"]] as const) {
      negado((await firmar(quien.aal1, data as string, calidad)).error, M.aal2);
      negado((await quien.aal1.rpc("cerrar_solicitud_director", { p_solicitud: data, p_estado: "RECHAZADA" })).error, M.aal2);
    }
    sinPermisoDeEjecutar((await firmar(comoAnonimo(), data as string, "SISTEMAS")).error);
    sinPermisoDeEjecutar((await comoAnonimo().rpc("cerrar_solicitud_director", { p_solicitud: data, p_estado: "RECHAZADA" })).error);
  });

  it("un insert o update directo a las tablas sigue sin permiso, aun con aal2 y la bandera", async () => {
    for (const tabla of ["usuarios", "usuarios_historial", "bitacora_cuentas", "solicitudes_alta_director", "autorizaciones_alta_director", "parametros_cuentas"]) {
      expect((await sisX.aal2.from(tabla).insert({})).error?.code).toBe(PERMISO_DENEGADO);
    }
    expect((await sisX.aal2.from("usuarios").update({ sistemas: true }).eq("id", ejeX.u.id)).error?.code).toBe(PERMISO_DENEGADO);
  });
});

// ---------------------------------------------------------------------------
// registrar_cuenta y validar_alta_cuenta
// ---------------------------------------------------------------------------

describe("registrar_cuenta", () => {
  const base = (authId: string, extra: Record<string, unknown> = {}) => ({
    p_auth_id: authId,
    p_nombre: `Usuario ${sufijo()}`,
    p_rol: "EJECUTIVO",
    p_sucursal: sucX1,
    p_jefe: gerX.u.id,
    p_nivel: null,
    p_solicitud: null,
    ...extra,
  });

  it("el Director registra a un Ejecutivo invitado de su organización, con su huella", async () => {
    const { authId } = await cuentaInvitada();
    const { data, error } = await registrar(dirX.aal2, base(authId, { p_nivel: "N1" }));
    expect(error).toBeNull();
    const u = await leerUsuario(data as string);
    expect(u).toMatchObject({ auth_id: authId, rol: "EJECUTIVO", sucursal_id: sucX1, jefe_id: gerX.u.id, nivel_comision: "N1", activo: true, sistemas: false, creado_por: dirX.u.id });
    const b = await admin.from("bitacora_cuentas").select("accion, actor_id, origen").eq("usuario_id", u.id);
    expect(b.data).toEqual([{ accion: "ALTA", actor_id: dirX.u.id, origen: "authenticated" }]);
    const h = await admin.from("usuarios_historial").select("cambiado_por").eq("usuario_id", u.id);
    expect(h.data).toEqual([{ cambiado_por: dirX.u.id }]);
  });

  it("quien tiene la bandera Sistemas registra en cualquier organización", async () => {
    const { authId } = await cuentaInvitada(undefined, { invitado_por: sisX.u.id, organizacion_id: orgY, sucursal_id: sucY });
    const { error } = await registrar(sisX.aal2, base(authId, { p_sucursal: sucY, p_jefe: dirY.u.id }));
    expect(error).toBeNull();
  });

  it("la invitación debe corresponder a esta alta: sin amarre, otro que invita u otra sucursal (R5a)", async () => {
    // Sin app_metadata.alta: no se puede registrar.
    const sinAmarre = await cuentaInvitada(undefined, null);
    regla((await registrar(dirX.aal2, base(sinAmarre.authId))).error, M.amarre);
    // Invitó otra persona (sisX), pero registra dirX.
    const otroInvita = await cuentaInvitada(undefined, { invitado_por: sisX.u.id });
    regla((await registrar(dirX.aal2, base(otroInvita.authId))).error, M.amarre);
    // Otra sucursal de la misma organización: pasa el alcance, falla el amarre.
    const otraSucursal = await cuentaInvitada(undefined, { sucursal_id: sucX2 });
    regla((await registrar(dirX.aal2, base(otraSucursal.authId))).error, M.amarre);
  });

  it("el Director no registra en otra organización (H3)", async () => {
    const { authId } = await cuentaInvitada();
    negado((await registrar(dirX.aal2, base(authId, { p_sucursal: sucY, p_jefe: dirY.u.id }))).error, M.alcance);
  });

  it("un interno necesita el dominio oficial configurado", async () => {
    await fijarParametro("dominio_correo_interno", null);
    const { authId } = await cuentaInvitada();
    regla((await registrar(dirX.aal2, base(authId))).error, M.sinDominio);
  });

  it("un interno con un correo de otro dominio no se registra", async () => {
    const { authId } = await cuentaInvitada(`inv-${sufijo()}@otro-${sufijo()}.test`);
    regla((await registrar(dirX.aal2, base(authId, { p_rol: "GERENTE" }))).error, M.dominio);
  });

  it("un externo se registra con cualquier correo, con patrocinador", async () => {
    const { authId } = await cuentaInvitada(`inv-${sufijo()}@otro-${sufijo()}.test`);
    const { data, error } = await registrar(dirX.aal2, base(authId, { p_rol: "EXTERNO", p_jefe: ejeX.u.id }));
    expect(error).toBeNull();
    expect((await leerUsuario(data as string)).rol).toBe("EXTERNO");
  });

  it("un externo sin patrocinador no se registra (N4)", async () => {
    const { authId } = await cuentaInvitada();
    regla((await registrar(dirX.aal2, base(authId, { p_rol: "EXTERNO", p_jefe: null }))).error, M.sinPatrocinador);
  });

  it("no acepta una cuenta de Auth que no fue invitada", async () => {
    const cuenta = await reg.crearCuenta();
    regla((await registrar(dirX.aal2, base(cuenta.authId))).error, M.noInvitada);
  });

  it("no acepta una cuenta invitada que ya aceptó la invitación", async () => {
    const { authId } = await cuentaInvitada();
    expect((await admin.auth.admin.updateUserById(authId, { email_confirm: true })).error).toBeNull();
    regla((await registrar(dirX.aal2, base(authId))).error, M.aceptada);
  });

  it("no acepta una cuenta que ya tiene fila en la app", async () => {
    const { authId } = await cuentaInvitada();
    expect((await registrar(dirX.aal2, base(authId))).error).toBeNull();
    regla((await registrar(dirX.aal2, base(authId))).error, M.yaRegistrada);
  });

  it("un Director Regional no se registra sin solicitud, ni con una pendiente", async () => {
    const correo = `dir-${sufijo()}@${DOMINIO}`;
    const pendiente = await solicitar(dirX.aal2, { p_correo: correo });
    expect(pendiente.error).toBeNull();
    expect((await leerSolicitud(pendiente.data as string)).estado).toBe("PENDIENTE");
    const { authId } = await cuentaInvitada(correo);
    regla((await registrar(dirX.aal2, base(authId, { p_rol: "DIRECTOR_REGIONAL", p_jefe: null }))).error, M.sinSolicitud);
    regla((await registrar(dirX.aal2, base(authId, { p_rol: "DIRECTOR_REGIONAL", p_jefe: null, p_solicitud: pendiente.data }))).error, M.sinSolicitud);
  });

  it("un Director Regional se registra con su solicitud autorizada, que queda COMPLETADA", async () => {
    // Como en la app: primero la solicitud con sus dos firmas, después la invitación.
    const correo = `dir-${sufijo()}@${DOMINIO}`;
    const nombre = `Director Sintético ${sufijo()} ${MARCA}`;
    const solicitud = await solicitudAutorizada({ p_correo: correo, p_nombre: nombre });
    const { authId } = await cuentaInvitada(correo);
    const { data, error } = await registrar(dirX.aal2, base(authId, { p_nombre: nombre, p_rol: "DIRECTOR_REGIONAL", p_jefe: null, p_solicitud: solicitud }));
    expect(error).toBeNull();
    expect(await leerSolicitud(solicitud)).toMatchObject({ estado: "COMPLETADA", usuario_id: data });
  });

  it("la solicitud autorizada de otro correo no sirve", async () => {
    const { authId } = await cuentaInvitada();
    const solicitud = await solicitudAutorizada();
    regla((await registrar(dirX.aal2, base(authId, { p_rol: "DIRECTOR_REGIONAL", p_jefe: null, p_solicitud: solicitud }))).error, M.sinSolicitud);
  });

  it("una solicitud no se usa para registrar a alguien que no es Director", async () => {
    const correo = `inv-${sufijo()}@${DOMINIO}`;
    const solicitud = await solicitudAutorizada({ p_correo: correo });
    const { authId } = await cuentaInvitada(correo);
    regla((await registrar(dirX.aal2, base(authId, { p_solicitud: solicitud }))).error, M.solicitudNoAplica);
  });

  it("validar_alta_cuenta revisa lo mismo sin escribir nada", async () => {
    const correo = `v-${sufijo()}@${DOMINIO}`;
    const ok = await dirX.aal2.rpc("validar_alta_cuenta", { p_correo: correo, p_rol: "EJECUTIVO", p_sucursal: sucX1, p_jefe: gerX.u.id, p_solicitud: null });
    expect(ok.error).toBeNull();
    const mal = await dirX.aal2.rpc("validar_alta_cuenta", { p_correo: `v-${sufijo()}@otro.test`, p_rol: "EJECUTIVO", p_sucursal: sucX1, p_jefe: gerX.u.id, p_solicitud: null });
    regla(mal.error, M.dominio);
    negado((await dirX.aal2.rpc("validar_alta_cuenta", { p_correo: correo, p_rol: "EJECUTIVO", p_sucursal: sucY, p_jefe: null, p_solicitud: null })).error, M.alcance);
    regla((await dirX.aal2.rpc("validar_alta_cuenta", { p_correo: correo, p_rol: "EXTERNO", p_sucursal: sucX1, p_jefe: null, p_solicitud: null })).error, M.sinPatrocinador);
  });
});

// ---------------------------------------------------------------------------
// cambiar_a_externo
// ---------------------------------------------------------------------------

describe("cambiar_a_externo", () => {
  it("por omisión queda su jefe de hoy como patrocinador y sus prospectos no cambian (H6)", async () => {
    const u = await objetivo();
    const prospecto = await reg.crearProspecto({ ejecutivoId: u.id });
    expect((await dirX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error).toBeNull();
    expect(await leerUsuario(u.id)).toMatchObject({ rol: "EXTERNO", jefe_id: gerX.u.id });
    const p = await admin.from("prospectos").select("ejecutivo_id").eq("id", prospecto).single();
    expect(p.data?.ejecutivo_id).toBe(u.id);
    const b = await admin.from("bitacora_cuentas").select("actor_id, campos").eq("usuario_id", u.id).eq("accion", "CAMBIO");
    expect(b.data).toEqual([{ actor_id: dirX.u.id, campos: ["rol"] }]);
  });

  it("se puede elegir otro patrocinador", async () => {
    const u = await objetivo();
    expect((await dirX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id, p_patrocinador: ejeX.u.id })).error).toBeNull();
    expect(await leerUsuario(u.id)).toMatchObject({ rol: "EXTERNO", jefe_id: ejeX.u.id });
  });

  it("solo un Ejecutivo", async () => {
    const u = await objetivo({ rol: "GERENTE" });
    regla((await dirX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error, M.soloEjecutivo);
  });

  it("una cuenta desactivada no se cambia", async () => {
    const u = await objetivo({ activo: false });
    regla((await dirX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error, M.desactivada);
  });

  it("sin jefe y sin patrocinador elegido no se puede (N4)", async () => {
    const u = await objetivo({ jefeId: null });
    regla((await dirX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error, M.sinPatrocinador);
  });

  it("el Director no cambia a alguien de otra organización; Sistemas sí (H3)", async () => {
    const u = await objetivo({ sucursalId: sucY, jefeId: dirY.u.id });
    negado((await dirX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error, M.alcance);
    expect((await sisX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// cambiar_patrocinador
// ---------------------------------------------------------------------------

describe("cambiar_patrocinador", () => {
  it("cambia el patrocinador de un externo y deja la huella", async () => {
    const u = await objetivo({ rol: "EXTERNO", jefeId: ejeX.u.id });
    expect((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: u.id, p_jefe: gerX.u.id })).error).toBeNull();
    expect((await leerUsuario(u.id)).jefe_id).toBe(gerX.u.id);
    const h = await admin.from("usuarios_historial").select("jefe_id, cambiado_por").eq("usuario_id", u.id).is("vigente_hasta", null);
    expect(h.data).toEqual([{ jefe_id: gerX.u.id, cambiado_por: dirX.u.id }]);
  });

  it("un externo no se queda sin patrocinador (N4); un interno sí puede quedar sin jefe", async () => {
    const externo = await objetivo({ rol: "EXTERNO", jefeId: ejeX.u.id });
    regla((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: externo.id, p_jefe: null })).error, M.sinPatrocinador);
    const interno = await objetivo();
    expect((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: interno.id, p_jefe: null })).error).toBeNull();
  });

  it("a otro Director solo lo cambia Sistemas (N1)", async () => {
    negado((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: dirX2.u.id, p_jefe: dirX.u.id })).error, M.directorSoloSistemas);
    expect((await sisX.aal2.rpc("cambiar_patrocinador", { p_usuario: dirX2.u.id, p_jefe: null })).error).toBeNull();
  });

  it("el Director no cambia cuentas de otra organización ni pone jefes de otra (H3)", async () => {
    const enY = await objetivo({ sucursalId: sucY, jefeId: dirY.u.id });
    negado((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: enY.id, p_jefe: null })).error, M.alcance);
    const enX = await objetivo();
    negado((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: enX.id, p_jefe: dirY.u.id })).error, M.alcance);
  });
});

// ---------------------------------------------------------------------------
// modificar_cuenta (N2)
// ---------------------------------------------------------------------------

describe("modificar_cuenta", () => {
  const cambios = (u: string, extra: Record<string, unknown> = {}) => ({
    p_usuario: u,
    p_nombre: `Usuario ${sufijo()}`,
    p_nivel: "N2",
    p_sucursal: sucX2,
    p_rol: "GERENTE",
    p_solicitud: null,
    ...extra,
  });

  it("cambia nombre, nivel, sucursal y rol entre internos, sin tocar la bandera", async () => {
    // El objetivo tiene la bandera, así que con R4b (opción a) solo Sistemas lo
    // modifica; sisX comprueba que la modificación no reescribe esa columna.
    const u = await objetivo();
    await admin.from("usuarios").update({ sistemas: true }).eq("id", u.id);
    const args = cambios(u.id);
    expect((await sisX.aal2.rpc("modificar_cuenta", args)).error).toBeNull();
    expect(await leerUsuario(u.id)).toMatchObject({ nombre: args.p_nombre, nivel_comision: "N2", sucursal_id: sucX2, rol: "GERENTE", sistemas: true });
  });

  it("ascender a Director exige una solicitud autorizada para su correo, que queda COMPLETADA", async () => {
    const u = await objetivo();
    regla((await dirX.aal2.rpc("modificar_cuenta", cambios(u.id, { p_rol: "DIRECTOR_REGIONAL", p_sucursal: sucX1 }))).error, M.sinSolicitud);
    const solicitud = await solicitudAutorizada({ p_correo: u.correo, p_usuario: u.id });
    expect((await dirX.aal2.rpc("modificar_cuenta", cambios(u.id, { p_rol: "DIRECTOR_REGIONAL", p_sucursal: sucX1, p_solicitud: solicitud }))).error).toBeNull();
    expect((await leerUsuario(u.id)).rol).toBe("DIRECTOR_REGIONAL");
    expect(await leerSolicitud(solicitud)).toMatchObject({ estado: "COMPLETADA", usuario_id: u.id });
  });

  it("a otro Director solo lo modifica Sistemas (N1)", async () => {
    const args = { p_usuario: dirX2.u.id, p_nombre: `Director ${sufijo()}`, p_nivel: null, p_sucursal: sucX1, p_rol: "DIRECTOR_REGIONAL", p_solicitud: null };
    negado((await dirX.aal2.rpc("modificar_cuenta", args)).error, M.directorSoloSistemas);
    expect((await sisX.aal2.rpc("modificar_cuenta", args)).error).toBeNull();
  });

  it("no pasa a nadie a externo: eso es cambiar_a_externo", async () => {
    const u = await objetivo();
    regla((await dirX.aal2.rpc("modificar_cuenta", cambios(u.id, { p_rol: "EXTERNO" }))).error, M.cambioAExterno);
  });

  it("un externo no vuelve a interno (la regla de R3 sigue debajo)", async () => {
    const u = await objetivo({ rol: "EXTERNO", jefeId: ejeX.u.id });
    regla((await dirX.aal2.rpc("modificar_cuenta", cambios(u.id, { p_rol: "EJECUTIVO", p_sucursal: sucX1 }))).error, "Un externo no puede volver a ser interno");
  });

  it("el Director no mueve a nadie a una sucursal de otra organización (H3)", async () => {
    const u = await objetivo();
    negado((await dirX.aal2.rpc("modificar_cuenta", cambios(u.id, { p_sucursal: sucY }))).error, M.alcance);
  });
});

// ---------------------------------------------------------------------------
// desactivar_cuenta y reactivar_cuenta (H8, N1)
// ---------------------------------------------------------------------------

describe("desactivar_cuenta y reactivar_cuenta", () => {
  it("el Director desactiva y reactiva a un Ejecutivo de su organización, sin borrarlo", async () => {
    const u = await objetivo();
    expect((await dirX.aal2.rpc("desactivar_cuenta", { p_usuario: u.id })).error).toBeNull();
    expect((await leerUsuario(u.id)).activo).toBe(false);
    expect((await dirX.aal2.rpc("reactivar_cuenta", { p_usuario: u.id })).error).toBeNull();
    expect((await leerUsuario(u.id)).activo).toBe(true);
  });

  it("nadie se desactiva a sí mismo", async () => {
    regla((await sisX.aal2.rpc("desactivar_cuenta", { p_usuario: sisX.u.id })).error, M.aSiMismo);
  });

  for (const funcion of ["desactivar_cuenta", "reactivar_cuenta"]) {
    it(`${funcion}: a otro Director solo Sistemas (N1)`, async () => {
      const otro = await objetivo({ rol: "DIRECTOR_REGIONAL", jefeId: null });
      negado((await dirX.aal2.rpc(funcion, { p_usuario: otro.id })).error, M.directorSoloSistemas);
      expect((await sisX.aal2.rpc(funcion, { p_usuario: otro.id })).error).toBeNull();
    });

    it(`${funcion}: a alguien con la bandera Sistemas solo Sistemas (H8)`, async () => {
      const conBandera = await objetivo();
      await admin.from("usuarios").update({ sistemas: true }).eq("id", conBandera.id);
      negado((await dirX.aal2.rpc(funcion, { p_usuario: conBandera.id })).error, M.banderaSoloSistemas);
      expect((await sisX.aal2.rpc(funcion, { p_usuario: conBandera.id })).error).toBeNull();
    });

    it(`${funcion}: el Director no toca otra organización; Sistemas sí (H3)`, async () => {
      const enY = await objetivo({ sucursalId: sucY, jefeId: dirY.u.id });
      negado((await dirX.aal2.rpc(funcion, { p_usuario: enY.id })).error, M.alcance);
      expect((await sisX.aal2.rpc(funcion, { p_usuario: enY.id })).error).toBeNull();
    });
  }
});

// ---------------------------------------------------------------------------
// R4b: la bandera Sistemas protegida en los demás cambios (opción a y b).
// a: a alguien con la bandera solo lo modifica, cambia de patrocinador o pasa a
//    externo otra persona con la bandera (la misma protección que desactivar).
// b: sistemas = true y rol = EXTERNO nunca coexisten, llegue por donde llegue.
// ---------------------------------------------------------------------------

describe("R4b: la bandera Sistemas solo la administra Sistemas (opción a)", () => {
  // Pone la bandera a una cuenta objetivo, como en la vida real: por SQL.
  async function conBandera(opciones: Partial<Parameters<Registro["crearUsuario"]>[0]> = {}) {
    const u = await objetivo(opciones);
    expect((await admin.from("usuarios").update({ sistemas: true }).eq("id", u.id)).error).toBeNull();
    return u;
  }

  it("modificar_cuenta: a alguien con la bandera solo lo modifica Sistemas", async () => {
    const u = await conBandera();
    const args = { p_usuario: u.id, p_nombre: `Usuario ${sufijo()}`, p_nivel: null, p_sucursal: sucX1, p_rol: "EJECUTIVO", p_solicitud: null };
    negado((await dirX.aal2.rpc("modificar_cuenta", args)).error, M.banderaSoloSistemas);
    expect((await sisX.aal2.rpc("modificar_cuenta", args)).error).toBeNull();
  });

  it("cambiar_patrocinador: a alguien con la bandera solo lo cambia Sistemas", async () => {
    const u = await conBandera();
    negado((await dirX.aal2.rpc("cambiar_patrocinador", { p_usuario: u.id, p_jefe: dirX.u.id })).error, M.banderaSoloSistemas);
    expect((await sisX.aal2.rpc("cambiar_patrocinador", { p_usuario: u.id, p_jefe: dirX.u.id })).error).toBeNull();
  });
  // Para cambiar_a_externo la opción b es más fuerte (nadie, ni Sistemas, puede
  // pasar a externo a alguien con la bandera): se prueba en el bloque de abajo.
});

describe("R4b: una cuenta con la bandera Sistemas no puede ser externa (opción b)", () => {
  it("la base rechaza sistemas y EXTERNO juntos, llegue por donde llegue", async () => {
    // Un externo al que se le intenta poner la bandera.
    const ext = await objetivo({ rol: "EXTERNO", jefeId: ejeX.u.id });
    esperarError((await admin.from("usuarios").update({ sistemas: true }).eq("id", ext.id)).error, CHECK_VIOLADO, "usuarios_sistemas_no_externo");
    // Una cuenta con la bandera a la que se le intenta poner el rol EXTERNO.
    const conBandera = await objetivo();
    expect((await admin.from("usuarios").update({ sistemas: true }).eq("id", conBandera.id)).error).toBeNull();
    esperarError((await admin.from("usuarios").update({ rol: "EXTERNO", jefe_id: ejeX.u.id }).eq("id", conBandera.id)).error, CHECK_VIOLADO, "usuarios_sistemas_no_externo");
  });

  it("cambiar_a_externo no pasa a externo a alguien con la bandera, ni siquiera Sistemas", async () => {
    const u = await objetivo();
    expect((await admin.from("usuarios").update({ sistemas: true }).eq("id", u.id)).error).toBeNull();
    regla((await sisX.aal2.rpc("cambiar_a_externo", { p_usuario: u.id })).error, M.noExterna);
  });
});

// ---------------------------------------------------------------------------
// Solicitudes de alta de Director: solicitar, autorizar, cerrar (H1, H2, N3)
// ---------------------------------------------------------------------------

describe("solicitar_alta_director", () => {
  it("el Director pide un alta de su organización; nace PENDIENTE con su huella", async () => {
    const { data, error } = await solicitar(dirX.aal2);
    expect(error).toBeNull();
    expect(await leerSolicitud(data as string)).toMatchObject({ estado: "PENDIENTE", solicitada_por: dirX.u.id, usuario_id: null });
    const b = await admin.from("bitacora_cuentas").select("accion, actor_id").eq("solicitud_id", data as string);
    expect(b.data).toEqual([{ accion: "SOLICITUD_DIRECTOR", actor_id: dirX.u.id }]);
  });

  it("el correo debe ser del dominio oficial, y el dominio debe estar configurado", async () => {
    regla((await solicitar(dirX.aal2, { p_correo: `d-${sufijo()}@otro.test` })).error, M.dominio);
    await fijarParametro("dominio_correo_interno", null);
    regla((await solicitar(dirX.aal2)).error, M.sinDominio);
  });

  it("no hay dos solicitudes abiertas para el mismo correo", async () => {
    const correo = `d-${sufijo()}@${DOMINIO}`;
    expect((await solicitar(dirX.aal2, { p_correo: correo })).error).toBeNull();
    regla((await solicitar(sisX.aal2, { p_correo: correo.toUpperCase() })).error, M.solicitudDuplicada);
  });

  it("para un alta nueva, el correo no puede tener ya una cuenta", async () => {
    regla((await solicitar(dirX.aal2, { p_correo: ejeX.u.correo })).error, M.cuentaExiste);
  });

  it("para un ascenso, el correo es el de la cuenta y la cuenta es interna y no Director", async () => {
    const u = await objetivo();
    expect((await solicitar(dirX.aal2, { p_correo: u.correo, p_usuario: u.id })).error).toBeNull();
    regla((await solicitar(dirX.aal2, { p_correo: `otro-${sufijo()}@${DOMINIO}`, p_usuario: ejeX.u.id })).error, M.correoNoCoincide);
    regla((await solicitar(sisX.aal2, { p_correo: extX.u.correo, p_usuario: extX.u.id })).error, M.externoNoAsciende);
  });

  it("el Director no pide en otra organización; Sistemas sí (H3)", async () => {
    negado((await solicitar(dirX.aal2, { p_sucursal: sucY })).error, M.alcance);
    expect((await solicitar(sisX.aal2, { p_sucursal: sucY })).error).toBeNull();
  });
});

describe("autorizar_alta_director", () => {
  it("con la firma de Javi y la de Sistemas queda AUTORIZADA, con las dos huellas", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    expect((await firmar(javi.aal2, data as string, "AUTORIZADOR")).error).toBeNull();
    expect((await leerSolicitud(data as string)).estado).toBe("PENDIENTE");
    expect((await firmar(sisX.aal2, data as string, "SISTEMAS")).error).toBeNull();
    expect((await leerSolicitud(data as string)).estado).toBe("AUTORIZADA");
    const b = await admin.from("bitacora_cuentas").select("actor_id").eq("solicitud_id", data as string).eq("accion", "AUTORIZACION_DIRECTOR").order("id");
    expect(b.data).toEqual([{ actor_id: javi.u.id }, { actor_id: sisX.u.id }]);
  });

  it("solo el autorizador del parámetro firma como AUTORIZADOR (H1)", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    negado((await firmar(dirY.aal2, data as string, "AUTORIZADOR")).error, M.noAutorizador);
    negado((await firmar(sisX.aal2, data as string, "AUTORIZADOR")).error, M.noAutorizador);
  });

  it("con el parámetro vacío, nadie firma como AUTORIZADOR (H1)", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    await fijarParametro("autorizador_alta_director", null);
    negado((await firmar(javi.aal2, data as string, "AUTORIZADOR")).error, M.sinAutorizador);
  });

  it("la firma de Sistemas exige la bandera", async () => {
    const data = await nuevaSolicitud(sisX.aal2);
    negado((await firmar(dirX.aal2, data as string, "SISTEMAS")).error, M.firmaSistemas);
  });

  it("quien pidió el alta no la firma (H2)", async () => {
    const pidioSistemas = { data: await nuevaSolicitud(sisX.aal2) };
    negado((await firmar(sisX.aal2, pidioSistemas.data as string, "SISTEMAS")).error, M.quienPidio);
    const pidioJavi = { data: await nuevaSolicitud(javi.aal2) };
    negado((await firmar(javi.aal2, pidioJavi.data as string, "AUTORIZADOR")).error, M.quienPidio);
  });

  it("la misma persona no firma dos veces (índice único de R3)", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    expect((await firmar(javi.aal2, data as string, "AUTORIZADOR")).error).toBeNull();
    expect((await firmar(javi.aal2, data as string, "SISTEMAS")).error?.code).toBe("23505");
  });

  it("no se firma una solicitud que ya no está pendiente", async () => {
    const solicitud = await solicitudAutorizada();
    const { error } = await firmar(javi.aal2, solicitud, "AUTORIZADOR");
    expect(error).not.toBeNull();
  });

  it("Gerentes, Ejecutivos sin bandera y externos no firman", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    for (const quien of [gerX, ejeX, extX]) {
      negado((await firmar(quien.aal2, data as string, "SISTEMAS")).error, M.firmaSistemas);
      negado((await firmar(quien.aal2, data as string, "AUTORIZADOR")).error, M.noAutorizador);
    }
  });
});

describe("cerrar_solicitud_director (N3)", () => {
  const cerrar = (c: SupabaseClient, solicitud: string, estado: "RECHAZADA" | "CANCELADA") =>
    c.rpc("cerrar_solicitud_director", { p_solicitud: solicitud, p_estado: estado });

  it("quien pidió la cancela; nadie más", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    negado((await cerrar(sisX.aal2, data as string, "CANCELADA")).error, M.soloQuienPidio);
    expect((await cerrar(dirX.aal2, data as string, "CANCELADA")).error).toBeNull();
    expect((await leerSolicitud(data as string)).estado).toBe("CANCELADA");
  });

  it("Javi o Sistemas la rechazan; quien pidió (sin ser ninguno de los dos) no", async () => {
    const a = { data: await nuevaSolicitud(dirX.aal2) };
    negado((await cerrar(dirX.aal2, a.data as string, "RECHAZADA")).error, M.rechazar);
    expect((await cerrar(javi.aal2, a.data as string, "RECHAZADA")).error).toBeNull();
    const b = { data: await nuevaSolicitud(dirX.aal2) };
    expect((await cerrar(sisX.aal2, b.data as string, "RECHAZADA")).error).toBeNull();
  });

  it("una solicitud autorizada todavía se puede cancelar; una cerrada o completada, no", async () => {
    const solicitud = await solicitudAutorizada();
    expect((await cerrar(dirX.aal2, solicitud, "CANCELADA")).error).toBeNull();
    regla((await cerrar(dirX.aal2, solicitud, "CANCELADA")).error, M.cerrarEstado);
  });

  it("una solicitud cerrada ya no se firma", async () => {
    const data = await nuevaSolicitud(dirX.aal2);
    await cerrar(dirX.aal2, data as string, "CANCELADA");
    regla((await firmar(javi.aal2, data as string, "AUTORIZADOR")).error, M.noPendiente);
  });
});

// ---------------------------------------------------------------------------
// Autoridad sobre una invitación pendiente: cancelar (R5d-2) y reenviar (R5f).
// Las dos comparten privado.tiene_autoridad_sobre_invitacion, que mira el estado
// VIGENTE de quien llama: la bandera Sistemas, o ser Director Regional de esa
// organización AHORA. Haber sido quien invitó ya NO basta si perdió la autoridad
// (decisión de Fernando, 24/11/2026): la autorización es por estado vigente, no
// por identidad histórica. Ninguna de las dos recibe ya invitado_por.
// ---------------------------------------------------------------------------

describe("autoridad sobre una invitación: cancelar y reenviar (estado vigente)", () => {
  const funciones = ["puede_cancelar_invitacion", "puede_reenviar_invitacion"] as const;
  const puede = (c: SupabaseClient, fn: string, org: string) => c.rpc(fn, { p_organizacion: org });

  for (const fn of funciones) {
    it(`${fn}: Sistemas puede en cualquier organización (A: bandera)`, async () => {
      expect((await puede(sisX.aal2, fn, orgX)).data).toBe(true);
      expect((await puede(sisX.aal2, fn, orgY)).data).toBe(true);
    });

    it(`${fn}: un Director solo en su organización, no en otra (A: H3)`, async () => {
      expect((await puede(dirX.aal2, fn, orgX)).data).toBe(true);
      expect((await puede(dirX.aal2, fn, orgY)).data).toBe(false);
    });

    it(`${fn}: un Gerente o Ejecutivo (sin autoridad vigente) no, ni en su organización`, async () => {
      for (const quien of [gerX, ejeX]) expect((await puede(quien.aal2, fn, orgX)).data).toBe(false);
    });

    it(`${fn}: sin segundo factor (aal1) nadie; anon no la ejecuta`, async () => {
      negado((await puede(dirX.aal1, fn, orgX)).error, M.aal2);
      sinPermisoDeEjecutar((await puede(comoAnonimo(), fn, orgX)).error);
    });
  }

  it("quien invitó pero ya no es Director vigente no puede (ninguna de las dos): autoridad vigente, no histórica", async () => {
    // Un Director de X que pudo haber invitado; al degradarlo a Ejecutivo pierde
    // la autoridad, aunque siga siendo invitado_por de esa invitación.
    const u = await reg.crearUsuario({ sucursalId: sucX1, rol: "DIRECTOR_REGIONAL", jefeId: null });
    const sesion = await iniciarSesionConFactor(u.correo, u.contrasena, admin);
    for (const fn of funciones) expect((await puede(sesion, fn, orgX)).data).toBe(true);
    expect((await admin.from("usuarios").update({ rol: "EJECUTIVO" }).eq("id", u.id)).error).toBeNull();
    for (const fn of funciones) expect((await puede(sesion, fn, orgX)).data).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Parámetros de cuentas (H1 y pregunta 1)
// ---------------------------------------------------------------------------

describe("parametros_cuentas", () => {
  it("solo inserción: un renglón no se edita", async () => {
    const { data } = await admin.from("parametros_cuentas").select("id").in("id", parametros.slice(0, 1)).single();
    const { error } = await admin.from("parametros_cuentas").update({ valor: "otro.test" }).eq("id", data!.id);
    regla(error, M.parametroEditar);
  });

  it("el autorizador debe ser un usuario de la app", async () => {
    const { error } = await admin.from("parametros_cuentas").insert({ clave: "autorizador_alta_director", valor: "00000000-0000-4000-8000-000000000000" });
    regla(error, M.parametroUsuario);
  });

  it("el dominio va sin arroba, en minúsculas y con al menos un punto", async () => {
    for (const valor of ["@rls.test", "RLS.test", "rlstest", " rls.test"]) {
      const { error } = await admin.from("parametros_cuentas").insert({ clave: "dominio_correo_interno", valor });
      regla(error, M.parametroDominio);
    }
  });

  it("cada cambio de parámetro queda en la bitácora con el nombre de la clave", async () => {
    await fijarParametro("dominio_correo_interno", DOMINIO);
    const ultimo = parametros[parametros.length - 1];
    const { data: p } = await admin.from("parametros_cuentas").select("vigente_desde").eq("id", ultimo).single();
    const { data } = await admin.from("bitacora_cuentas").select("accion, campos, origen").eq("accion", "PARAMETRO").eq("momento", p!.vigente_desde);
    expect(data).toContainEqual({ accion: "PARAMETRO", campos: ["dominio_correo_interno"], origen: "service_role" });
  });
});

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

describe("Catálogo de R4", () => {
  const FUNCIONES = [
    "autorizar_alta_director",
    "cambiar_a_externo",
    "cambiar_patrocinador",
    "cerrar_solicitud_director",
    "cliente_tiene_origen",
    "crear_cliente_con_inversion",
    "desactivar_cuenta",
    "enviar_plan",
    "enviar_proyeccion",
    "modificar_cuenta",
    "pasar_prospecto_a_cliente",
    "puede_cancelar_invitacion",
    "puede_reenviar_invitacion",
    "reactivar_cuenta",
    "registrar_cuenta",
    "solicitar_alta_director",
    "sucursales_para_alta",
    "validar_alta_cuenta",
  ];

  it("las funciones de escritura de public son security definer, salvo crear_cliente_con_inversion, con search_path vacío; execute para authenticated y no para anon ni public", () => {
    const filas = consultarCatalogo(`
      select p.proname, p.prosecdef, array_to_string(p.proconfig, ','),
             has_function_privilege('authenticated', p.oid, 'execute'),
             has_function_privilege('anon', p.oid, 'execute'),
             exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype
      order by p.proname`);
    expect(filas.map((f) => f[0])).toEqual(FUNCIONES);
    // Excepción documentada (decisión de Fernando, 17/12/2026; igual que scripts/mutacion.mjs):
    // crear_cliente_con_inversion es security invoker a propósito, para que la RLS se aplique a
    // quien llama. Pendiente de revisión por quien escribió la migración antes de producción.
    // Las demás son security definer.
    const INVOKER = ["crear_cliente_con_inversion"];
    for (const f of filas) expect(f).toEqual([f[0], INVOKER.includes(f[0]) ? "f" : "t", 'search_path=""', "t", "f", "f"]);
  });

  it("authenticated sigue sin insert, update ni delete en las tablas de cuentas", () => {
    const filas = consultarCatalogo(`
      select t, has_table_privilege('authenticated', t, 'insert,update,delete'),
             exists (select 1 from information_schema.column_privileges c
                     where c.grantee = 'authenticated' and c.table_schema = 'public'
                       and c.table_name = split_part(t, '.', 2) and c.privilege_type in ('INSERT', 'UPDATE'))
      from unnest(array['public.usuarios', 'public.usuarios_historial', 'public.bitacora_cuentas',
                        'public.solicitudes_alta_director', 'public.autorizaciones_alta_director',
                        'public.parametros_cuentas']) t
      order by t`);
    for (const f of filas) expect(f).toEqual([f[0], "f", "f"]);
  });

  it("parametros_cuentas tiene RLS y ningún permiso para anon ni authenticated", () => {
    expect(
      consultarCatalogo(`
        select c.relrowsecurity,
               has_table_privilege('anon', c.oid, 'select,insert,update,delete'),
               has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')
        from pg_class c where c.oid = 'public.parametros_cuentas'::regclass`),
    ).toEqual([["t", "f", "f"]]);
  });
});
