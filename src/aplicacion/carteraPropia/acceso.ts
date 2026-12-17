/**
 * Quién tiene cartera propia (Clientes) y quién la lee o la cambia. Puras: las
 * usan las páginas y acciones en el servidor; la base lo vuelve a revisar con
 * RLS (C:\dev\informes\cartera_propia_plan.md §3 y §8).
 *
 * - Decisión e: solo EJECUTIVO y EXTERNO tienen clientes propios. GERENTE y
 *   DIRECTOR_REGIONAL leen los clientes de sus ejecutivos según la cadena de
 *   mando, pero no crean, editan ni eliminan clientes propios.
 * - Decisión d: la cadena de mando es la de jefe_id (privado.subordinados);
 *   el director no ve toda la organización, solo su cadena. Los superiores no
 *   editan los clientes de su cadena.
 * - Listas permitidas: un rol desconocido, en minúsculas o vacío se niega. La
 *   bandera Sistemas no concede nada aquí.
 */

/** Roles con clientes propios. */
export const ROLES_CON_CARTERA: readonly string[] = ["EJECUTIVO", "EXTERNO"];

/** Roles que leen los clientes de su cadena de mando. */
export const ROLES_LECTURA_CADENA: readonly string[] = ["GERENTE", "DIRECTOR_REGIONAL"];

interface Usuario {
  readonly id: string;
  readonly rol: string;
}

/** Solo el rol decide; la bandera Sistemas se ignora a propósito. */
export function puedeTenerCartera(usuario: { readonly rol: string; readonly sistemas?: boolean }): boolean {
  return ROLES_CON_CARTERA.includes(usuario.rol);
}

/** Dar de alta clientes propios: los mismos roles que tienen cartera. */
export function puedeCrearCliente(usuario: { readonly rol: string; readonly sistemas?: boolean }): boolean {
  return puedeTenerCartera(usuario);
}

/**
 * Leer la cartera de `duenoId`: el dueño, si tiene cartera; o el gerente o el
 * director, si el dueño está en su cadena (`subordinados`, de
 * privado.subordinados). El ejecutivo y el externo no leen la cadena, aunque
 * tengan a alguien debajo (la red de un externo).
 */
export function puedeVerCarteraDe(usuario: Usuario, duenoId: string, subordinados: readonly string[]): boolean {
  if (puedeTenerCartera(usuario) && usuario.id === duenoId) return true;
  return ROLES_LECTURA_CADENA.includes(usuario.rol) && subordinados.includes(duenoId);
}

/** Editar clientes e inversiones: solo el dueño, si tiene cartera. */
export function puedeEditarCarteraDe(usuario: Usuario, duenoId: string): boolean {
  return puedeTenerCartera(usuario) && usuario.id === duenoId;
}

/**
 * Eliminar un cliente en la app es archivarlo: nadie lo borra de la base
 * (§3 del plan). Lo hace solo el dueño, igual que editar.
 */
export function puedeEliminarClienteDe(usuario: Usuario, duenoId: string): boolean {
  return puedeEditarCarteraDe(usuario, duenoId);
}

/**
 * Quién entra a /clientes y ve «Clientes» en el menú (tramo 5): los dueños de
 * cartera (EJECUTIVO y EXTERNO) y quienes leen su cadena (GERENTE y
 * DIRECTOR_REGIONAL). La usan el menú y las páginas /clientes y /clientes/[id].
 * La bandera Sistemas no concede nada.
 */
export function puedeVerClientes(usuario: { readonly rol: string; readonly sistemas?: boolean }): boolean {
  return puedeTenerCartera(usuario) || ROLES_LECTURA_CADENA.includes(usuario.rol);
}
