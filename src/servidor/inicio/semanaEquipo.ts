import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VersionPlanEquipo, VersionProyeccionEquipo } from "../../aplicacion/inicio/equipoSemana";
import { Decimal } from "../../domain/comun/decimal";
import { MENSAJE_ERROR_LECTURA_PLAN } from "../planSemanal/plan";
import { MENSAJE_ERROR_LECTURA_PROYECCION } from "../planSemanal/proyeccion";

/**
 * Vista de equipo, tramo T2 (C:\dev\informes\vista_equipo_plan.md, A8): la
 * semana del equipo EN BLOQUE, una consulta para los planes y otra para las
 * proyecciones de todos los ejecutivos, en vez de dos por ejecutivo.
 * - Cliente de la sesión: RLS decide qué versiones se ven (el dueño, su gerente
 *   por la cadena de mando y el Director Regional de su organización). Sin
 *   migración: son consultas del lado de la app.
 * - Filtra por ejecutivo_id (la lista de equipoVisible) y por semana; agrupa
 *   por ejecutivo y descarta a quien no se pidió.
 * - Con la lista vacía no consulta.
 * - Si la base falla, el mensaje fijo de la app, nunca el de la base.
 * El formato de bloques y filas es el mismo que leerVersionesPlan y
 * leerVersiones (src/servidor/planSemanal), sin el rastro de cambios, que
 * Inicio no usa.
 */

interface PlanBase {
  id: string;
  ejecutivo_id: string;
  numero: number;
  estado: "borrador" | "enviada";
  bloques: { id: string; fecha: string; hora: string; donde: string; que: string }[];
}

interface ProyeccionBase {
  id: string;
  ejecutivo_id: string;
  numero: number;
  estado: "borrador" | "enviada";
  filas: {
    id: string;
    prospecto_id: string;
    fecha: string;
    cantidad: number | string;
    cierre: number | string;
    prospecto: { nombre: string; archivado_en: string | null } | null;
  }[];
}

/** La base guarda la hora como time ("09:00:00"); la app la usa como "09:00". */
const horaCorta = (h: string) => h.slice(0, 5);

/** numeric llega como número de JSON; se pasa por su texto para no perder centavos. */
const decimal = (v: number | string) => new Decimal(String(v));

/** Agrupa por ejecutivo (solo los pedidos), con las versiones de la primera a la última. */
function agrupar<B extends { ejecutivo_id: string; numero: number }, V>(filas: readonly B[], ids: readonly string[], convertir: (b: B) => V): Map<string, V[]> {
  const pedidos = new Set(ids);
  const mapa = new Map<string, V[]>();
  for (const b of [...filas].sort((a, c) => a.numero - c.numero)) {
    if (!pedidos.has(b.ejecutivo_id)) continue;
    const lista = mapa.get(b.ejecutivo_id) ?? [];
    lista.push(convertir(b));
    mapa.set(b.ejecutivo_id, lista);
  }
  return mapa;
}

export async function leerPlanesDelEquipo(cliente: SupabaseClient, ids: readonly string[], lunes: string): Promise<Map<string, VersionPlanEquipo[]>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await cliente
    .from("plan_versiones")
    .select("id, ejecutivo_id, numero, estado, bloques:plan_bloques(id, fecha, hora, donde, que)")
    .in("ejecutivo_id", [...ids])
    .eq("semana", lunes)
    .order("numero", { ascending: true });
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PLAN);
  return agrupar((data ?? []) as unknown as PlanBase[], ids, (v) => ({
    numero: v.numero,
    estado: v.estado,
    bloques: v.bloques
      .map((b) => ({ id: b.id, fecha: b.fecha, hora: horaCorta(b.hora), donde: b.donde, que: b.que }))
      .sort((a, b) => (a.fecha === b.fecha ? a.hora.localeCompare(b.hora) : a.fecha.localeCompare(b.fecha))),
  }));
}

export async function leerProyeccionesDelEquipo(
  cliente: SupabaseClient,
  ids: readonly string[],
  lunes: string,
): Promise<Map<string, VersionProyeccionEquipo[]>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await cliente
    .from("proyeccion_versiones")
    .select("id, ejecutivo_id, numero, estado, filas:proyeccion_filas(id, prospecto_id, fecha, cantidad, cierre, prospecto:prospectos(nombre, archivado_en))")
    .in("ejecutivo_id", [...ids])
    .eq("semana", lunes)
    .order("numero", { ascending: true });
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PROYECCION);
  return agrupar((data ?? []) as unknown as ProyeccionBase[], ids, (v) => ({
    numero: v.numero,
    estado: v.estado,
    filas: [...v.filas]
      .sort((a, b) => (a.fecha === b.fecha ? a.id.localeCompare(b.id) : a.fecha.localeCompare(b.fecha)))
      .map((f) => ({
        id: f.id,
        prospectoId: f.prospecto_id,
        inversionista: f.prospecto?.nombre ?? "Prospecto sin nombre",
        fecha: f.fecha,
        cantidad: decimal(f.cantidad),
        cierre: decimal(f.cierre),
        prospectoArchivado: f.prospecto?.archivado_en != null,
      })),
  }));
}
