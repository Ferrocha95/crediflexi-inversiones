/**
 * Quién tiene Plan semanal y Proyección (menú, /plan-semanal, su descarga en
 * Excel y la sección de plan y proyección del Envío del viernes).
 *
 * Decisión 1 de Fernando del 15/12/2026 (C:\dev\informes\login_google_plan.md
 * §15): EJECUTIVO, GERENTE y DIRECTOR_REGIONAL. El EXTERNO no los ve; su acceso
 * a lo demás no cambia. Es una LISTA PERMITIDA: EXTERNO, un rol desconocido o
 * el texto vacío se niegan.
 *
 * Es para la pantalla y las rutas: lo que cada quien escribe y envía lo decide
 * la base (privado.puede_editar_semana_de, enviar_plan, enviar_proyeccion).
 * Pura.
 */

/** Roles que tienen Plan semanal y Proyección. */
export const ROLES_PLAN_SEMANAL: readonly string[] = ["EJECUTIVO", "GERENTE", "DIRECTOR_REGIONAL"];

export function puedeVerPlanSemanal(usuario: { readonly rol: string }): boolean {
  return ROLES_PLAN_SEMANAL.includes(usuario.rol);
}
