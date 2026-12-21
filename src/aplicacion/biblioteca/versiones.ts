/**
 * Versiones de un documento de la Biblioteca (C:\dev\informes\biblioteca_versiones_plan.md).
 * La versión de número mayor es la vigente; las anteriores quedan en el
 * historial y no se pierden (decisión 1 del 21/12/2026). Sin límite de
 * versiones (decisión 11). Es puro.
 */

export interface VersionDocumento {
  readonly numero: number;
}

/** De la más nueva a la más antigua. No muta la entrada. */
export function ordenarVersiones<V extends VersionDocumento>(versiones: readonly V[]): V[] {
  return [...versiones].sort((a, b) => b.numero - a.numero);
}

/** La vigente (la de número mayor); null si no hay ninguna. */
export function versionActual<V extends VersionDocumento>(versiones: readonly V[]): V | null {
  return ordenarVersiones(versiones)[0] ?? null;
}
