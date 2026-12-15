import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { puedeVerEquipoEnInicio, type PersonaConSucursal } from "../../aplicacion/inicio/equipoSemana";
import { MENSAJE_ERROR_LECTURA_EQUIPO } from "../planSemanal/equipo";
import type { UsuarioSesion } from "../sesion";

/**
 * Vista de equipo, tramo T2 (C:\dev\informes\vista_equipo_plan.md, A7): las
 * personas que la base deja ver a quien consulta, con su sucursal, para la
 * sección «Tu equipo esta semana» de Inicio. Función nueva: no toca
 * listarEquipoEditable (edición, rebanada 4).
 * - Lee public.usuarios UNA vez con el cliente de la sesión: RLS decide.
 * - No filtra el alcance: eso lo hace equipoVisible (T1), con la cadena de
 *   mando por jefe_id, aunque el ejecutivo esté en otra sucursal. Aquí se
 *   devuelven también los gerentes, para nombrarlos al agrupar (A3).
 * - EJECUTIVO, EXTERNO y cualquier otro rol: lista vacía sin consultar.
 * - Una persona cuya sucursal no llega (no visible) se omite.
 * - Si la base falla, el mensaje fijo de la app, nunca el de la base.
 */

interface UsuarioBase {
  id: string;
  nombre: string;
  rol: string;
  activo: boolean;
  jefe_id: string | null;
  sistemas: boolean | null;
  sucursal: { id: string; nombre: string; organizacion_id: string } | null;
}

export async function listarEquipoVisible(cliente: SupabaseClient, yo: Pick<UsuarioSesion, "id" | "rol">): Promise<PersonaConSucursal[]> {
  if (!puedeVerEquipoEnInicio({ rol: yo.rol })) return [];
  const { data, error } = await cliente
    .from("usuarios")
    .select("id, nombre, rol, activo, jefe_id, sistemas, sucursal:sucursales!usuarios_sucursal_id_fkey(id, nombre, organizacion_id)");
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_EQUIPO);

  const personas: PersonaConSucursal[] = [];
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
      sucursalId: u.sucursal.id,
      sucursalNombre: u.sucursal.nombre,
    });
  }
  return personas;
}
