"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { headers } from "next/headers";
import { TOPES_IMPORTACION } from "../../../aplicacion/excel/archivo";
import { fechaIsoEnMexico } from "../../../aplicacion/fecha";
import { avisosProspecto } from "../../../aplicacion/pipeline/avisos";
import { MENSAJE_FORMA_INVALIDA, validarId, validarProspecto, type ErroresProspecto, type ProspectoValido } from "../../../aplicacion/pipeline/entrada";
import { MENSAJE_ERROR_DESCONOCIDO, mensajeDeErrorBase } from "../../../aplicacion/pipeline/errores";
import { puedeTenerCartera } from "../../../aplicacion/carteraPropia/acceso";
import { validarInversionDeConversion } from "../../../aplicacion/carteraPropia/conversion";
import { MENSAJES_ACCIONES, mensajeDeErrorCartera } from "../../../aplicacion/carteraPropia/textos";
import { MENSAJE_SESION_EXPIRADA } from "../../../componentes/acceso/textos";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../servidor/guardiaHost";
import { leerParametrosPipeline } from "../../../servidor/parametros";
import { leerDueno, listarProspectos } from "../../../servidor/pipeline/consultas";
import { usuarioActual } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

/*
 * Acciones del pipeline: crear, editar, archivar, restaurar, importar y pasar
 * a cliente. Una acción del
 * servidor es un endpoint público, así que cada una, por su cuenta:
 *   1. repite el guardia de host del proxy (no es seguridad real, ver guardiaHost.ts);
 *   2. exige un usuario activo con usuarioActual();
 *   3. valida lo recibido (`unknown`) con Zod;
 *   4. escribe con la sesión del usuario, así que RLS tiene la última palabra.
 * Nadie borra: se archiva. Al crear no se manda ejecutivo_id (lo pone la base).
 * confirmarImportacion inserta las filas de un Excel ya revisado en la vista
 * previa, pero no confía en ella: vuelve a validar todo.
 * pasarACliente (decisión h, V-4) además revisa el rol en el servidor (solo
 * EJECUTIVO y EXTERNO) antes de tocar la base, y convierte con una sola
 * llamada a public.pasar_prospecto_a_cliente, que repite todos los controles.
 */

export type RespuestaPipeline =
  | { readonly ok: true; readonly id: string; readonly avisos: readonly string[] }
  | { readonly ok: false; readonly mensaje: string; readonly errores: ErroresProspecto };

const RUTA = "/pipeline";
const MENSAJE_NO_ENCONTRADO = "No se encontró el prospecto. Puede que ya no exista o que no tengas acceso; recarga la página.";
const MENSAJE_ARCHIVADO = "Este prospecto está archivado. Restáuralo antes de editarlo.";
const MENSAJE_SIN_CAMBIO = "No se guardó el cambio: el prospecto cambió mientras tanto. Recarga la página y vuelve a intentar.";
const SOLO_EL_DUENO = {
  editar: "Solo el dueño puede editar este prospecto.",
  archivar: "Solo el dueño puede archivar este prospecto.",
  restaurar: "Solo el dueño puede restaurar este prospecto.",
  pasar: "Solo el dueño puede pasar este prospecto a cliente.",
} as const;

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

const fallo = (mensaje: string, errores: ErroresProspecto = {}): RespuestaPipeline => ({ ok: false, mensaje, errores });

/** Avisos no bloqueantes, contra los activos que el usuario puede ver ahora. */
async function avisosDe(cliente: Cliente, id: string, p: ProspectoValido): Promise<string[]> {
  try {
    // Los convertidos dan un aviso que no bloquea (decisión h, V-3b).
    const [activos, convertidos, parametros] = await Promise.all([
      listarProspectos(cliente, { archivados: false }),
      listarProspectos(cliente, { convertidos: true }),
      leerParametrosPipeline(),
    ]);
    if (!parametros.ok) return [];
    const ctx = { hoy: fechaIsoEnMexico(new Date()), diasAvisoSeguimiento: parametros.valor.diasAvisoSeguimiento, activos, convertidos };
    return avisosProspecto({ id, seguimiento: p.seguimiento, contacto: p.contacto }, ctx);
  } catch {
    return []; // Ya se guardó: no leer los avisos no es motivo para reportar un error.
  }
}

/** Comprueba que el prospecto exista para el usuario y sea suyo. null si puede seguir. */
async function revisarDueno(
  cliente: Cliente,
  id: string,
  usuarioId: string,
  accion: keyof typeof SOLO_EL_DUENO,
): Promise<{ readonly error: RespuestaPipeline } | { readonly error: null; readonly archivado: boolean }> {
  let dueno;
  try {
    dueno = await leerDueno(cliente, id);
  } catch {
    return { error: fallo(MENSAJE_ERROR_DESCONOCIDO) };
  }
  if (dueno === null) return { error: fallo(MENSAJE_NO_ENCONTRADO) };
  if (dueno.ejecutivoId !== usuarioId) return { error: fallo(SOLO_EL_DUENO[accion]) };
  return { error: null, archivado: dueno.archivadoEn !== null };
}

export async function crearProspecto(entrada: unknown): Promise<RespuestaPipeline> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (usuario === null) return fallo(MENSAJE_SESION_EXPIRADA);
  const v = validarProspecto(entrada);
  if (!v.ok) return fallo(v.mensaje, v.errores);

  const cliente = await crearClienteServidor();
  const { data, error } = await cliente.from("prospectos").insert(v.valor).select("id").single();
  if (error) return fallo(mensajeDeErrorBase(error));
  revalidatePath(RUTA);
  return { ok: true, id: data.id as string, avisos: await avisosDe(cliente, data.id as string, v.valor) };
}

export async function editarProspecto(id: unknown, entrada: unknown): Promise<RespuestaPipeline> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (usuario === null) return fallo(MENSAJE_SESION_EXPIRADA);
  const prospectoId = validarId(id);
  if (prospectoId === null) return fallo(MENSAJE_FORMA_INVALIDA);
  const v = validarProspecto(entrada);
  if (!v.ok) return fallo(v.mensaje, v.errores);

  const cliente = await crearClienteServidor();
  const revision = await revisarDueno(cliente, prospectoId, usuario.id, "editar");
  if (revision.error !== null) return revision.error;
  if (revision.archivado) return fallo(MENSAJE_ARCHIVADO);

  const { data, error } = await cliente.from("prospectos").update(v.valor).eq("id", prospectoId).is("archivado_en", null).select("id");
  if (error) return fallo(mensajeDeErrorBase(error));
  if (data.length === 0) return fallo(MENSAJE_SIN_CAMBIO);
  revalidatePath(RUTA);
  return { ok: true, id: prospectoId, avisos: await avisosDe(cliente, prospectoId, v.valor) };
}

export async function archivarProspecto(id: unknown): Promise<RespuestaPipeline> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (usuario === null) return fallo(MENSAJE_SESION_EXPIRADA);
  const prospectoId = validarId(id);
  if (prospectoId === null) return fallo(MENSAJE_FORMA_INVALIDA);

  const cliente = await crearClienteServidor();
  const revision = await revisarDueno(cliente, prospectoId, usuario.id, "archivar");
  if (revision.error !== null) return revision.error;
  if (!revision.archivado) {
    // La hora la pone el servidor; además, un trigger de la base la fija con now().
    const { data, error } = await cliente
      .from("prospectos")
      .update({ archivado_en: new Date().toISOString() })
      .eq("id", prospectoId)
      .is("archivado_en", null)
      .select("id");
    if (error) return fallo(mensajeDeErrorBase(error));
    if (data.length === 0) return fallo(MENSAJE_SIN_CAMBIO);
  }
  revalidatePath(RUTA);
  return { ok: true, id: prospectoId, avisos: [] };
}

export async function restaurarProspecto(id: unknown): Promise<RespuestaPipeline> {
  if (!hostAutorizado((await headers()).get("host"))) return fallo(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (usuario === null) return fallo(MENSAJE_SESION_EXPIRADA);
  const prospectoId = validarId(id);
  if (prospectoId === null) return fallo(MENSAJE_FORMA_INVALIDA);

  const cliente = await crearClienteServidor();
  const revision = await revisarDueno(cliente, prospectoId, usuario.id, "restaurar");
  if (revision.error !== null) return revision.error;
  if (revision.archivado) {
    const { data, error } = await cliente.from("prospectos").update({ archivado_en: null }).eq("id", prospectoId).select("id");
    if (error) return fallo(mensajeDeErrorBase(error));
    if (data.length === 0) return fallo(MENSAJE_SIN_CAMBIO);
  }
  revalidatePath(RUTA);
  return { ok: true, id: prospectoId, avisos: [] };
}

export type RespuestaImportacion =
  | { readonly ok: true; readonly insertadas: number }
  | { readonly ok: false; readonly mensaje: string; readonly filas: readonly number[] };

/** Lo que manda el navegador: el número de fila de Excel y la fila ya normalizada. */
const ESQUEMA_IMPORTACION = z
  .array(z.strictObject({ fila: z.number().int().min(1).max(1_048_576), datos: z.unknown() }))
  .min(1)
  .max(TOPES_IMPORTACION.filas);

/**
 * Inserta las filas de la vista previa a nombre del usuario, en UN solo insert
 * de arreglo: si alguna falla, no se inserta ninguna. Antes vuelve a validar
 * cada fila con las reglas del alta (incluido el guardia de datos sensibles);
 * una sola fila inválida rechaza todo e indica cuál.
 */
export async function confirmarImportacion(filas: unknown): Promise<RespuestaImportacion> {
  const sinFilas = (mensaje: string): RespuestaImportacion => ({ ok: false, mensaje, filas: [] });
  if (!hostAutorizado((await headers()).get("host"))) return sinFilas(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (usuario === null) return sinFilas(MENSAJE_SESION_EXPIRADA);
  const forma = ESQUEMA_IMPORTACION.safeParse(filas);
  if (!forma.success) return sinFilas(MENSAJE_FORMA_INVALIDA);

  const validas: ProspectoValido[] = [];
  const filaDeValida: number[] = [];
  const invalidas: { fila: number; motivo: string }[] = [];
  for (const f of forma.data) {
    const v = validarProspecto(f.datos);
    if (v.ok) {
      validas.push(v.valor);
      filaDeValida.push(f.fila);
    } else invalidas.push({ fila: f.fila, motivo: Object.values(v.errores).join(" ") || v.mensaje });
  }
  if (invalidas.length > 0) {
    const [primera] = invalidas;
    const mas = invalidas.length > 1 ? ` y ${invalidas.length - 1} más` : "";
    return {
      ok: false,
      mensaje: `No se importó ningún prospecto: la fila ${primera.fila} no es válida (${primera.motivo})${mas}. Corrige el archivo y vuelve a intentar.`,
      filas: invalidas.map((i) => i.fila),
    };
  }

  const cliente = await crearClienteServidor();

  // Decisión h, V-3b: no se confía en la vista previa. Si una fila coincide por
  // teléfono con un prospecto que ya es cliente (de los que la sesión ve), no se
  // inserta ninguna. El mensaje indica la fila, sin datos del cliente.
  let convertidos;
  try {
    convertidos = await listarProspectos(cliente, { convertidos: true });
  } catch {
    return sinFilas("No se importó ningún prospecto: no se pudo comprobar si algún teléfono ya es de un cliente. Vuelve a intentar.");
  }
  const telefonosDeClientes = new Set(convertidos.map((c) => c.contacto));
  const coinciden = filaDeValida.filter((_, i) => telefonosDeClientes.has(validas[i].contacto));
  if (coinciden.length > 0) {
    const [primera] = coinciden;
    const cuales = coinciden.length > 1 ? `la fila ${primera} y ${coinciden.length - 1} más coinciden` : `la fila ${primera} coincide`;
    return {
      ok: false,
      mensaje: `No se importó ningún prospecto: ${cuales} con un prospecto que ya es cliente; no se puede importar de nuevo.`,
      filas: coinciden,
    };
  }

  const { data, error } = await cliente.from("prospectos").insert(validas).select("id");
  if (error) return sinFilas(`No se importó ningún prospecto: ${mensajeDeErrorBase(error)}`);
  revalidatePath(RUTA);
  return { ok: true, insertadas: data.length };
}

export type RespuestaConversion =
  | { readonly ok: true; readonly id: string; readonly folio: string }
  | { readonly ok: false; readonly mensaje: string; readonly errores: Partial<Record<"monto" | "fechaVencimiento" | "fechaDeposito", string>> };

const falloConversion = (mensaje: string, errores: Partial<Record<"monto" | "fechaVencimiento" | "fechaDeposito", string>> = {}): RespuestaConversion => ({
  ok: false,
  mensaje,
  errores,
});

const MENSAJE_ARCHIVADO_CONVERSION = "El prospecto está archivado: restáuralo antes de pasarlo a cliente.";
const MENSAJE_SIN_PERMISO_CONVERSION = "No tienes permiso para pasar este prospecto a cliente.";
const MENSAJE_YA_CONVERTIDO = "Este prospecto ya fue convertido en cliente. Recarga la página.";

/**
 * Textos propios de public.pasar_prospecto_a_cliente
 * (20261221130000_cartera_conversion_folio.sql, líneas 243–280). Solo estos se
 * reenvían tal cual, y solo si coinciden exactamente; cualquier otro texto de
 * la base se traduce y nunca se muestra (P-V4-3, aprobado el 22/12/2026).
 */
const TEXTOS_DE_LA_CONVERSION: ReadonlySet<string> = new Set([
  "Para pasar un prospecto a cliente necesitas entrar con tu segundo factor.",
  "Tu sesión no es válida o tu usuario no está activo.",
  "Solo los ejecutivos y los externos tienen clientes propios.",
  "Solo el dueño puede pasar este prospecto a cliente.",
  MENSAJE_ARCHIVADO_CONVERSION,
  "Este prospecto ya fue convertido en cliente.",
]);

function mensajeDeErrorConversion(error: { readonly code?: string; readonly message?: string }): string {
  if (error.message !== undefined && TEXTOS_DE_LA_CONVERSION.has(error.message)) return error.message;
  if (error.code === "23505" && error.message?.includes('"prospectos_cliente_id_key"')) return MENSAJE_YA_CONVERTIDO;
  return mensajeDeErrorCartera(error, MENSAJE_SIN_PERMISO_CONVERSION);
}

/**
 * Pasa un prospecto propio a cliente con su primera inversión (decisión h).
 * El monto viaja como texto, nunca como number. Devuelve el id y el folio del
 * cliente nuevo; el folio va sin prefijo (CAR- solo se muestra en pantalla).
 */
export async function pasarACliente(prospectoId: unknown, inversion: unknown): Promise<RespuestaConversion> {
  if (!hostAutorizado((await headers()).get("host"))) return falloConversion(MENSAJE_HOST_NO_AUTORIZADO);
  const usuario = await usuarioActual();
  if (usuario === null) return falloConversion(MENSAJE_SESION_EXPIRADA);
  if (!puedeTenerCartera(usuario)) return falloConversion(MENSAJES_ACCIONES.sinCartera);
  const id = validarId(prospectoId);
  if (id === null) return falloConversion(MENSAJE_FORMA_INVALIDA);
  const v = validarInversionDeConversion(inversion);
  if (!v.ok) return falloConversion(MENSAJES_ACCIONES.revisaCampos, v.errores);

  const cliente = await crearClienteServidor();
  const revision = await revisarDueno(cliente, id, usuario.id, "pasar");
  if (revision.error !== null) return falloConversion(revision.error.ok ? MENSAJE_ERROR_DESCONOCIDO : revision.error.mensaje);
  if (revision.archivado) return falloConversion(MENSAJE_ARCHIVADO_CONVERSION);

  const { data, error } = await cliente
    .rpc("pasar_prospecto_a_cliente", {
      p_prospecto: id,
      p_monto: v.valor.monto.toFixed(2),
      p_fecha_vencimiento: v.valor.fechaVencimiento,
      p_fecha_deposito: v.valor.fechaDeposito,
    })
    .single();
  if (error) return falloConversion(mensajeDeErrorConversion(error));
  const creado = data as { readonly cliente_id: string; readonly folio: string };
  revalidatePath(RUTA);
  revalidatePath("/clientes");
  return { ok: true, id: creado.cliente_id, folio: creado.folio };
}
