/**
 * Quién ve las pantallas con datos de la plataforma (/cartera y /cartera/eventos).
 * Decisión de Fernando del 10/12/2026: DIRECTOR_REGIONAL y GERENTE. Nadie más,
 * con o sin bandera: la bandera Sistemas NO concede acceso a estas pantallas
 * (sigue sirviendo para /cuentas). Es una LISTA PERMITIDA: EJECUTIVO, EXTERNO, un
 * rol desconocido o el texto vacío se niegan, aunque el tipo Rol no los conozca.
 * Pura: la usan las páginas (en el servidor) y el menú (solo visual).
 */

/** Roles que ven los datos de la plataforma. */
export const ROLES_PLATAFORMA: readonly string[] = ["DIRECTOR_REGIONAL", "GERENTE"];

/**
 * Solo el rol decide. Recibe el usuario completo (con su bandera Sistemas) a
 * propósito, para dejar claro que la bandera se ignora aquí.
 */
export function puedeVerPlataforma(usuario: { readonly rol: string; readonly sistemas?: boolean }): boolean {
  return ROLES_PLATAFORMA.includes(usuario.rol);
}
