/**
 * Rebanada 4, «Gerente y director editan el plan y la proyección de su equipo»
 * (plan: C:\dev\informes\rebanada4_tramo2_plan.md; decisión P3 de Fernando del
 * 14/12/2026). Funciones PURAS:
 *  - equipoEditable: a quién puede editar la semana quien consulta. Es la misma
 *    regla que privado.puede_editar_semana_de (migración
 *    20261211120000_plan_proyeccion_edicion_equipo), escrita en TypeScript:
 *      · el destinatario es un EJECUTIVO activo y no es uno mismo;
 *      · un GERENTE: alguien de su cadena de mando, bajando por jefe_id aunque
 *        pase por un jefe inactivo, solo dentro de su organización (como
 *        privado.subordinados);
 *      · un DIRECTOR_REGIONAL: alguien de su organización;
 *      · quien consulta debe estar activo (la base no reconoce a un inactivo);
 *      · la bandera Sistemas no suma nada.
 *    La base tiene la última palabra; tests/rls/equipo_editable.rls.test.ts
 *    comprueba que las dos digan lo mismo.
 *  - puedeEditarSeccion: si una sección (proyección o plan) se puede editar.
 */

export interface PersonaEquipo {
  readonly id: string;
  readonly nombre: string;
  readonly rol: string;
  readonly activo: boolean;
  readonly jefeId: string | null;
  readonly organizacionId: string;
  readonly sistemas: boolean;
}

/** Ids debajo de `jefe` en la cadena de mando, solo dentro de su organización. */
function cadenaDeMando(jefe: PersonaEquipo, personas: readonly PersonaEquipo[]): Set<string> {
  const deLaOrganizacion = personas.filter((p) => p.organizacionId === jefe.organizacionId);
  const abajo = new Set<string>();
  const vistos = new Set<string>([jefe.id]);
  let nivel = [jefe.id];
  while (nivel.length > 0) {
    const siguiente: string[] = [];
    for (const p of deLaOrganizacion) {
      if (p.jefeId !== null && nivel.includes(p.jefeId) && !vistos.has(p.id)) {
        vistos.add(p.id);
        abajo.add(p.id);
        siguiente.push(p.id);
      }
    }
    nivel = siguiente;
  }
  return abajo;
}

/** Los ejecutivos activos cuya semana puede editar `yo`, por nombre. Sin `yo`. */
export function equipoEditable<P extends PersonaEquipo>(yo: PersonaEquipo, personas: readonly P[]): P[] {
  if (!yo.activo) return [];
  let alcance: (p: P) => boolean;
  if (yo.rol === "GERENTE") {
    const cadena = cadenaDeMando(yo, personas);
    alcance = (p) => cadena.has(p.id);
  } else if (yo.rol === "DIRECTOR_REGIONAL") {
    alcance = (p) => p.organizacionId === yo.organizacionId;
  } else {
    return [];
  }
  return personas
    .filter((p) => p.id !== yo.id && p.rol === "EJECUTIVO" && p.activo && alcance(p))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export interface SeccionEditable {
  /** La semana es de quien consulta. */
  readonly propia: boolean;
  /** La semana es de alguien de su equipo (equipoEditable). */
  readonly enEquipo: boolean;
  /** Estado de la última versión; null si todavía no hay ninguna. */
  readonly estado: "borrador" | "enviada" | null;
}

/** Se edita lo propio o lo del equipo, mientras no haya versión o la última sea borrador. */
export function puedeEditarSeccion(s: SeccionEditable): boolean {
  return (s.propia || s.enEquipo) && s.estado !== "enviada";
}
