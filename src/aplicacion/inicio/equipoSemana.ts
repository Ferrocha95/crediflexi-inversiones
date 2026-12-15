import type { BloqueGuardado } from "../planSemanal/plan";
import { equipoEditable, type PersonaEquipo } from "../planSemanal/equipo";
import type { FilaGuardada } from "../planSemanal/proyeccion";
import { estadoTarjetaPlan, estadoTarjetaProyeccion, type EstadoTarjetaPlan, type EstadoTarjetaProyeccion } from "./tarjetasPlan";

/**
 * Vista de equipo, tramo T1 (C:\dev\informes\vista_equipo_plan.md): sección
 * «Tu equipo esta semana» de Inicio, en SOLO LECTURA. Funciones puras: reciben
 * lo que leyó la página con la sesión (Promise.allSettled) y el instante actual.
 * Decisiones de Fernando (14/12/2026):
 * - alcance (a): cadena de mando por jefe_id, aunque el ejecutivo esté en otra
 *   sucursal; el director, su organización. Es la misma regla que la edición
 *   del equipo (equipoEditable, rebanada 4) y que las políticas de lectura de
 *   plan_versiones y proyeccion_versiones; sin migración;
 * - solo GERENTE y DIRECTOR_REGIONAL ven la sección (lista permitida); la
 *   bandera Sistemas no concede nada;
 * - A2: última versión enviada, con estadoTarjetaPlan y estadoTarjetaProyeccion;
 * - A3: el director ve sucursal arriba y gerente debajo. La sucursal es la del
 *   ejecutivo; el gerente, su jefe directo si es un GERENTE activo; si no, va
 *   en «Sin gerente asignado» (gerente null), al final de su sucursal;
 * - si una lectura falla, el mensaje fijo de la app, nunca el de la base.
 */

/**
 * Copia de MENSAJE_ERROR_LECTURA_EQUIPO de src/servidor/planSemanal/equipo.ts
 * (que importa server-only). tests/unit/inicio/equipoSemana.test.ts exige que
 * sean iguales.
 */
export const MENSAJE_ERROR_LECTURA_EQUIPO =
  "No se pudo leer tu equipo. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";
export const MENSAJE_EQUIPO_VACIO = "No hay ejecutivos activos en tu equipo.";

export interface PersonaConSucursal extends PersonaEquipo {
  readonly sucursalId: string;
  readonly sucursalNombre: string;
}

interface VersionConEstado {
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
}
export type VersionPlanEquipo = VersionConEstado & { readonly bloques: readonly BloqueGuardado[] };
export type VersionProyeccionEquipo = VersionConEstado & { readonly filas: readonly FilaGuardada[] };

export interface GrupoGerente<P> {
  /** null = «Sin gerente asignado». */
  readonly gerente: { readonly id: string; readonly nombre: string } | null;
  readonly ejecutivos: readonly P[];
}
export interface GrupoSucursal<P> {
  readonly id: string;
  readonly nombre: string;
  readonly gerentes: readonly GrupoGerente<P>[];
}

export interface FichaEjecutivo {
  readonly id: string;
  readonly nombre: string;
  readonly plan: EstadoTarjetaPlan;
  readonly proyeccion: EstadoTarjetaProyeccion;
}

export type SeccionEquipo =
  | { readonly estado: "gerente"; readonly ejecutivos: readonly FichaEjecutivo[] }
  | { readonly estado: "director"; readonly sucursales: readonly GrupoSucursal<FichaEjecutivo>[] }
  | { readonly estado: "vacio"; readonly mensaje: string }
  | { readonly estado: "error"; readonly mensaje: string };

export interface EntradaSeccionEquipo {
  readonly yoId: string;
  /** Rol de la sesión: decide si hay sección. */
  readonly rol: string;
  /** Usuarios que la base dejó leer (RLS), con su sucursal. */
  readonly personas: PromiseSettledResult<readonly PersonaConSucursal[]>;
  /** Versiones de plan de la semana, por ejecutivo_id. */
  readonly plan: PromiseSettledResult<ReadonlyMap<string, readonly VersionPlanEquipo[]>>;
  /** Versiones de proyección de la semana, por ejecutivo_id. */
  readonly proyeccion: PromiseSettledResult<ReadonlyMap<string, readonly VersionProyeccionEquipo[]>>;
  readonly ahora: Date;
}

/** Roles que ven la sección. Cualquier otro valor (EJECUTIVO y EXTERNO incluidos) se niega. */
const ROLES_EQUIPO_INICIO: readonly string[] = ["GERENTE", "DIRECTOR_REGIONAL"];

/** Solo el rol decide; la bandera Sistemas no concede nada aquí. */
export function puedeVerEquipoEnInicio(usuario: { readonly rol: string; readonly sistemas?: boolean }): boolean {
  return ROLES_EQUIPO_INICIO.includes(usuario.rol);
}

const porNombreEId = (a: { nombre: string; id: string }, b: { nombre: string; id: string }) =>
  a.nombre.localeCompare(b.nombre, "es") || a.id.localeCompare(b.id);

/** Ejecutivos activos del alcance de `yoId` (equipoEditable), por nombre y, si empatan, por id. */
export function equipoVisible(yoId: string, personas: readonly PersonaConSucursal[]): PersonaConSucursal[] {
  const yo = personas.find((p) => p.id === yoId);
  if (!yo) return [];
  return [...equipoEditable(yo, personas)].sort(porNombreEId);
}

/** Sucursal del ejecutivo arriba y su jefe directo (si es un GERENTE activo) debajo. */
export function agruparPorSucursalYGerente<P extends PersonaConSucursal>(
  ejecutivos: readonly P[],
  personas: readonly PersonaConSucursal[],
): GrupoSucursal<P>[] {
  const porId = new Map(personas.map((p) => [p.id, p]));
  const sucursales = new Map<string, { id: string; nombre: string; gerentes: Map<string, { gerente: { id: string; nombre: string } | null; ejecutivos: P[] }> }>();

  for (const e of ejecutivos) {
    let sucursal = sucursales.get(e.sucursalId);
    if (!sucursal) {
      sucursal = { id: e.sucursalId, nombre: e.sucursalNombre, gerentes: new Map() };
      sucursales.set(e.sucursalId, sucursal);
    }
    const jefe = e.jefeId === null ? undefined : porId.get(e.jefeId);
    const gerente = jefe && jefe.rol === "GERENTE" && jefe.activo ? { id: jefe.id, nombre: jefe.nombre } : null;
    const clave = gerente?.id ?? "";
    let grupo = sucursal.gerentes.get(clave);
    if (!grupo) {
      grupo = { gerente, ejecutivos: [] };
      sucursal.gerentes.set(clave, grupo);
    }
    grupo.ejecutivos.push(e);
  }

  return [...sucursales.values()].sort(porNombreEId).map((s) => ({
    id: s.id,
    nombre: s.nombre,
    gerentes: [...s.gerentes.values()]
      .sort((a, b) => {
        // «Sin gerente asignado» al final.
        if (a.gerente === null || b.gerente === null) return a.gerente === null ? (b.gerente === null ? 0 : 1) : -1;
        return porNombreEId(a.gerente, b.gerente);
      })
      .map((g) => ({ gerente: g.gerente, ejecutivos: [...g.ejecutivos].sort(porNombreEId) })),
  }));
}

/** El resultado de una lectura en bloque, visto para un solo ejecutivo. */
function deEjecutivo<V>(resultado: PromiseSettledResult<ReadonlyMap<string, readonly V[]>>, id: string): PromiseSettledResult<readonly V[]> {
  return resultado.status === "rejected" ? resultado : { status: "fulfilled", value: resultado.value.get(id) ?? [] };
}

/** La sección completa; null si quien consulta no la ve (no se muestra nada). */
export function seccionEquipo(entrada: EntradaSeccionEquipo): SeccionEquipo | null {
  if (!puedeVerEquipoEnInicio({ rol: entrada.rol })) return null;
  if (entrada.personas.status === "rejected") return { estado: "error", mensaje: MENSAJE_ERROR_LECTURA_EQUIPO };

  const personas = entrada.personas.value;
  const equipo = equipoVisible(entrada.yoId, personas);
  if (equipo.length === 0) return { estado: "vacio", mensaje: MENSAJE_EQUIPO_VACIO };

  const ficha = (p: PersonaConSucursal): FichaEjecutivo => ({
    id: p.id,
    nombre: p.nombre,
    plan: estadoTarjetaPlan(deEjecutivo(entrada.plan, p.id), entrada.ahora),
    proyeccion: estadoTarjetaProyeccion(deEjecutivo(entrada.proyeccion, p.id), entrada.ahora),
  });

  const yo = personas.find((p) => p.id === entrada.yoId);
  if (yo?.rol === "DIRECTOR_REGIONAL") {
    return {
      estado: "director",
      sucursales: agruparPorSucursalYGerente(equipo, personas).map((s) => ({
        id: s.id,
        nombre: s.nombre,
        gerentes: s.gerentes.map((g) => ({ gerente: g.gerente, ejecutivos: g.ejecutivos.map(ficha) })),
      })),
    };
  }
  return { estado: "gerente", ejecutivos: equipo.map(ficha) };
}
