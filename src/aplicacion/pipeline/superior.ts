/**
 * Quién es «superior» en el pipeline: ve el filtro por ejecutivo, la lista de
 * ejecutivos visibles y el texto de introducción para superiores.
 *
 * Decisión de Fernando del 15/12/2026, A3 (C:\dev\informes\login_google_plan.md
 * §12): solo GERENTE y DIRECTOR_REGIONAL. Es una LISTA PERMITIDA: EJECUTIVO,
 * EXTERNO, un rol desconocido o el texto vacío no son superiores. Antes, las
 * páginas usaban «todo lo que no sea EJECUTIVO», y un EXTERNO veía la opción de
 * elegir ejecutivo.
 *
 * Es solo para la pantalla: lo que cada quien ve lo decide la base (RLS).
 * Pura: la usan las páginas del pipeline en el servidor.
 */

/** Roles que son superiores en el pipeline. */
export const ROLES_SUPERIOR_PIPELINE: readonly string[] = ["GERENTE", "DIRECTOR_REGIONAL"];

export function esSuperiorEnPipeline(rol: string): boolean {
  return ROLES_SUPERIOR_PIPELINE.includes(rol);
}
