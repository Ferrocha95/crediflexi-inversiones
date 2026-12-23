import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Decimal } from "../../domain/comun/decimal";
import { ROLES_CON_CARTERA, ROLES_LECTURA_CADENA } from "../../aplicacion/carteraPropia/acceso";
import { MENSAJE_ERROR_LECTURA_CARTERA } from "../../aplicacion/carteraPropia/textos";
import type { UsuarioSesion } from "../sesion";
import type { InversionInicio } from "../../aplicacion/inicio/vencimientos";

export { MENSAJE_ERROR_LECTURA_CARTERA };

/**
 * Lecturas de la cartera propia. Siempre con el cliente de la sesión del
 * usuario (crearClienteServidor), así que RLS decide qué filas ve cada quien:
 * el dueño y su cadena de mando (decisión d). Aquí solo se filtra por el
 * ejecutivo que pide la pantalla.
 *
 * Solo columnas de la cartera, nunca `*`. El monto se pide como texto
 * (`monto::text`) para no pasar por un number: se convierte a Decimal.
 */

export interface InversionLeida {
  readonly id: string;
  /** MXN */
  readonly monto: Decimal;
  readonly fechaVencimiento: string;
  readonly fechaDeposito: string | null;
  readonly archivadoEn: string | null;
}

export interface ClienteLeido {
  readonly id: string;
  readonly ejecutivoId: string;
  readonly folio: string;
  readonly nombre: string;
  readonly telefono: string;
  readonly notas: string;
  readonly archivadoEn: string | null;
  readonly inversiones: readonly InversionLeida[];
}

const COLUMNAS =
  "id, ejecutivo_id, folio, nombre, telefono, notas, archivado_en, " +
  "inversiones:cartera_inversiones(id, monto::text, fecha_vencimiento, fecha_deposito, archivado_en)";

interface FilaInversion {
  id: string;
  monto: string | number;
  fecha_vencimiento: string;
  fecha_deposito: string | null;
  archivado_en: string | null;
}

interface FilaCliente {
  id: string;
  ejecutivo_id: string;
  folio: string;
  nombre: string;
  telefono: string;
  notas: string;
  archivado_en: string | null;
  inversiones: FilaInversion[] | null;
}

function aCliente(f: FilaCliente): ClienteLeido {
  return {
    id: f.id,
    ejecutivoId: f.ejecutivo_id,
    folio: f.folio,
    nombre: f.nombre,
    telefono: f.telefono,
    notas: f.notas,
    archivadoEn: f.archivado_en,
    inversiones: (f.inversiones ?? []).map((i) => ({
      id: i.id,
      monto: new Decimal(String(i.monto)),
      fechaVencimiento: i.fecha_vencimiento,
      fechaDeposito: i.fecha_deposito,
      archivadoEn: i.archivado_en,
    })),
  };
}

/**
 * Clientes de un ejecutivo, con sus inversiones: los activos o los archivados.
 * Lanza un Error con MENSAJE_ERROR_LECTURA_CARTERA si la base falla.
 */
export async function listarClientes(
  cliente: SupabaseClient,
  opciones: { readonly ejecutivoId: string; readonly archivados: boolean },
): Promise<ClienteLeido[]> {
  const base = cliente.from("cartera_clientes").select(COLUMNAS).eq("ejecutivo_id", opciones.ejecutivoId);
  const consulta = opciones.archivados ? base : base.is("archivado_en", null);
  const { data, error } = await consulta.order("nombre");
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  const clientes = (data as unknown as FilaCliente[]).map(aCliente);
  return opciones.archivados ? clientes.filter((c) => c.archivadoEn !== null) : clientes;
}

/**
 * Inicio, tarjeta de vencimientos (tramo 5b): los clientes activos de esos
 * ejecutivos, con todas sus inversiones (las archivadas y las fechas las filtra
 * la función pura). Con la sesión del usuario: la RLS limita además a su
 * cadena. Sin ids no consulta. Lanza un Error con MENSAJE_ERROR_LECTURA_CARTERA
 * si la base falla.
 */
export async function listarInversionesVigentes(cliente: SupabaseClient, ejecutivoIds: readonly string[]): Promise<InversionInicio[]> {
  if (ejecutivoIds.length === 0) return [];
  const { data, error } = await cliente.from("cartera_clientes").select(COLUMNAS).in("ejecutivo_id", [...ejecutivoIds]).is("archivado_en", null);
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  return (data as unknown as FilaCliente[]).flatMap((c) =>
    (c.inversiones ?? []).map(
      (i): InversionInicio => ({
        id: i.id,
        clienteId: c.id,
        cliente: c.nombre,
        ejecutivoId: c.ejecutivo_id,
        monto: new Decimal(String(i.monto)),
        fechaVencimiento: i.fecha_vencimiento,
        archivada: i.archivado_en !== null,
        clienteArchivado: c.archivado_en !== null,
      }),
    ),
  );
}

/**
 * Dueño y estado de un cliente, para revisar en el servidor antes de editar o
 * archivar. null si no existe o el usuario no lo ve. Lanza un Error con
 * MENSAJE_ERROR_LECTURA_CARTERA si la base falla.
 */
export async function leerDuenoCliente(
  cliente: SupabaseClient,
  id: string,
): Promise<{ readonly ejecutivoId: string; readonly archivadoEn: string | null } | null> {
  const { data, error } = await cliente.from("cartera_clientes").select("id, ejecutivo_id, archivado_en").eq("id", id).maybeSingle();
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  if (data === null) return null;
  const fila = data as { ejecutivo_id: string; archivado_en: string | null };
  return { ejecutivoId: fila.ejecutivo_id, archivadoEn: fila.archivado_en };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un cambio de ejecutivo del cliente (historial). Sin ids de personas: solo qué pasó y cuándo. */
export interface CambioHistorial {
  readonly origen: string;
  readonly cambiadoEn: string;
}

/**
 * Prospecto de origen del cliente (decisión h, UC-8):
 * - null: el cliente no viene de un prospecto;
 * - { visible: false }: viene de uno, pero la sesión no lo ve (por ejemplo,
 *   tras un cambio de ejecutivo); no se dice nada más de él;
 * - { visible: true, … }: la sesión lo ve; solo lectura.
 */
export type OrigenCliente =
  | null
  | { readonly visible: false }
  | { readonly visible: true; readonly nombre: string; readonly creadoEn: string; readonly comentarios: string };

export interface FichaClienteLeida extends ClienteLeido {
  readonly historial: readonly CambioHistorial[];
  readonly origen: OrigenCliente;
}

/**
 * Origen de un cliente que la sesión ya ve. Primero lee el prospecto con la
 * sesión (la RLS de prospectos decide); si no lo ve, pregunta a
 * public.cliente_tiene_origen, que solo responde sí o no (migración
 * 20261222120000). Lanza un Error con MENSAJE_ERROR_LECTURA_CARTERA si
 * cualquiera de las dos lecturas falla.
 */
async function leerOrigen(cliente: SupabaseClient, id: string): Promise<OrigenCliente> {
  const visto = await cliente.from("prospectos").select("nombre, creado_en, comentarios").eq("cliente_id", id).maybeSingle();
  if (visto.error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  if (visto.data !== null) {
    const p = visto.data as { nombre: string; creado_en: string; comentarios: string | null };
    return { visible: true, nombre: p.nombre, creadoEn: p.creado_en, comentarios: p.comentarios ?? "" };
  }
  const { data, error } = await cliente.rpc("cliente_tiene_origen", { p_cliente: id });
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  return data === true ? { visible: false } : null;
}

/**
 * Ficha de un cliente, con sus inversiones, su historial y su prospecto de
 * origen. null si no existe o la sesión no lo ve (RLS). Lanza un Error con
 * MENSAJE_ERROR_LECTURA_CARTERA si la base falla.
 */
export async function leerCliente(cliente: SupabaseClient, id: string): Promise<FichaClienteLeida | null> {
  // Un id que no es UUID no existe: no se manda a la base (daría un error de tipo).
  if (!UUID.test(id)) return null;
  const { data, error } = await cliente
    .from("cartera_clientes")
    .select(`${COLUMNAS}, historial:cartera_historial_ejecutivo(origen, cambiado_en)`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  if (data === null) return null;
  const fila = data as unknown as FilaCliente & { historial: { origen: string; cambiado_en: string }[] | null };
  const origen = await leerOrigen(cliente, id);
  return {
    ...aCliente(fila),
    historial: (fila.historial ?? [])
      .map((h) => ({ origen: h.origen, cambiadoEn: h.cambiado_en }))
      .sort((a, b) => a.cambiadoEn.localeCompare(b.cambiadoEn)),
    origen,
  };
}

interface FilaUsuario {
  id: string;
  nombre: string;
  rol: string;
  activo: boolean;
  jefe_id: string | null;
  sucursal: { organizacion_id: string } | null;
}

/**
 * Dueños de cartera (EJECUTIVO o EXTERNO activos) en la cadena de mando de
 * quien consulta, para el selector del gerente y el director (decisión d): se
 * baja por jefe_id dentro de su organización, como privado.subordinados. Lee
 * public.usuarios con la sesión. Otros roles: lista vacía sin consultar. Lanza
 * un Error con MENSAJE_ERROR_LECTURA_CARTERA si la base falla.
 */
export async function listarDuenosCadena(
  cliente: SupabaseClient,
  yo: Pick<UsuarioSesion, "id" | "rol">,
): Promise<{ readonly id: string; readonly nombre: string }[]> {
  if (!ROLES_LECTURA_CADENA.includes(yo.rol)) return [];
  const { data, error } = await cliente
    .from("usuarios")
    .select("id, nombre, rol, activo, jefe_id, sucursal:sucursales!usuarios_sucursal_id_fkey(organizacion_id)");
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_CARTERA);
  const personas = (data ?? []) as unknown as FilaUsuario[];
  const mia = personas.find((p) => p.id === yo.id);
  if (!mia?.sucursal) return [];
  const organizacion = mia.sucursal.organizacion_id;
  const deLaOrganizacion = personas.filter((p) => p.sucursal?.organizacion_id === organizacion);

  const abajo = new Set<string>();
  let nivel = new Set([yo.id]);
  while (nivel.size > 0) {
    const siguiente = new Set<string>();
    for (const p of deLaOrganizacion) {
      if (p.jefe_id !== null && nivel.has(p.jefe_id) && !abajo.has(p.id) && p.id !== yo.id) {
        abajo.add(p.id);
        siguiente.add(p.id);
      }
    }
    nivel = siguiente;
  }
  return deLaOrganizacion
    .filter((p) => abajo.has(p.id) && p.activo && ROLES_CON_CARTERA.includes(p.rol))
    .map((p) => ({ id: p.id, nombre: p.nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.id.localeCompare(b.id));
}
