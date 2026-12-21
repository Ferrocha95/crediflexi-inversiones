import { MENSAJES_BIBLIOTECA, sinExtension } from "../../../../../../../aplicacion/biblioteca/reglas";
import { MENSAJE_SESION_EXPIRADA } from "../../../../../../../componentes/acceso/textos";
import { leerVersion } from "../../../../../../../servidor/biblioteca/consultas";
import { entregarArchivo, respuestaJson as json } from "../../../../../../../servidor/biblioteca/descarga";
import { rechazoPorHost } from "../../../../../../../servidor/guardiaHost";
import { usuarioActual } from "../../../../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../../../../servidor/supabase/servidor";

/**
 * GET /biblioteca/[id]/version/[n]/archivo[?modo=ver]: entrega la versión `n`
 * de un documento, vigente o del historial (decisiones 1 y 2 del 21/12/2026:
 * las versiones se conservan y las descarga quien puede ver el documento).
 * La versión se lee con la sesión del usuario: la RLS solo la devuelve si ve
 * el documento. La entrega es la misma que la de la descarga normal.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERO = /^[1-9][0-9]{0,8}$/;

export async function GET(request: Request, contexto: { params: Promise<{ id: string; n: string }> }): Promise<Response> {
  const rechazo = rechazoPorHost(request.headers.get("host"));
  if (rechazo !== null) return rechazo;
  const usuario = await usuarioActual();
  if (usuario === null) return json(401, MENSAJE_SESION_EXPIRADA);

  const { id, n } = await contexto.params;
  if (!UUID.test(id) || !NUMERO.test(n)) return json(404, MENSAJES_BIBLIOTECA.versionNoEncontrada);

  const cliente = await crearClienteServidor();
  let version;
  try {
    version = await leerVersion(cliente, id, Number(n));
  } catch {
    return json(500, MENSAJES_BIBLIOTECA.fallaLectura);
  }
  if (version === null) return json(404, MENSAJES_BIBLIOTECA.versionNoEncontrada);
  return entregarArchivo(request, cliente, { ruta: version.ruta, tipoMime: version.tipo_mime, nombre: sinExtension(version.nombre_archivo) });
}
