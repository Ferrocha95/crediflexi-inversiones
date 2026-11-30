import { CalendarDays, Calculator, HandCoins, Kanban, Library, Target, TrendingUp, UserCog, Wallet, type LucideIcon } from "lucide-react";

export interface Destino {
  readonly ruta: string;
  readonly etiqueta: string;
  /** Etiqueta corta para la barra inferior del celular. */
  readonly corta: string;
  readonly Icono: LucideIcon;
  /** false: se muestra como "Próximamente" y no navega. */
  readonly disponible: boolean;
}

/** Destinos del menú, en orden. Hoy existen el cotizador, el pipeline, las comisiones y la Biblioteca. */
export const DESTINOS: readonly Destino[] = [
  { ruta: "/cotizador", etiqueta: "Cotizador", corta: "Cotizador", Icono: Calculator, disponible: true },
  { ruta: "/pipeline", etiqueta: "Pipeline", corta: "Pipeline", Icono: Kanban, disponible: true },
  { ruta: "/comisiones", etiqueta: "Comisiones", corta: "Comisiones", Icono: HandCoins, disponible: true },
  { ruta: "/plan-semanal", etiqueta: "Plan semanal", corta: "Plan", Icono: CalendarDays, disponible: false },
  { ruta: "/proyeccion", etiqueta: "Proyección", corta: "Proyección", Icono: TrendingUp, disponible: false },
  { ruta: "/metas", etiqueta: "Metas", corta: "Metas", Icono: Target, disponible: false },
  { ruta: "/cartera", etiqueta: "Cartera", corta: "Cartera", Icono: Wallet, disponible: false },
  { ruta: "/biblioteca", etiqueta: "Biblioteca", corta: "Biblioteca", Icono: Library, disponible: true },
];

/**
 * Destino de administración de cuentas (R6). No va en DESTINOS: solo lo ven quienes
 * pueden administrar (un Director Regional o alguien con la bandera Sistemas), y se
 * agrega con destinosVisibles. La base ya rechaza a cualquier otro en cada función;
 * esto es solo para el menú.
 */
// disponible: false hasta que exista la página /cuentas (R6a). Mientras tanto el
// menú lo muestra como "Próximamente" y no navega, para no enlazar a una ruta que
// aún devuelve 404.
export const DESTINO_CUENTAS: Destino = { ruta: "/cuentas", etiqueta: "Cuentas", corta: "Cuentas", Icono: UserCog, disponible: false };

/** Quién puede administrar cuentas: un Director Regional o alguien con la bandera Sistemas. */
export function puedeAdministrarCuentas(usuario: { readonly rol: string; readonly sistemas: boolean }): boolean {
  return usuario.rol === "DIRECTOR_REGIONAL" || usuario.sistemas;
}

/** Los destinos del menú para este usuario: los de siempre y, si puede administrar, /cuentas al final. */
export function destinosVisibles(usuario: { readonly rol: string; readonly sistemas: boolean }): readonly Destino[] {
  return puedeAdministrarCuentas(usuario) ? [...DESTINOS, DESTINO_CUENTAS] : DESTINOS;
}

/** Cuántos destinos caben en la barra inferior del celular; el resto va en "Más". */
export const EN_BARRA = 4;

/** true si la ruta actual pertenece al destino (la ruta misma o una subruta). */
export function esDestinoActual(ruta: string, actual: string): boolean {
  return actual === ruta || actual.startsWith(`${ruta}/`);
}
