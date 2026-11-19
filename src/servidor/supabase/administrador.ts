import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { configSupabase } from "./config";

/**
 * Cliente de administrador de Supabase: usa la llave secreta y se salta RLS.
 * SOLO vive en el servidor (import "server-only"); nunca llega al navegador.
 *
 * Se usa únicamente para `auth.admin` —invitar por correo y, si el resto del
 * alta falla, borrar la cuenta de Auth recién creada (R5)— y NUNCA para leer ni
 * escribir las tablas de negocio: eso va con la sesión de la persona y RLS. No
 * guarda ni refresca sesión, para no tocar las cookies de nadie.
 *
 * La llave sale de SUPABASE_SECRET_KEY, que no lleva el prefijo público, así
 * que no llega al navegador. En local la pone en memoria scripts/con-entorno.mjs
 * (de `supabase status`); en el despliegue, las variables de entorno del
 * proyecto. Ningún mensaje de error repite el valor de la llave.
 */
export const MENSAJE_SIN_LLAVE_SECRETA =
  "Falta la llave secreta de Supabase (SUPABASE_SECRET_KEY), que se necesita para invitar por correo. " +
  "En tu computadora, arranca la app con npm run dev o npm run start, que la toman de Supabase local; si Supabase no está corriendo, primero npm run db:start. " +
  "En el despliegue, agrégala en las variables de entorno del proyecto (solo en el servidor, sin el prefijo público) y vuelve a desplegar.";

export function crearClienteAdministrador(): SupabaseClient {
  const { url } = configSupabase();
  const llaveSecreta = process.env.SUPABASE_SECRET_KEY;
  if (!llaveSecreta) throw new Error(MENSAJE_SIN_LLAVE_SECRETA);
  return createClient(url, llaveSecreta, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
