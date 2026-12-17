import { CalendarDays, Calculator, HandCoins, Kanban, Library, SlidersHorizontal, Target, TrendingUp, UserCog, Users, Wallet, type LucideIcon } from "lucide-react";
import { puedeVerClientes } from "../../aplicacion/carteraPropia/acceso";
import { puedeVerPlanSemanal } from "../../aplicacion/planSemanal/acceso";
import { puedeVerPlataforma } from "../../aplicacion/plataforma/acceso";

export interface Destino {
  readonly ruta: string;
  readonly etiqueta: string;
  /** Etiqueta corta para la barra inferior del celular. */
  readonly corta: string;
  readonly Icono: LucideIcon;
  /** false: se muestra como "Próximamente" y no navega. */
  readonly disponible: boolean;
  /** true: muestra datos de la plataforma; solo lo ve quien cumple puedeVerPlataforma (Director Regional o Gerente). */
  readonly soloPlataforma?: boolean;
  /** true: Plan semanal y Proyección; solo lo ve quien cumple puedeVerPlanSemanal (el EXTERNO no, decisión del 15/12/2026). */
  readonly soloPlanSemanal?: boolean;
  /** true: Clientes (cartera propia); solo lo ve quien cumple puedeVerClientes (EJECUTIVO, EXTERNO, GERENTE y DIRECTOR_REGIONAL). */
  readonly soloClientes?: boolean;
}

/** Destinos del menú, en orden. Hoy existen el cotizador, el pipeline, las comisiones, el Plan semanal, Clientes (cartera propia, tramo 5), la Cartera (datos de la plataforma, solo Director Regional y Gerente) y la Biblioteca. */
export const DESTINOS: readonly Destino[] = [
  { ruta: "/cotizador", etiqueta: "Cotizador", corta: "Cotizador", Icono: Calculator, disponible: true },
  { ruta: "/pipeline", etiqueta: "Pipeline", corta: "Pipeline", Icono: Kanban, disponible: true },
  { ruta: "/comisiones", etiqueta: "Comisiones", corta: "Comisiones", Icono: HandCoins, disponible: true },
  { ruta: "/plan-semanal", etiqueta: "Plan semanal", corta: "Plan", Icono: CalendarDays, disponible: true, soloPlanSemanal: true },
  { ruta: "/plan-semanal#proyeccion", etiqueta: "Proyección", corta: "Proyección", Icono: TrendingUp, disponible: true, soloPlanSemanal: true },
  { ruta: "/clientes", etiqueta: "Clientes", corta: "Clientes", Icono: Users, disponible: true, soloClientes: true },
  { ruta: "/metas", etiqueta: "Metas", corta: "Metas", Icono: Target, disponible: false },
  { ruta: "/cartera", etiqueta: "Cartera", corta: "Cartera", Icono: Wallet, disponible: true, soloPlataforma: true },
  { ruta: "/biblioteca", etiqueta: "Biblioteca", corta: "Biblioteca", Icono: Library, disponible: true },
];

/**
 * Destino de administración de cuentas (R6). No va en DESTINOS: solo lo ven quienes
 * pueden administrar (un Director Regional o alguien con la bandera Sistemas), y se
 * agrega con destinosVisibles. La base ya rechaza a cualquier otro en cada función;
 * esto es solo para el menú.
 */
export const DESTINO_CUENTAS: Destino = { ruta: "/cuentas", etiqueta: "Cuentas", corta: "Cuentas", Icono: UserCog, disponible: true };

/** Parámetros (vista preliminar de solo lectura, 1/12/2026): para quien administra, como /cuentas. */
export const DESTINO_PARAMETROS: Destino = { ruta: "/parametros", etiqueta: "Parámetros", corta: "Parámetros", Icono: SlidersHorizontal, disponible: true };

/** Quién puede administrar cuentas: un Director Regional o alguien con la bandera Sistemas. */
export function puedeAdministrarCuentas(usuario: { readonly rol: string; readonly sistemas: boolean }): boolean {
  return usuario.rol === "DIRECTOR_REGIONAL" || usuario.sistemas;
}

/**
 * Los destinos del menú para este usuario: los de siempre (sin los de la plataforma
 * si no puede verlos) y, si puede administrar, /cuentas y /parametros al final.
 * Es solo visual: cada página revisa el permiso en el servidor.
 */
export function destinosVisibles(usuario: { readonly rol: string; readonly sistemas: boolean }): readonly Destino[] {
  const base = DESTINOS.filter(
    (d) => (d.soloPlataforma !== true || puedeVerPlataforma(usuario)) && (d.soloPlanSemanal !== true || puedeVerPlanSemanal(usuario)) &&
      (d.soloClientes !== true || puedeVerClientes(usuario)),
  );
  return puedeAdministrarCuentas(usuario) ? [...base, DESTINO_CUENTAS, DESTINO_PARAMETROS] : base;
}

/** Cuántos destinos caben en la barra inferior del celular; el resto va en "Más". */
export const EN_BARRA = 4;

/** true si la ruta actual pertenece al destino (la ruta misma o una subruta). */
export function esDestinoActual(ruta: string, actual: string): boolean {
  return actual === ruta || actual.startsWith(`${ruta}/`);
}
