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

/**
 * Decisión de Fernando del 27/12/2026, como en la base (migración
 * 20261227120000): el EJECUTIVO, el gerente y el director tienen plan y
 * proyección propios y los editan. Enviar sigue siendo solo del EJECUTIVO (A1).
 * Las guardias de /plan-semanal y AVISO_SEMANA_PROPIA se quedan (P-C-2, plan del
 * 28/12/2026): solo las alcanza un rol sin semana propia, como el EXTERNO.
 */
export function tieneSemanaPropia(rol: string): boolean {
  return rol === "EJECUTIVO" || rol === "GERENTE" || rol === "DIRECTOR_REGIONAL";
}

export const AVISO_SEMANA_PROPIA = {
  titulo: "Cada ejecutivo llena su plan semanal",
  detalle: "Elige a un ejecutivo de tu equipo en el selector «Ejecutivo» para ver o editar su plan y su proyección.",
} as const;

/**
 * Nota del encabezado «Semana del plan» (P-C-3, plan del 28/12/2026). El
 * EJECUTIVO manda su semana el viernes. El gerente y el director editan la suya
 * pero no la envían (A1), y la de su equipo la manda cada ejecutivo. Cualquier
 * otro rol recibe el texto del EJECUTIVO.
 */
export function notaSemanaDelPlan(rol: string): string {
  return rol === "GERENTE" || rol === "DIRECTOR_REGIONAL"
    ? "(la que cada ejecutivo manda el viernes)"
    : "(la que se manda el viernes)";
}

// ---------------------------------------------------------------------------
// Rebanada 4, tramo 3 (pantalla; plan: C:\dev\informes\rebanada4_tramo3_plan.md;
// decisiones P1 y P2 de Fernando del 14/12/2026): selector, semana elegida,
// aviso «Estás editando…» y «Último cambio».
// ---------------------------------------------------------------------------

/** Una persona del selector «Ejecutivo». soloLectura: se ve, pero no se edita (fuera del equipo editable). */
export interface OpcionSelector {
  readonly id: string;
  readonly nombre: string;
  readonly soloLectura: boolean;
}

const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, "es");

/** El equipo editable completo (tenga o no versión) más quien solo se puede ver, sin repetir y por nombre. */
export function opcionesSelector(
  equipo: readonly { readonly id: string; readonly nombre: string }[],
  visibles: readonly { readonly id: string; readonly nombre: string }[],
): OpcionSelector[] {
  const opciones = new Map<string, OpcionSelector>();
  for (const p of equipo) opciones.set(p.id, { id: p.id, nombre: p.nombre, soloLectura: false });
  for (const p of visibles) if (!opciones.has(p.id)) opciones.set(p.id, { id: p.id, nombre: p.nombre, soloLectura: true });
  return [...opciones.values()].sort(porNombre);
}

/** De quién es la semana que se muestra. nombre: null si es la propia. */
export interface SemanaElegida {
  readonly id: string;
  readonly nombre: string | null;
  readonly propia: boolean;
  readonly enEquipo: boolean;
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REVISAN = new Set(["GERENTE", "DIRECTOR_REGIONAL"]);

/**
 * La semana pedida en ?ejecutivo=, si quien consulta es gerente o director y la
 * persona está en su selector; si no, la propia (como antes).
 */
export function elegirSemana(
  usuario: { readonly id: string; readonly rol: string },
  pedido: unknown,
  opciones: readonly OpcionSelector[],
): SemanaElegida {
  const propia: SemanaElegida = { id: usuario.id, nombre: null, propia: true, enEquipo: false };
  if (!REVISAN.has(usuario.rol) || typeof pedido !== "string" || !RE_UUID.test(pedido)) return propia;
  const opcion = opciones.find((o) => o.id === pedido);
  if (!opcion) return propia;
  return { id: opcion.id, nombre: opcion.nombre, propia: false, enEquipo: !opcion.soloLectura };
}

const ddmmaaaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Aviso arriba de cada sección cuando el superior edita la semana de alguien de su equipo (decisión P1). */
export function textoEstasEditando(
  seccion: "proyeccion" | "plan",
  nombre: string,
  semana: { readonly lunes: string; readonly viernes: string },
): string {
  const del = `para la semana del ${ddmmaaaa(semana.lunes)} al ${ddmmaaaa(semana.viernes)}`;
  return seccion === "proyeccion"
    ? `Estás editando la proyección de ${nombre} ${del}. Solo ${nombre} la envía el viernes.`
    : `Estás editando el plan de ${nombre} ${del}. Solo ${nombre} lo envía el viernes.`;
}

/** Un cambio del rastro: quién (null si fue el administrador) y cuándo (timestamptz). */
export interface Cambio {
  readonly por: string | null;
  readonly en: string;
}

/** El cambio más reciente (por instante, no por texto); null si no hay. */
export function ultimoCambio(cambios: readonly Cambio[]): Cambio | null {
  let ultimo: Cambio | null = null;
  for (const c of cambios) if (ultimo === null || Date.parse(c.en) > Date.parse(ultimo.en)) ultimo = c;
  return ultimo;
}

const formatoCambio = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * «Último cambio: …» de una versión. El nombre solo si quien mira lo puede leer
 * (RLS de usuarios); si no, «otra persona de la cadena de mando» (decisión P2:
 * el ejecutivo no ve la fila de su gerente o director).
 */
export function textoUltimoCambio(cambio: Cambio, yoId: string, nombres: ReadonlyMap<string, string>): string {
  const p = Object.fromEntries(formatoCambio.formatToParts(new Date(cambio.en)).map((x) => [x.type, x.value]));
  const cuando = `el ${p.day}/${p.month}/${p.year} a las ${p.hour}:${p.minute}`;
  if (cambio.por === null) return `Último cambio: ${cuando}.`;
  const quien = cambio.por === yoId ? "tú" : (nombres.get(cambio.por) ?? "otra persona de la cadena de mando");
  return `Último cambio: ${quien}, ${cuando}.`;
}
