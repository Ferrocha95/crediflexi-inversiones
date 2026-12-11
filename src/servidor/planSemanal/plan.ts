import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BloqueGuardado } from "../../aplicacion/planSemanal/plan";

/**
 * Lecturas del plan semanal guardado (rebanada 2). Siempre con el cliente de la
 * sesión del usuario: RLS decide qué versiones ve cada quien (el dueño, su
 * gerente y el Director Regional de su organización). Aquí no se filtra por
 * permisos: eso lo hace la base.
 */

export const MENSAJE_ERROR_LECTURA_PLAN =
  "No se pudo leer el plan semanal. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";

export interface VersionPlan {
  readonly id: string;
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
  readonly enviadaEn: string | null;
  readonly bloques: readonly BloqueGuardado[];
}

interface VersionBase {
  id: string;
  numero: number;
  estado: "borrador" | "enviada";
  enviada_en: string | null;
  bloques: { id: string; fecha: string; hora: string; donde: string; que: string }[];
}

/** La base guarda la hora como time ("09:00:00"); la app la usa como "09:00". */
const horaCorta = (h: string) => h.slice(0, 5);

/** Versiones de una persona para una semana, de la primera a la última, con sus bloques por fecha y hora. */
export async function leerVersionesPlan(cliente: SupabaseClient, ejecutivoId: string, lunes: string): Promise<VersionPlan[]> {
  const { data, error } = await cliente
    .from("plan_versiones")
    .select("id, numero, estado, enviada_en, bloques:plan_bloques(id, fecha, hora, donde, que)")
    .eq("ejecutivo_id", ejecutivoId)
    .eq("semana", lunes)
    .order("numero", { ascending: true });
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PLAN);
  return (data as unknown as VersionBase[]).map((v) => ({
    id: v.id,
    numero: v.numero,
    estado: v.estado,
    enviadaEn: v.enviada_en,
    bloques: v.bloques
      .map((b) => ({ id: b.id, fecha: b.fecha, hora: horaCorta(b.hora), donde: b.donde, que: b.que }))
      .sort((a, b) => (a.fecha === b.fecha ? a.hora.localeCompare(b.hora) : a.fecha.localeCompare(b.fecha))),
  }));
}

/** Ids de las personas (distintas de quien consulta) con alguna versión de plan visible en esa semana. */
export async function idsConPlanVisible(cliente: SupabaseClient, yoId: string, lunes: string): Promise<Map<string, string>> {
  const { data, error } = await cliente
    .from("plan_versiones")
    .select("ejecutivo_id, ejecutivo:usuarios!plan_versiones_ejecutivo_id_fkey(nombre)")
    .eq("semana", lunes)
    .neq("ejecutivo_id", yoId);
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PLAN);
  const vistos = new Map<string, string>();
  for (const f of data as unknown as { ejecutivo_id: string; ejecutivo: { nombre: string } | null }[]) {
    vistos.set(f.ejecutivo_id, f.ejecutivo?.nombre ?? "Sin nombre");
  }
  return vistos;
}
