// Lee el correo de prueba desde Mailpit (el servidor de correo de Supabase local,
// http://127.0.0.1:54324). Solo para las pruebas e2e: busca el último correo a una
// dirección sintética y saca el enlace de invitación. No se usa en la app.

const BASE = "http://127.0.0.1:54324";

interface ResumenMailpit {
  readonly ID: string;
}

/** Entidades HTML mínimas que aparecen en un href dentro de una plantilla. */
function decodificarHtml(texto: string): string {
  return texto.replace(/&amp;/g, "&").replace(/&#38;/g, "&").replace(/&quot;/g, '"').replace(/&#34;/g, '"');
}

async function ultimoMensaje(correo: string): Promise<string | null> {
  const r = await fetch(`${BASE}/api/v1/search?query=${encodeURIComponent(`to:${correo}`)}`);
  if (!r.ok) return null;
  const { messages } = (await r.json()) as { messages: ResumenMailpit[] };
  if (!messages?.length) return null;
  const detalle = await fetch(`${BASE}/api/v1/message/${messages[0].ID}`);
  if (!detalle.ok) return null;
  const cuerpo = (await detalle.json()) as { HTML?: string; Text?: string };
  return `${cuerpo.HTML ?? ""}\n${cuerpo.Text ?? ""}`;
}

/**
 * Espera a que llegue el correo de invitación a `correo` y devuelve SOLO la parte
 * `pathname + search` del enlace `/acceso/invitacion?...` (así `page.goto` usa el
 * baseURL del server de prueba, 3200, y no el `:3000` que arma el correo con el
 * site_url de config.toml). El token_hash no depende de la URL, así que es seguro.
 */
export async function rutaInvitacion(correo: string, timeoutMs = 25_000): Promise<string> {
  const limite = Date.now() + timeoutMs;
  for (;;) {
    const cuerpo = await ultimoMensaje(correo);
    const enlace = cuerpo?.match(/https?:\/\/[^"'\s]*\/acceso\/invitacion[^"'\s]*/)?.[0];
    if (enlace !== undefined) {
      const url = new URL(decodificarHtml(enlace));
      return `${url.pathname}${url.search}`;
    }
    if (Date.now() > limite) throw new Error(`No llegó a Mailpit el correo de invitación para ${correo} con un enlace a /acceso/invitacion.`);
    await new Promise((s) => setTimeout(s, 500));
  }
}
