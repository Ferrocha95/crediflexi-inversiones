import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Decimal } from "../../domain/comun/decimal";
import { MENSAJE_ERROR_LECTURA_CARTERA } from "../../aplicacion/carteraPropia/textos";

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
