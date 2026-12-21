import { fechaDeTextoIso } from "../fecha";
import { estadoVigencia } from "./vigencia";

/**
 * Filas de la tarjeta de Inicio «Documentos por vencer»
 * (C:\dev\informes\biblioteca_versiones_plan.md). Entran los documentos que
 * vencen de hoy al primer corte del parámetro de Biblioteca; los vencidos no
 * (siguen en /biblioteca con su aviso), igual que en la tarjeta de
 * vencimientos de la cartera. La lista ya llega filtrada por la RLS: solo lo
 * que el usuario puede ver. Es puro.
 */

export interface DocumentoVigencia {
  readonly id: string;
  readonly nombre: string;
  /** AAAA-MM-DD. */
  readonly fecha_vencimiento: string;
}

export interface FilaDocumentoPorVencer {
  readonly id: string;
  readonly nombre: string;
  readonly vigencia: "por vencer";
  /** DD/MM/AAAA. */
  readonly fecha: string;
  /** Enlace al documento en la Biblioteca. */
  readonly href: string;
}

export function documentosPorVencerInicio(entrada: {
  readonly documentos: readonly DocumentoVigencia[];
  /** AAAA-MM-DD en la Ciudad de México. */
  readonly hoy: string;
  readonly cortes: readonly number[];
}): { readonly dias: number; readonly filas: FilaDocumentoPorVencer[] } {
  const { documentos, hoy, cortes } = entrada;
  const dias = cortes[0];
  const filas = documentos
    .map((d) => ({ d, e: estadoVigencia(d.fecha_vencimiento, hoy, cortes) }))
    .filter(({ e }) => e.estado === "POR_VENCER" && e.dias <= dias)
    .sort((a, b) => a.d.fecha_vencimiento.localeCompare(b.d.fecha_vencimiento) || a.d.nombre.localeCompare(b.d.nombre))
    .map(({ d }) => ({
      id: d.id,
      nombre: d.nombre,
      vigencia: "por vencer" as const,
      fecha: fechaDeTextoIso(d.fecha_vencimiento),
      href: `/biblioteca#documento-${d.id}`,
    }));
  return { dias, filas };
}
