import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { equipoEditable, type PersonaEquipo } from "../../aplicacion/planSemanal/equipo";
import type { UsuarioSesion } from "../sesion";

/**
 * Rebanada 4, tramo 2: los ejecutivos cuya semana puede editar quien consulta,
 * para el selector y para que las acciones revisen el ámbito antes de escribir.
 * Lee public.usuarios con la sesión del usuario, SIN mirar semanas ni versiones
 * (así aparece también quien todavía no tiene plan ni proyección: defecto 2).
 * Lo que RLS deja ver no basta: con la bandera Sistemas se leen cuentas de
 * todas las organizaciones, y esa bandera no da permiso de escribir. Por eso se
 * aplica equipoEditable, la misma regla que privado.puede_editar_semana_de.
 */

export const MENSAJE_ERROR_LECTURA_EQUIPO =
  "No se pudo leer tu equipo. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";

export interface MiembroEquipo {
  readonly id: string;
  readonly nombre: string;
}

interface UsuarioBase {
  id: string;
  nombre: string;
  rol: string;
  activo: boolean;
  jefe_id: string | null;
  sistemas: boolean | null;
  sucursal: { organizacion_id: string } | null;
}

export async function listarEquipoEditable(cliente: SupabaseClient, yo: Pick<UsuarioSesion, "id" | "rol">): Promise<MiembroEquipo[]> {
  if (yo.rol !== "GERENTE" && yo.rol !== "DIRECTOR_REGIONAL") return [];
  const { data, error } = await cliente
    .from("usuarios")
    .select("id, nombre, rol, activo, jefe_id, sistemas, sucursal:sucursales!usuarios_sucursal_id_fkey(organizacion_id)");
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_EQUIPO);

  const personas: PersonaEquipo[] = [];
  for (const u of (data ?? []) as unknown as UsuarioBase[]) {
    if (!u.sucursal) continue;
    personas.push({
      id: u.id,
      nombre: u.nombre,
      rol: u.rol,
      activo: u.activo,
      jefeId: u.jefe_id,
      organizacionId: u.sucursal.organizacion_id,
      sistemas: u.sistemas === true,
    });
  }
  const mia = personas.find((p) => p.id === yo.id);
  if (!mia) return [];
  // Con la fila de la base, igual que privado.usuario_actual().
  return equipoEditable(mia, personas).map((p) => ({ id: p.id, nombre: p.nombre }));
}

/**
 * Rebanada 4, tramo 3: nombres de quienes hicieron el último cambio, para
 * «Último cambio». Siempre con el cliente de la sesión de quien consulta (lo
 * crea la página con crearClienteServidor y la llave publicable), nunca con una
 * llave de servicio: RLS decide qué nombres se ven. El ejecutivo no ve la fila
 * de su gerente o director, así que ese id no llega en el mapa y la pantalla
 * dice «otra persona de la cadena de mando» (decisión P2). Solo entran al mapa
 * los nombres que la base devolvió, de ids pedidos y no vacíos; nada se inventa.
 * Si la lectura falla, mapa vacío: «Último cambio» usa el texto genérico y la
 * sección no se cae.
 */
export async function nombresDeUsuarios(cliente: SupabaseClient, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const pedidos = [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];
  const nombres = new Map<string, string>();
  if (pedidos.length === 0) return nombres;
  const { data, error } = await cliente.from("usuarios").select("id, nombre").in("id", pedidos);
  if (error) return nombres;
  for (const u of (data ?? []) as { id: string; nombre: string | null }[]) {
    if (pedidos.includes(u.id) && typeof u.nombre === "string" && u.nombre.trim() !== "") nombres.set(u.id, u.nombre);
  }
  return nombres;
}
