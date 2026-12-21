import "server-only";
import { MENSAJES_BIBLIOTECA, TIPOS, extensionDeRuta } from "../../aplicacion/biblioteca/reglas";
import type { crearClienteServidor } from "../supabase/servidor";
import { firmarDescarga } from "./consultas";

/**
 * Entrega de un archivo de la Biblioteca, común a la descarga normal
 * (/biblioteca/[id]/archivo, la versión vigente) y a la de una versión del
 * historial (/biblioteca/[id]/version/[n]/archivo).
 *
 * Crea en el servidor una URL firmada de vida corta (pasa por la política de
 * lectura del bucket, con la sesión del usuario) y reenvía los bytes en
 * stream, sin guardarlos en memoria. La URL firmada nunca llega al navegador.
 * Los encabezados son propios, no los del almacenamiento: tipo exacto de la
 * fila, nosniff, sin caché y adjunto; en línea solo con ?modo=ver y solo
 * imagen, MP4, WEBM y PDF. Reenvía un Range simple (para adelantar los videos).
 */

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

const RANGO_SIMPLE = /^bytes=(\d+-\d*|-\d+)$/;

// Nada se ejecuta dentro del archivo: ni scripts ni formularios ni navegación.
const CSP_SANDBOX = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'";

export const respuestaJson = (status: number, mensaje: string) =>
  new Response(JSON.stringify({ error: mensaje }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

/** Content-Disposition con un nombre ASCII simple y el nombre completo en filename* (RFC 6266). */
function disposicion(tipo: "inline" | "attachment", nombre: string): string {
  const simple = nombre.replace(/[^\x20-\x7e]|["\\/]/g, "_");
  const completo = encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${tipo}; filename="${simple}"; filename*=UTF-8''${completo}`;
}

/** `nombre` sin extensión: se le agrega la de la ruta. */
export async function entregarArchivo(
  request: Request,
  cliente: Cliente,
  archivo: { readonly ruta: string; readonly tipoMime: string; readonly nombre: string },
): Promise<Response> {
  const ext = extensionDeRuta(archivo.ruta);
  if (ext === null) return respuestaJson(404, MENSAJES_BIBLIOTECA.noEncontrado);

  const firmada = await firmarDescarga(cliente, archivo.ruta);
  if (firmada === null) return respuestaJson(404, MENSAJES_BIBLIOTECA.noEncontrado);

  const rango = request.headers.get("range");
  let origen: Response;
  try {
    origen = await fetch(firmada, {
      headers: rango !== null && RANGO_SIMPLE.test(rango) ? { range: rango } : {},
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    return respuestaJson(404, MENSAJES_BIBLIOTECA.noEncontrado);
  }
  if (origen.status === 416) {
    await origen.body?.cancel();
    return new Response(null, { status: 416, headers: { "content-range": origen.headers.get("content-range") ?? "", "cache-control": "no-store" } });
  }
  if (origen.status !== 200 && origen.status !== 206) {
    await origen.body?.cancel();
    return respuestaJson(404, MENSAJES_BIBLIOTECA.noEncontrado);
  }

  const enLinea = new URL(request.url).searchParams.get("modo") === "ver" && TIPOS[ext].previsualiza;
  const encabezados = new Headers({
    "content-type": archivo.tipoMime,
    "content-disposition": disposicion(enLinea ? "inline" : "attachment", `${archivo.nombre}.${ext}`),
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
    "content-security-policy": CSP_SANDBOX,
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-origin",
  });
  for (const clave of ["content-length", "content-range", "accept-ranges"]) {
    const valor = origen.headers.get(clave);
    if (valor !== null) encabezados.set(clave, valor);
  }
  return new Response(origen.body, { status: origen.status, headers: encabezados });
}
