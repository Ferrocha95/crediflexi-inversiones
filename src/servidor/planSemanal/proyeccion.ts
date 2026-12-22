import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Cambio } from "../../aplicacion/planSemanal/equipo";
import type { FilaGuardada } from "../../aplicacion/planSemanal/proyeccion";
import { Decimal } from "../../domain/comun/decimal";
import { idsConPlanVisible } from "./plan";

/**
 * Lecturas de la proyección guardada (rebanada 1). Siempre con el cliente de
 * la sesión del usuario: RLS decide qué versiones ve cada quien (el dueño, su
 * gerente y el Director Regional de su organización). Aquí no se filtra por
 * permisos: eso lo hace la base.
 */

export const MENSAJE_ERROR_LECTURA_PROYECCION =
  "No se pudo leer la proyección. Recarga la página en unos minutos; si sigue igual, avisa a Sistemas.";

export interface VersionProyeccion {
  readonly id: string;
  readonly numero: number;
  readonly estado: "borrador" | "enviada";
  readonly enviadaEn: string | null;
  readonly filas: readonly FilaGuardada[];
  /**
   * Rastro de la versión y de cada fila (actualizado_por y actualizado_en), para
   * «Último cambio» (rebanada 4, tramo 3). Opcional: quien arma versiones a mano
   * (pruebas del Excel) no tiene que darlo.
   */
  readonly cambios?: readonly Cambio[];
}

export interface ProspectoElegible {
  readonly id: string;
  readonly nombre: string;
}

export interface DuenoVisible {
  readonly id: string;
  readonly nombre: string;
}

interface FilaBase {
  id: string;
  prospecto_id: string;
  fecha: string;
  cantidad: number | string;
  cierre: number | string;
  prospecto: { nombre: string; archivado_en: string | null } | null;
  actualizado_por: string | null;
  actualizado_en: string;
}

interface VersionBase {
  id: string;
  numero: number;
  estado: "borrador" | "enviada";
  enviada_en: string | null;
  actualizado_por: string | null;
  actualizado_en: string;
  filas: FilaBase[];
}

/** numeric llega como número de JSON; se pasa por su texto para no perder centavos. */
const decimal = (v: number | string) => new Decimal(String(v));

/** Versiones de una persona para una semana, de la primera a la última, con sus filas por fecha. */
export async function leerVersiones(cliente: SupabaseClient, ejecutivoId: string, lunes: string): Promise<VersionProyeccion[]> {
  const { data, error } = await cliente
    .from("proyeccion_versiones")
    .select(
      "id, numero, estado, enviada_en, actualizado_por, actualizado_en, filas:proyeccion_filas(id, prospecto_id, fecha, cantidad, cierre, actualizado_por, actualizado_en, prospecto:prospectos(nombre, archivado_en))",
    )
    .eq("ejecutivo_id", ejecutivoId)
    .eq("semana", lunes)
    .order("numero", { ascending: true });
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PROYECCION);
  return (data as unknown as VersionBase[]).map((v) => ({
    id: v.id,
    numero: v.numero,
    estado: v.estado,
    enviadaEn: v.enviada_en,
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
    cambios: [
      { por: v.actualizado_por, en: v.actualizado_en },
      ...v.filas.map((f) => ({ por: f.actualizado_por, en: f.actualizado_en })),
    ],
  }));
}

/** Prospectos activos del dueño (NO_INTERESADO incluido), por nombre. */
export async function listarProspectosElegibles(cliente: SupabaseClient, ejecutivoId: string): Promise<ProspectoElegible[]> {
  const { data, error } = await cliente
    .from("prospectos")
    .select("id, nombre")
    .eq("ejecutivo_id", ejecutivoId)
    .is("archivado_en", null)
    .is("convertido_en", null)
    .order("nombre", { ascending: true });
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PROYECCION);
  return data as ProspectoElegible[];
}

/** Personas (distintas de quien consulta) con alguna versión visible en esa semana: las que un gerente o director puede revisar. */
export async function listarDuenosVisibles(cliente: SupabaseClient, yoId: string, lunes: string): Promise<DuenoVisible[]> {
  const { data, error } = await cliente
    .from("proyeccion_versiones")
    .select("ejecutivo_id, ejecutivo:usuarios!proyeccion_versiones_ejecutivo_id_fkey(nombre)")
    .eq("semana", lunes)
    .neq("ejecutivo_id", yoId);
  if (error) throw new Error(MENSAJE_ERROR_LECTURA_PROYECCION);
  const vistos = new Map<string, string>();
  for (const f of data as unknown as { ejecutivo_id: string; ejecutivo: { nombre: string } | null }[]) {
    vistos.set(f.ejecutivo_id, f.ejecutivo?.nombre ?? "Sin nombre");
  }
  // Rebanada 2: también quienes solo tengan plan semanal guardado.
  for (const [id, nombre] of await idsConPlanVisible(cliente, yoId, lunes)) vistos.set(id, nombre);
  return [...vistos].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
