import { MENSAJES_BIBLIOTECA } from "../../../../../aplicacion/biblioteca/reglas";
import { MENSAJE_SESION_EXPIRADA } from "../../../../../componentes/acceso/textos";
import { leerElemento, leerVersionVigente } from "../../../../../servidor/biblioteca/consultas";
import { entregarArchivo, respuestaJson as json } from "../../../../../servidor/biblioteca/descarga";
import { rechazoPorHost } from "../../../../../servidor/guardiaHost";
import { usuarioActual } from "../../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../../servidor/supabase/servidor";

/**
 * GET /biblioteca/[id]/archivo[?modo=ver]: entrega un archivo de la Biblioteca,
 * siempre en su versión VIGENTE (la de número mayor; decisión 9 del
 * 21/12/2026). Las anteriores se piden por número a
 * /biblioteca/[id]/version/[n]/archivo.
 *
 * Lee la fila y la versión con la sesión del usuario (RLS decide si las ve) y
 * entrega los bytes con entregarArchivo (URL firmada que nunca llega al
 * navegador, encabezados propios, Range simple).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, contexto: { params: Promise<{ id: string }> }): Promise<Response> {
  const rechazo = rechazoPorHost(request.headers.get("host"));
  if (rechazo !== null) return rechazo;
  const usuario = await usuarioActual();
  if (usuario === null) return json(401, MENSAJE_SESION_EXPIRADA);

  const { id } = await contexto.params;
  if (!UUID.test(id)) return json(404, MENSAJES_BIBLIOTECA.noEncontrado);

  const cliente = await crearClienteServidor();
  let elemento;
  let vigente;
  try {
    elemento = await leerElemento(cliente, id);
    if (elemento === null || elemento.tipo !== "ARCHIVO") return json(404, MENSAJES_BIBLIOTECA.noEncontrado);
    vigente = await leerVersionVigente(cliente, id);
  } catch {
    return json(500, MENSAJES_BIBLIOTECA.fallaLectura);
  }
  // Sin versiones registradas (no debería pasar: cada archivo nace con su versión 1), el archivo de la fila.
  const ruta = vigente?.ruta ?? elemento.ruta;
  const tipoMime = vigente?.tipo_mime ?? elemento.tipo_mime;
  if (ruta === null || tipoMime === null) return json(404, MENSAJES_BIBLIOTECA.noEncontrado);
  return entregarArchivo(request, cliente, { ruta, tipoMime, nombre: elemento.nombre });
}
