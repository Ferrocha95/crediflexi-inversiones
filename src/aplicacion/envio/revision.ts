import { avisosProspecto } from "../pipeline/avisos";

/**
 * Revisión previa al envío del viernes: los mismos avisos no bloqueantes del
 * pipeline (docs/FORMATOS_EXCEL.md §3), aplicados a los prospectos activos que
 * lleva el Excel de un ejecutivo. El teléfono repetido se compara dentro del
 * mismo archivo. "Listo" = sin avisos (decisión de Fernando, 13/11/2026).
 * Solo avisa: la descarga no se bloquea.
 */

export interface ProspectoRevision {
  readonly id: string;
  readonly nombre: string;
  /** Ya normalizado a 10 dígitos. */
  readonly contacto: string;
  /** AAAA-MM-DD o null. */
  readonly seguimiento: string | null;
}

export interface ContextoRevision {
  /** Hoy en la Ciudad de México, AAAA-MM-DD. */
  readonly hoy: string;
  readonly diasAvisoSeguimiento: number;
}

export interface RevisionEnvio {
  readonly listo: boolean;
  readonly total: number;
  /** En el orden de la lista recibida. */
  readonly conAvisos: readonly { readonly id: string; readonly nombre: string; readonly avisos: readonly string[] }[];
}

export function revisarEnvio(prospectos: readonly ProspectoRevision[], ctx: ContextoRevision): RevisionEnvio {
  const contexto = { ...ctx, activos: prospectos };
  const conAvisos = prospectos
    .map((p) => ({ id: p.id, nombre: p.nombre, avisos: avisosProspecto(p, contexto) }))
    .filter((r) => r.avisos.length > 0);
  return { listo: conAvisos.length === 0, total: prospectos.length, conAvisos };
}
