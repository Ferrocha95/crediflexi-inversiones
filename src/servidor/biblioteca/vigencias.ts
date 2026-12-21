import "server-only";
import type { crearClienteServidor } from "../supabase/servidor";

/**
 * Documentos con fecha de vencimiento para la tarjeta de Inicio «Documentos
 * por vencer» (C:\dev\informes\biblioteca_versiones_plan.md, decisiones 3, 4 y
 * 12). Siempre con la sesión del usuario: la RLS deja solo los que puede ver
 * (un EXTERNO no ve los internos) y solo los activos para quien no administra.
 * Nunca con la llave de administración.
 */

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

export const MENSAJE_ERROR_LECTURA_DOCUMENTOS =
  "No se pudieron leer los documentos. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";

/** Tope de filas de la lectura. */
const MAXIMO_DOCUMENTOS = 500;

export interface DocumentoConVigencia {
  readonly id: string;
  readonly nombre: string;
  /** AAAA-MM-DD. */
  readonly fecha_vencimiento: string;
}

/** Activos con fecha de vencimiento, del que vence antes al que vence después. Lanza si la lectura falla. */
export async function listarDocumentosConVigencia(cliente: Cliente): Promise<DocumentoConVigencia[]> {
  const { data, error } = await cliente
    .from("biblioteca")
    .select("id, nombre, fecha_vencimiento")
    .not("fecha_vencimiento", "is", null)
    .is("archivado_en", null)
    .order("fecha_vencimiento", { ascending: true })
    .limit(MAXIMO_DOCUMENTOS);
  if (error) throw new Error(error.message);
  return (data ?? []) as DocumentoConVigencia[];
}
