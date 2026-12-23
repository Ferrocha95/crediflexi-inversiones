// Usuarios sintéticos de las pruebas e2e (dominio @e2e.test), creados con la
// llave de servicio de Supabase local. La llave solo vive en memoria (sale de
// `supabase status`, igual que en las pruebas RLS) y nunca se imprime. El
// proyecto "limpieza" borra todo al final.

import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { generarContrasena } from "../../scripts/contrasena.mjs";
import { leerEntornoLocal, OPCIONES_CLIENTE } from "../rls/entorno";
import { codigoTotp } from "../totp";

export const DOMINIO_E2E = "@e2e.test";
export const ORGANIZACION_E2E = "Organización E2E";
export const SUCURSAL_E2E = "Sucursal E2E";

/** La sesión compartida se guarda FUERA del repositorio. */
export const RUTA_SESION = path.join(os.tmpdir(), "crediflexi-e2e", "sesion.json");

export const USUARIO_PRINCIPAL = {
  correo: `principal${DOMINIO_E2E}`,
  nombre: "Ejecutiva E2E Principal",
  rol: "EJECUTIVO",
  rolLegible: "Ejecutivo",
} as const;

export interface UsuarioE2E {
  readonly correo: string;
  readonly contrasena: string;
  readonly authId: string;
  readonly usuarioId: string;
  /** Clave TOTP (base32) del segundo factor ya verificado; null si se creó sin factor. Nunca se imprime. */
  readonly secreto: string | null;
}

/**
 * Claves TOTP por correo, solo en la memoria de este proceso: entrar() las usa
 * para escribir el código en /acceso/segundo-factor. Las cuentas de prueba
 * también llevan MFA, sin excepción por dominio (decisión de Fernando, P3).
 */
const secretos = new Map<string, string>();

let cliente: SupabaseClient | null = null;
function admin(): SupabaseClient {
  if (cliente === null) {
    const { url, llaveSecreta } = leerEntornoLocal();
    // Barrera de la corrida en la base separada (rebanada 5, T3): si el guion fija
    // E2E_PUERTO_API, la API de Supabase debe estar en ese puerto. Sin la variable no hace nada.
    if (process.env.E2E_PUERTO_API && new URL(url).port !== process.env.E2E_PUERTO_API) throw new Error(`La base de Supabase de esta corrida no está en el puerto ${process.env.E2E_PUERTO_API}: no se preparan datos. Revisa en qué carpeta corres Playwright.`);
    cliente = createClient(url, llaveSecreta, OPCIONES_CLIENTE);
  }
  return cliente;
}

function falla(accion: string, mensaje: string): never {
  throw new Error(`No se pudo ${accion}: ${mensaje}`);
}

/** Crea la organización y la sucursal E2E (el setup lo hace una vez, antes de las pruebas). */
export async function crearOrganizacionE2E(): Promise<void> {
  const org = await admin().from("organizaciones").insert({ nombre: ORGANIZACION_E2E }).select("id").single();
  if (org.error) falla("crear la organización E2E", org.error.message);
  const suc = await admin().from("sucursales").insert({ organizacion_id: org.data.id, nombre: SUCURSAL_E2E }).select("id").single();
  if (suc.error) falla("crear la sucursal E2E", suc.error.message);
}

async function idSucursalE2E(): Promise<string> {
  const { data, error } = await admin().from("sucursales").select("id").eq("nombre", SUCURSAL_E2E).single();
  if (error) falla("leer la sucursal E2E", error.message);
  return data.id as string;
}

/**
 * Registra y verifica un factor TOTP para la cuenta, con su propia sesión (no
 * con la llave de servicio): inicia sesión con la contraseña, enroll, el código
 * calculado con tests/totp.ts y challengeAndVerify. Devuelve la clave.
 */
async function registrarFactorE2E(correo: string, contrasena: string): Promise<string> {
  const { url, llavePublicable } = leerEntornoLocal();
  const propio = createClient(url, llavePublicable, OPCIONES_CLIENTE);
  const sesion = await propio.auth.signInWithPassword({ email: correo, password: contrasena });
  if (sesion.error) falla(`iniciar sesión como ${correo} para registrar su segundo factor`, sesion.error.message);
  const alta = await propio.auth.mfa.enroll({ factorType: "totp", friendlyName: "App de autenticación" });
  if (alta.error) falla(`registrar el segundo factor de ${correo}`, alta.error.message);
  const verificacion = await propio.auth.mfa.challengeAndVerify({ factorId: alta.data.id, code: codigoTotp(alta.data.totp.secret) });
  if (verificacion.error) falla(`verificar el segundo factor de ${correo}`, verificacion.error.message);
  await propio.auth.signOut({ scope: "local" });
  return alta.data.totp.secret;
}

/**
 * Usuario activo con contraseña aleatoria (12 o más caracteres, minúscula,
 * mayúscula y dígito) y, salvo `sinFactor`, con su segundo factor TOTP ya
 * registrado y verificado.
 */
export async function crearUsuarioE2E(datos: { correo: string; nombre: string; rol: string; jefeId?: string; sinFactor?: boolean }): Promise<UsuarioE2E> {
  const contrasena = generarContrasena();
  const cuenta = await admin().auth.admin.createUser({ email: datos.correo, password: contrasena, email_confirm: true });
  if (cuenta.error) falla(`crear la cuenta ${datos.correo}`, cuenta.error.message);
  const fila = await admin()
    .from("usuarios")
    .insert({ auth_id: cuenta.data.user.id, nombre: datos.nombre, rol: datos.rol, sucursal_id: await idSucursalE2E(), jefe_id: datos.jefeId ?? null })
    .select("id")
    .single();
  if (fila.error) falla(`crear el usuario ${datos.nombre}`, fila.error.message);
  const secreto = datos.sinFactor ? null : await registrarFactorE2E(datos.correo, contrasena);
  if (secreto !== null) secretos.set(datos.correo, secreto);
  return { correo: datos.correo, contrasena, authId: cuenta.data.user.id, usuarioId: fila.data.id as string, secreto };
}

/** Correo único para un usuario de una sola prueba. */
export const correoUnico = (prefijo: string) => `${prefijo}.${Date.now()}.${Math.floor(Math.random() * 1e6)}${DOMINIO_E2E}`;

/**
 * Invita a una persona por correo (R5e): inviteUserByEmail manda el correo real a
 * Mailpit, con la cuenta invitada y sin confirmar. Además inserta su fila en
 * public.usuarios, como la dejaría registrar_cuenta de R5d al invitar, para que al
 * terminar el segundo factor la persona entre a la app. No fija contraseña: eso lo
 * hace ella al aceptar la invitación.
 */
export async function invitarE2E(correo: string, opciones?: { jefeId?: string; rol?: string }): Promise<{ correo: string; authId: string; usuarioId: string }> {
  const inv = await admin().auth.admin.inviteUserByEmail(correo);
  if (inv.error || !inv.data.user) falla(`invitar a ${correo}`, inv.error?.message ?? "sin usuario");
  const authId = inv.data.user.id;
  const fila = await admin()
    .from("usuarios")
    .insert({ auth_id: authId, nombre: "Invitada E2E", rol: opciones?.rol ?? "EJECUTIVO", sucursal_id: await idSucursalE2E(), jefe_id: opciones?.jefeId ?? null })
    .select("id")
    .single();
  if (fila.error) falla(`crear la fila de usuarios de ${correo}`, fila.error.message);
  return { correo, authId, usuarioId: fila.data.id as string };
}

/**
 * Siembra una invitación PENDIENTE como la deja darDeAltaCuenta (R6b): invita por
 * correo (Mailpit), escribe el amarre en app_metadata.alta (invitado_por,
 * organizacion_id, sucursal_id de la organización E2E) e inserta su fila en
 * public.usuarios. A diferencia de invitarE2E, SÍ pone el amarre, así que aparece
 * en listarInvitacionesPendientes. El teardown la limpia (@e2e.test).
 */
export async function invitarPendienteE2E(
  correo: string,
  opciones: { invitadoPor: string; nombre?: string; rol?: string; jefeId?: string },
): Promise<{ correo: string; authId: string; usuarioId: string }> {
  const sucursalId = await idSucursalE2E();
  const org = await admin().from("organizaciones").select("id").eq("nombre", ORGANIZACION_E2E).single();
  if (org.error) falla("leer la organización E2E", org.error.message);
  const organizacionId = org.data.id as string;

  const inv = await admin().auth.admin.inviteUserByEmail(correo);
  if (inv.error || !inv.data.user) falla(`invitar a ${correo}`, inv.error?.message ?? "sin usuario");
  const authId = inv.data.user.id;

  const amarre = await admin().auth.admin.updateUserById(authId, {
    app_metadata: { alta: { invitado_por: opciones.invitadoPor, organizacion_id: organizacionId, sucursal_id: sucursalId } },
  });
  if (amarre.error) falla(`escribir el amarre de ${correo}`, amarre.error.message);

  const fila = await admin()
    .from("usuarios")
    .insert({ auth_id: authId, nombre: opciones.nombre ?? "Invitada Pendiente E2E", rol: opciones.rol ?? "EJECUTIVO", sucursal_id: sucursalId, jefe_id: opciones.jefeId ?? null })
    .select("id")
    .single();
  if (fila.error) falla(`crear la fila de usuarios de ${correo}`, fila.error.message);
  return { correo, authId, usuarioId: fila.data.id as string };
}

/**
 * Reenvía la invitación a `correo` (lo que hace reenviarInvitacion vía invitar):
 * inviteUserByEmail a una cuenta invitada sin confirmar genera un token nuevo,
 * invalida el anterior y manda otro correo. Devuelve el authId (el mismo).
 */
export async function reinvitarE2E(correo: string): Promise<string> {
  const inv = await admin().auth.admin.inviteUserByEmail(correo);
  if (inv.error || !inv.data.user) falla(`reenviar la invitación a ${correo}`, inv.error?.message ?? "sin usuario");
  return inv.data.user.id;
}

/** true si la cuenta invitada ya se activó (confirmó el correo o inició sesión). */
export async function cuentaConfirmadaE2E(authId: string): Promise<boolean> {
  const { data, error } = await admin().auth.admin.getUserById(authId);
  if (error) falla("leer la cuenta invitada E2E", error.message);
  return data.user?.email_confirmed_at != null || data.user?.last_sign_in_at != null;
}

export async function desactivarUsuario(usuarioId: string): Promise<void> {
  const { error } = await admin().from("usuarios").update({ activo: false }).eq("id", usuarioId);
  if (error) falla("desactivar el usuario", error.message);
}

/** Pone la bandera Sistemas a una cuenta, como en la vida real: por SQL (aquí, el administrador). */
export async function marcarSistemasE2E(usuarioId: string): Promise<void> {
  const { error } = await admin().from("usuarios").update({ sistemas: true }).eq("id", usuarioId);
  if (error) falla("poner la bandera Sistemas", error.message);
}

/**
 * Cliente sintético de la cartera propia de un usuario E2E, con su primera
 * inversión (MXN). Lo crea el administrador con el ejecutivo explícito; la base
 * asigna el folio y anota el alta en el historial. Devuelve el id del cliente.
 */
export async function crearClienteCarteraE2E(datos: {
  ejecutivoId: string;
  nombre: string;
  telefono: string;
  monto: string;
  fechaVencimiento: string;
  notas?: string;
}): Promise<string> {
  const cliente = await admin()
    .from("cartera_clientes")
    .insert({ ejecutivo_id: datos.ejecutivoId, nombre: datos.nombre, telefono: datos.telefono, notas: datos.notas ?? "" })
    .select("id")
    .single();
  if (cliente.error) falla(`crear el cliente de cartera ${datos.nombre}`, cliente.error.message);
  const id = cliente.data.id as string;
  const inversion = await admin().from("cartera_inversiones").insert({ cliente_id: id, monto: datos.monto, fecha_vencimiento: datos.fechaVencimiento });
  if (inversion.error) falla(`crear la inversión del cliente ${datos.nombre}`, inversion.error.message);
  return id;
}

/** Prospecto sintético a nombre de un usuario E2E (lo crea el administrador, con el ejecutivo explícito). */
export async function crearProspectoE2E(datos: {
  ejecutivoId: string;
  nombre: string;
  contacto: string;
  estatus: "INTERESADO" | "INTERMITENTE" | "NO_INTERESADO";
  seguimiento?: string | null;
  comentarios?: string;
}): Promise<string> {
  const { data, error } = await admin()
    .from("prospectos")
    .insert({
      ejecutivo_id: datos.ejecutivoId,
      nombre: datos.nombre,
      contacto: datos.contacto,
      estatus: datos.estatus,
      seguimiento: datos.seguimiento ?? null,
      comentarios: datos.comentarios ?? "",
    })
    .select("id")
    .single();
  if (error) falla(`crear el prospecto ${datos.nombre}`, error.message);
  return data.id as string;
}

/**
 * Plan semanal sintético de una persona para la semana que se pida (rebanada 5,
 * T3). La base solo deja crear la semana siguiente; la llave de servicio puede
 * preparar cualquier semana, solo para pruebas. Crea la versión en borrador, le
 * agrega los bloques y, si se pide "enviada", la envía (como el envío real). El
 * número de versión lo pone la base. La limpieza la hace borrarTodoE2E.
 */
export async function crearPlanE2E(datos: {
  ejecutivoId: string;
  lunes: string;
  estado: "borrador" | "enviada";
  bloques: readonly { fecha: string; hora: string; donde: string; que: string }[];
}): Promise<string> {
  const version = await admin()
    .from("plan_versiones")
    .insert({ ejecutivo_id: datos.ejecutivoId, semana: datos.lunes, estado: "borrador" })
    .select("id")
    .single();
  if (version.error) falla(`crear el plan E2E de la semana ${datos.lunes}`, version.error.message);
  const id = version.data.id as string;
  if (datos.bloques.length > 0) {
    const filas = datos.bloques.map((b) => ({ version_id: id, fecha: b.fecha, hora: b.hora, donde: b.donde, que: b.que }));
    const { error } = await admin().from("plan_bloques").insert(filas);
    if (error) falla(`agregar los bloques del plan E2E de la semana ${datos.lunes}`, error.message);
  }
  if (datos.estado === "enviada") {
    const { error } = await admin().from("plan_versiones").update({ estado: "enviada", enviada_en: new Date().toISOString() }).eq("id", id);
    if (error) falla(`enviar el plan E2E de la semana ${datos.lunes}`, error.message);
  }
  return id;
}

/**
 * Proyección semanal sintética, igual que crearPlanE2E: versión en borrador, sus
 * filas (inversionistas = prospectos del dueño, cantidad y cierre como texto
 * decimal) y, si se pide, el envío.
 */
export async function crearProyeccionE2E(datos: {
  ejecutivoId: string;
  lunes: string;
  estado: "borrador" | "enviada";
  filas: readonly { prospectoId: string; fecha: string; cantidad: string; cierre: string }[];
}): Promise<string> {
  const version = await admin()
    .from("proyeccion_versiones")
    .insert({ ejecutivo_id: datos.ejecutivoId, semana: datos.lunes, estado: "borrador" })
    .select("id")
    .single();
  if (version.error) falla(`crear la proyección E2E de la semana ${datos.lunes}`, version.error.message);
  const id = version.data.id as string;
  if (datos.filas.length > 0) {
    const filas = datos.filas.map((f) => ({ version_id: id, prospecto_id: f.prospectoId, fecha: f.fecha, cantidad: f.cantidad, cierre: f.cierre }));
    const { error } = await admin().from("proyeccion_filas").insert(filas);
    if (error) falla(`agregar las filas de la proyección E2E de la semana ${datos.lunes}`, error.message);
  }
  if (datos.estado === "enviada") {
    const { error } = await admin().from("proyeccion_versiones").update({ estado: "enviada", enviada_en: new Date().toISOString() }).eq("id", id);
    if (error) falla(`enviar la proyección E2E de la semana ${datos.lunes}`, error.message);
  }
  return id;
}

/**
 * Elemento sintético de la Biblioteca en la organización E2E, creado por el
 * administrador (organización y autor explícitos). Si es archivo, sube al
 * bucket unos bytes PDF sintéticos.
 */
export async function crearElementoBibliotecaE2E(datos: {
  subidoPor: string;
  categoria: "HERRAMIENTAS" | "MULTIMEDIA" | "EMPRESA" | "CAPACITACION";
  nombre: string;
  descripcion?: string;
  enlace?: string;
  archivado?: boolean;
  /** Subcarpeta de la misma sección; sin ella, Sin carpeta. */
  carpetaId?: string;
  /** Columnas extra de la fila (versiones y vigencias: fecha_vencimiento, visibilidad). */
  extra?: Record<string, unknown>;
}): Promise<string> {
  const org = await admin().from("organizaciones").select("id").eq("nombre", ORGANIZACION_E2E).single();
  if (org.error) falla("leer la organización E2E", org.error.message);
  const base = { organizacion_id: org.data.id, subido_por: datos.subidoPor, categoria: datos.categoria, nombre: datos.nombre, descripcion: datos.descripcion ?? "" };
  let fila: Record<string, unknown>;
  if (datos.enlace !== undefined) {
    fila = { ...base, tipo: "ENLACE", enlace: datos.enlace };
  } else {
    const ruta = `${org.data.id}/${randomUUID()}.pdf`;
    const bytes = new TextEncoder().encode(`%PDF-1.4
% Documento sintético E2E
%%EOF
`);
    const subida = await admin().storage.from("biblioteca").upload(ruta, bytes, { contentType: "application/pdf" });
    if (subida.error) falla(`subir el archivo ${datos.nombre}`, subida.error.message);
    fila = { ...base, tipo: "ARCHIVO", ruta, tipo_mime: "application/pdf", tamano_bytes: bytes.length };
  }
  if (datos.archivado) fila.archivado_en = new Date().toISOString();
  if (datos.carpetaId !== undefined) fila.carpeta_id = datos.carpetaId;
  if (datos.extra !== undefined) Object.assign(fila, datos.extra);
  const { data, error } = await admin().from("biblioteca").insert(fila).select("id").single();
  if (error) falla(`crear el elemento ${datos.nombre}`, error.message);
  return data.id as string;
}

/** Subcarpeta sintética de la Biblioteca en la organización E2E, creada por el administrador. */
export async function crearCarpetaBibliotecaE2E(datos: {
  creadoPor: string;
  categoria: "HERRAMIENTAS" | "MULTIMEDIA" | "EMPRESA" | "CAPACITACION";
  nombre: string;
}): Promise<string> {
  const org = await admin().from("organizaciones").select("id").eq("nombre", ORGANIZACION_E2E).single();
  if (org.error) falla("leer la organización E2E", org.error.message);
  const { data, error } = await admin()
    .from("biblioteca_carpetas")
    .insert({ organizacion_id: org.data.id, creado_por: datos.creadoPor, categoria: datos.categoria, nombre: datos.nombre })
    .select("id")
    .single();
  if (error) falla(`crear la carpeta ${datos.nombre}`, error.message);
  return data.id as string;
}

/** Ids de las filas de biblioteca o de biblioteca_carpetas con ese nombre (para limpiar lo creado desde la pantalla). */
export async function idsConNombreE2E(tabla: "biblioteca" | "biblioteca_carpetas", nombre: string): Promise<string[]> {
  const { data, error } = await admin().from(tabla).select("id").eq("nombre", nombre);
  if (error) falla(`buscar ${nombre} en ${tabla}`, error.message);
  return data.map((f) => f.id as string);
}

/**
 * Borra, con el administrador, las carpetas con esos ids. Van DESPUÉS de sus
 * elementos (biblioteca.carpeta_id es "on delete restrict").
 */
export async function borrarCarpetasBibliotecaE2E(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await admin().from("biblioteca_carpetas").delete().in("id", [...ids]);
  if (error) falla("borrar las carpetas de biblioteca E2E", error.message);
}

/** Cuántas de esas carpetas siguen existiendo. */
export async function restosCarpetasE2E(ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const r = await admin().from("biblioteca_carpetas").select("id", { count: "exact", head: true }).in("id", [...ids]);
  if (r.error) falla("contar las carpetas de biblioteca E2E", r.error.message);
  return r.count ?? -1;
}

/** Rutas en el bucket de los elementos con esos ids (los enlaces no tienen). */
async function rutasDeElementos(ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const { data, error } = await admin().from("biblioteca").select("ruta").in("id", [...ids]);
  if (error) falla("leer las rutas de la biblioteca E2E", error.message);
  return data.map((f) => f.ruta as string | null).filter((r): r is string => r !== null);
}

/**
 * Borra, con el administrador, las filas de biblioteca con esos ids y sus
 * objetos del bucket. Devuelve las rutas borradas, para comprobar después que
 * no quedó ninguna.
 */
export async function borrarElementosBibliotecaE2E(ids: readonly string[]): Promise<string[]> {
  const rutas = await rutasDeElementos(ids);
  if (ids.length > 0) {
    const { error } = await admin().from("biblioteca").delete().in("id", [...ids]);
    if (error) falla("borrar las filas de biblioteca E2E", error.message);
  }
  if (rutas.length > 0) {
    const { error } = await admin().storage.from("biblioteca").remove(rutas);
    if (error) falla("borrar los objetos de biblioteca E2E", error.message);
  }
  return rutas;
}

/** Cuántas de esas filas y de esos objetos siguen existiendo. */
export async function restosBibliotecaE2E(ids: readonly string[], rutas: readonly string[]): Promise<{ filas: number; objetos: number }> {
  let filas = 0;
  if (ids.length > 0) {
    const r = await admin().from("biblioteca").select("id", { count: "exact", head: true }).in("id", [...ids]);
    if (r.error) falla("contar las filas de biblioteca E2E", r.error.message);
    filas = r.count ?? -1;
  }
  let objetos = 0;
  for (const ruta of rutas) {
    const carpeta = ruta.slice(0, ruta.indexOf("/"));
    const nombre = ruta.slice(ruta.indexOf("/") + 1);
    const lista = await admin().storage.from("biblioteca").list(carpeta, { search: nombre });
    if (lista.error) falla("listar los objetos de biblioteca E2E", lista.error.message);
    objetos += lista.data.filter((o) => o.name === nombre).length;
  }
  return { filas, objetos };
}

/** Ids de Auth de todas las cuentas @e2e.test. */
async function cuentasE2E(): Promise<string[]> {
  const ids: string[] = [];
  for (let pagina = 1; ; pagina++) {
    const { data, error } = await admin().auth.admin.listUsers({ page: pagina, perPage: 1000 });
    if (error) falla("listar las cuentas E2E", error.message);
    for (const u of data.users) if (u.email?.toLowerCase().endsWith(DOMINIO_E2E)) ids.push(u.id);
    if (data.users.length < 1000) break;
  }
  return ids;
}

/** Id de la fila de usuarios de una cuenta E2E, o null si no existe. */
export async function idUsuarioE2E(correo: string): Promise<string | null> {
  const { data: cuentas, error: errorCuentas } = await admin().auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (errorCuentas) falla("listar las cuentas E2E", errorCuentas.message);
  const cuenta = cuentas.users.find((u) => u.email?.toLowerCase() === correo.toLowerCase());
  if (cuenta === undefined) return null;
  const { data, error } = await admin().from("usuarios").select("id").eq("auth_id", cuenta.id).maybeSingle();
  if (error) falla("leer el usuario E2E", error.message);
  return (data?.id as string | undefined) ?? null;
}

/** Cuánto queda de lo E2E: cuentas, filas de usuarios, sus prospectos, sus clientes de cartera y la organización. */
export async function contarRestosE2E(
  idsUsuarios: readonly string[],
): Promise<{ cuentas: number; usuarios: number; prospectos: number; organizaciones: number; clientesCartera: number }> {
  const cuentas = (await cuentasE2E()).length;
  const u = await admin().from("usuarios").select("id", { count: "exact", head: true }).in("id", [...idsUsuarios]);
  const p = await admin().from("prospectos").select("id", { count: "exact", head: true }).in("ejecutivo_id", [...idsUsuarios]);
  const o = await admin().from("organizaciones").select("id", { count: "exact", head: true }).eq("nombre", ORGANIZACION_E2E);
  // Clientes de cartera propia de los usuarios E2E (sus inversiones e historial caen con ellos en borrarTodoE2E).
  const c = await admin().from("cartera_clientes").select("id", { count: "exact", head: true }).in("ejecutivo_id", [...idsUsuarios]);
  for (const r of [u, p, o, c]) if (r.error) falla("contar los restos E2E", r.error.message);
  return { cuentas, usuarios: u.count ?? -1, prospectos: p.count ?? -1, organizaciones: o.count ?? -1, clientesCartera: c.count ?? -1 };
}

/** Ids de las filas de usuarios de todas las cuentas E2E. */
export async function idsUsuariosE2E(): Promise<string[]> {
  const ids = await cuentasE2E();
  if (ids.length === 0) return [];
  const { data, error } = await admin().from("usuarios").select("id").in("auth_id", ids);
  if (error) falla("leer los usuarios E2E", error.message);
  return data.map((u) => u.id as string);
}

/**
 * Filas de biblioteca y objetos del bucket de la organización E2E, y luego sus
 * carpetas: van antes que los usuarios y la organización (biblioteca.subido_por,
 * biblioteca.organizacion_id, biblioteca.carpeta_id,
 * biblioteca_carpetas.creado_por y biblioteca_carpetas.organizacion_id son
 * "on delete restrict").
 */
async function borrarBibliotecaE2E(): Promise<void> {
  const orgs = await admin().from("organizaciones").select("id").eq("nombre", ORGANIZACION_E2E);
  if (orgs.error) falla("buscar la organización E2E", orgs.error.message);
  for (const { id } of orgs.data) {
    const filas = await admin().from("biblioteca").delete().eq("organizacion_id", id);
    if (filas.error) falla("borrar la biblioteca E2E", filas.error.message);
    for (;;) {
      const lista = await admin().storage.from("biblioteca").list(id as string, { limit: 1000 });
      if (lista.error) falla("listar los archivos E2E", lista.error.message);
      if (lista.data.length === 0) break;
      const borrar = await admin().storage.from("biblioteca").remove(lista.data.map((o) => `${id}/${o.name}`));
      if (borrar.error) falla("borrar los archivos E2E", borrar.error.message);
      if (borrar.data.length === 0) falla("borrar los archivos E2E", "no se borró ninguno");
    }
    const carpetas = await admin().from("biblioteca_carpetas").delete().eq("organizacion_id", id);
    if (carpetas.error) falla("borrar las carpetas de biblioteca E2E", carpetas.error.message);
  }
}

/** Cuántas filas de biblioteca quedan de la organización E2E. */
export async function contarBibliotecaE2E(): Promise<number> {
  const orgs = await admin().from("organizaciones").select("id").eq("nombre", ORGANIZACION_E2E);
  if (orgs.error) falla("buscar la organización E2E", orgs.error.message);
  if (orgs.data.length === 0) return 0;
  const r = await admin().from("biblioteca").select("id", { count: "exact", head: true }).in("organizacion_id", orgs.data.map((o) => o.id as string));
  if (r.error) falla("contar la biblioteca E2E", r.error.message);
  return r.count ?? -1;
}

/**
 * Borra, en este orden: los elementos de la biblioteca E2E y sus objetos del
 * bucket, luego sus carpetas, luego los usuarios @e2e.test (con sus prospectos)
 * y la organización E2E.
 */
export async function borrarTodoE2E(): Promise<void> {
  await borrarBibliotecaE2E();
  const ids = await cuentasE2E();
  if (ids.length > 0) {
    // prospectos.ejecutivo_id es "on delete restrict": se borran antes que los usuarios.
    // Orden por llaves foráneas: proyecciones y planes, prospectos, cartera, y al final
    // los usuarios (cada uno impide borrar al siguiente si va antes).
    const usuarios = await admin().from("usuarios").select("id").in("auth_id", ids);
    if (usuarios.error) falla("leer los usuarios E2E", usuarios.error.message);
    const idsUsuarios = usuarios.data.map((u) => u.id as string);
    if (idsUsuarios.length > 0) {
      // proyeccion_filas.prospecto_id es "on delete restrict": las versiones (y sus filas, en cascada) van primero.
      const v = await admin().from("proyeccion_versiones").delete().in("ejecutivo_id", idsUsuarios);
      if (v.error) falla("borrar las proyecciones E2E", v.error.message);
      // plan_versiones.ejecutivo_id es "on delete restrict"; los bloques caen en cascada con su versión.
      const pl = await admin().from("plan_versiones").delete().in("ejecutivo_id", idsUsuarios);
      if (pl.error) falla("borrar los planes E2E", pl.error.message);
      const p = await admin().from("prospectos").delete().in("ejecutivo_id", idsUsuarios);
      if (p.error) falla("borrar los prospectos E2E", p.error.message);
      // Cartera propia (rebanada 7, tramo 6): cartera_clientes.ejecutivo_id y el historial
      // son "on delete restrict" hacia usuarios, y el historial y las inversiones hacia el
      // cliente: primero el historial y las inversiones, luego los clientes. Va después de
      // los prospectos (decisión h, V-6): prospectos.cliente_id es "on delete restrict"
      // hacia el cliente, así que un prospecto convertido impide borrar su cliente.
      // Cada paso borra solo lo que encuentra: sin filas E2E no falla y se puede repetir.
      const clientes = await admin().from("cartera_clientes").select("id").in("ejecutivo_id", idsUsuarios);
      if (clientes.error) falla("leer los clientes de cartera E2E", clientes.error.message);
      const idsClientes = clientes.data.map((c) => c.id as string);
      if (idsClientes.length > 0) {
        const h = await admin().from("cartera_historial_ejecutivo").delete().in("cliente_id", idsClientes);
        if (h.error) falla("borrar el historial de cartera E2E", h.error.message);
        const inv = await admin().from("cartera_inversiones").delete().in("cliente_id", idsClientes);
        if (inv.error) falla("borrar las inversiones de cartera E2E", inv.error.message);
        const cc = await admin().from("cartera_clientes").delete().in("id", idsClientes);
        if (cc.error) falla("borrar los clientes de cartera E2E", cc.error.message);
      }
      const j = await admin().from("usuarios").update({ jefe_id: null }).in("id", idsUsuarios);
      if (j.error) falla("soltar los jefes E2E", j.error.message);
    }
    const filas = await admin().from("usuarios").delete().in("auth_id", ids);
    if (filas.error) falla("borrar los usuarios E2E", filas.error.message);
    // La bitácora de cuentas no tiene llave foránea: se borra aparte.
    if (idsUsuarios.length > 0) {
      const b = await admin().from("bitacora_cuentas").delete().in("usuario_id", idsUsuarios);
      if (b.error) falla("borrar la bitácora E2E", b.error.message);
    }
    for (const id of ids) {
      const { error } = await admin().auth.admin.deleteUser(id);
      if (error) falla("borrar una cuenta E2E", error.message);
    }
  }
  const orgs = await admin().from("organizaciones").select("id").eq("nombre", ORGANIZACION_E2E);
  if (orgs.error) falla("buscar la organización E2E", orgs.error.message);
  for (const { id } of orgs.data) {
    const s = await admin().from("sucursales").delete().eq("organizacion_id", id);
    if (s.error) falla("borrar la sucursal E2E", s.error.message);
    const o = await admin().from("organizaciones").delete().eq("id", id);
    if (o.error) falla("borrar la organización E2E", o.error.message);
  }
}

/** Milisegundos hasta el siguiente paso de 30 s del TOTP, más un margen. */
const hastaSiguientePaso = () => 30_000 - (Date.now() % 30_000) + 500;

/**
 * Completa /acceso/segundo-factor: escribe el código (o, si la cuenta no tiene
 * factor, lo registra por la pantalla con la clave que muestra). Si Auth
 * rechaza el código, por ejemplo porque se acaba de usar ese mismo código al
 * registrar el factor, espera al siguiente paso de 30 s y lo intenta una vez más.
 */
export async function completarSegundoFactor(page: Page, correo: string): Promise<void> {
  const registrar = page.getByRole("button", { name: "Generar mi código QR" });
  const campo = page.getByLabel("Código de 6 dígitos");
  await expect(registrar.or(campo)).toBeVisible({ timeout: 20_000 });
  let boton = "Verificar";
  if (await registrar.isVisible()) {
    await registrar.click();
    await expect(campo).toBeVisible({ timeout: 20_000 });
    const clave = ((await page.getByText(/^[A-Z2-7]{4}( [A-Z2-7]{1,4})+$/).textContent()) ?? "").replace(/\s/g, "");
    secretos.set(correo, clave);
    boton = "Activar y entrar";
  }
  const secreto = secretos.get(correo);
  if (secreto === undefined) throw new Error(`No hay clave TOTP en memoria para ${correo}: créalo con crearUsuarioE2E en este mismo proceso.`);
  const incorrecto = page.getByRole("alert").filter({ hasText: "El código no es correcto" });
  for (let intento = 0; intento < 2; intento++) {
    await campo.fill(codigoTotp(secreto));
    await page.getByRole("button", { name: boton }).click();
    const resultado = await Promise.race([
      page.waitForURL((u) => !u.pathname.startsWith("/acceso"), { timeout: 20_000 }).then(() => "dentro" as const),
      incorrecto.waitFor({ timeout: 20_000 }).then(() => "rechazado" as const),
    ]);
    if (resultado === "dentro") return;
    await page.waitForTimeout(hastaSiguientePaso());
  }
  throw new Error(`Auth rechazó dos veces el código TOTP de ${correo}.`);
}

/**
 * Entra por la pantalla de acceso, completa el segundo factor (obligatorio) y
 * espera a salir de /acceso.
 */
export async function entrar(page: Page, correo: string, contrasena: string, ruta = "/acceso"): Promise<void> {
  await page.goto(ruta);
  await page.getByLabel("Correo").fill(correo);
  await page.getByLabel("Contraseña").fill(contrasena);
  await page.getByRole("button", { name: "Entrar" }).click();
  // Con varias pruebas iniciando sesión a la vez, Auth puede tardar más de los 5 s por omisión.
  await page.waitForURL((u) => u.pathname !== "/acceso", { timeout: 20_000 });
  if (new URL(page.url()).pathname === "/acceso/segundo-factor") await completarSegundoFactor(page, correo);
  await expect(page).not.toHaveURL(/\/acceso/, { timeout: 20_000 });
}
