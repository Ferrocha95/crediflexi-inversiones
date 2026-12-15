// Barreras de la base separada para la prueba de mutación (rebanada 6, T4-0;
// C:\dev\informes\vista_equipo_plan.md §13).
//
// La mutación aplica cambios a la base y corre `supabase db reset`. Sus
// comandos toman el proyecto del supabase/config.toml de la carpeta desde la
// que se lanza, así que sin estas barreras podría caer sobre la base
// compartida (54321 y 54322). Solo se acepta la base separada:
// crediflexi-linea-base, con la API en 55421 y la base de datos en 55422.
//
// Los mensajes nunca repiten la URL: DB_URL trae la credencial de la base local.

const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1"]);

/** Puerto esperado de cada URL que reporta `supabase status -o json`. */
export const PUERTOS_BASE_SEPARADA = Object.freeze({ API_URL: "55421", DB_URL: "55422" });

/** Filtro de `docker ps` que solo encuentra los contenedores de la base separada. */
export const FILTRO_DOCKER_BASE_SEPARADA = "name=_crediflexi-linea-base";

/**
 * Lanza un Error si la salida de `supabase status -o json` no es la de la base
 * separada: host local y los puertos de PUERTOS_BASE_SEPARADA.
 * @param {Record<string, unknown>} estado
 * @returns {void}
 */
export function exigirBaseSeparada(estado) {
  for (const [clave, puerto] of Object.entries(PUERTOS_BASE_SEPARADA)) {
    const valor = estado[clave];
    let url;
    try {
      url = new URL(typeof valor === "string" ? valor : "");
    } catch {
      throw new Error(
        `${clave} no viene en \`supabase status\` o no es una URL válida. ` +
          "No se aplica ninguna mutación ni se reinicia nada. Arranca la base separada (crediflexi-linea-base) desde su carpeta.",
      );
    }
    if (!HOSTS_LOCALES.has(url.hostname)) {
      throw new Error(`${clave} no apunta a una base local. No se aplica ninguna mutación ni se reinicia nada.`);
    }
    if (url.port !== puerto) {
      throw new Error(
        `${clave} usa el puerto ${url.port || "(sin puerto)"}, no ${puerto} (base separada crediflexi-linea-base). ` +
          "No se aplica ninguna mutación ni se reinicia nada. Lanza el script desde la carpeta de la base separada.",
      );
    }
  }
}
