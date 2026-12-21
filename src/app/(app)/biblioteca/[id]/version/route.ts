import { randomUUID } from "node:crypto";
import { MENSAJES_BIBLIOTECA, TOPE_CUERPO, mensajeDeErrorBase, puedeAdministrar } from "../../../../../aplicacion/biblioteca/reglas";
import { validarFechaVigencia } from "../../../../../aplicacion/biblioteca/vigencia";
import { fechaIsoEnMexico } from "../../../../../aplicacion/fecha";
import { pareceDatoSensible } from "../../../../../aplicacion/pipeline/datosSensibles";
import { MENSAJE_SESION_EXPIRADA } from "../../../../../componentes/acceso/textos";
import { validarArchivo } from "../../../../../servidor/biblioteca/archivo";
import { insertarVersion, leerDocumento, organizacionDelUsuario, subirObjeto } from "../../../../../servidor/biblioteca/consultas";
import { leerConTope } from "../../../../../servidor/biblioteca/cuerpo";
import { rechazoPorHost } from "../../../../../servidor/guardiaHost";
import { usuarioActual } from "../../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../../servidor/supabase/servidor";

/**
 * POST /biblioteca/[id]/version: sube una versión nueva de un documento de
 * tipo ARCHIVO (C:\dev\informes\biblioteca_versiones_plan.md). Solo Director
 * regional y Gerente. La anterior no se borra: pasa al historial (decisión 1).
 *
 * Formulario multipart: archivo, confirmacion ("si"), vigencia ("conservar" o
 * "cambiar", obligatoria: la fecha de vencimiento es del documento y al subir
 * se decide qué pasa con ella, decisión 6) y fecha (AAAA-MM-DD futura, o vacía
 * para quitarla; solo con "cambiar"). La versión puede traer un archivo y un
 * nombre de archivo nuevos; la categoría y la carpeta son del documento y lo
 * que llegue en el formulario se ignora (decisión 10). Mismos topes, tipos,
 * firmas y guarda de datos bancarios que la subida (decisiones 14 y 15), en el
 * mismo orden de defensa: guardia de host, Origin igual a Host, usuario
 * activo, rol, multipart, content-length y lectura topada del cuerpo. El
 * número de versión lo asigna la base.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
const error = (status: number, mensaje: string, campo?: string) =>
  json(status, campo === undefined ? { error: mensaje } : { error: mensaje, errores: { [campo]: mensaje } });

/** El Origin es obligatorio y debe ser el mismo Host de la petición. */
function origenCoincide(origin: string | null, host: string): boolean {
  if (origin === null) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

/** multipart/form-data con boundary. */
function esMultipart(tipo: string | null): boolean {
  return tipo !== null && /^multipart\/form-data\s*;.*\bboundary=/i.test(tipo);
}

export async function POST(request: Request, contexto: { params: Promise<{ id: string }> }): Promise<Response> {
  const host = request.headers.get("host");
  const rechazo = rechazoPorHost(host);
  if (rechazo !== null) return rechazo;
  if (!origenCoincide(request.headers.get("origin"), host!)) return error(403, MENSAJES_BIBLIOTECA.origenAjeno);
  const usuario = await usuarioActual();
  if (usuario === null) return error(401, MENSAJE_SESION_EXPIRADA);
  if (!puedeAdministrar(usuario.rol)) return error(403, MENSAJES_BIBLIOTECA.soloDirectorOGerente);
  const { id } = await contexto.params;
  if (!UUID.test(id)) return error(404, MENSAJES_BIBLIOTECA.noEncontrado);
  const tipo = request.headers.get("content-type");
  if (!esMultipart(tipo)) return error(415, MENSAJES_BIBLIOTECA.noEsFormulario);

  const declarado = request.headers.get("content-length");
  if (declarado !== null && !/^[0-9]+$/.test(declarado)) return error(400, MENSAJES_BIBLIOTECA.incompleto);
  if (declarado !== null && Number(declarado) > TOPE_CUERPO) return error(413, MENSAJES_BIBLIOTECA.muyGrande);

  const lectura = await leerConTope(request.body, TOPE_CUERPO);
  if (!lectura.ok) {
    return lectura.motivo === "grande" ? error(413, MENSAJES_BIBLIOTECA.muyGrande) : error(400, MENSAJES_BIBLIOTECA.incompleto);
  }
  if (declarado !== null && Number(declarado) !== lectura.bytes.length) return error(400, MENSAJES_BIBLIOTECA.incompleto);

  let formulario: FormData;
  try {
    formulario = await new Response(lectura.bytes as BodyInit, { headers: { "content-type": tipo! } }).formData();
  } catch {
    return error(400, MENSAJES_BIBLIOTECA.formularioIlegible);
  }

  if (formulario.get("confirmacion") !== "si") return error(400, MENSAJES_BIBLIOTECA.sinConfirmacion, "confirmacion");

  // La fecha de vencimiento: se decide siempre si se conserva o se cambia.
  const vigencia = formulario.get("vigencia");
  if (vigencia !== "conservar" && vigencia !== "cambiar") return error(400, MENSAJES_BIBLIOTECA.versionSinDecidirVigencia, "vigencia");
  let fechaNueva: { readonly fecha_vencimiento: string | null } | Record<string, never> = {};
  if (vigencia === "cambiar") {
    const fecha = validarFechaVigencia(formulario.get("fecha") ?? "", fechaIsoEnMexico(new Date()));
    if (!fecha.ok) return error(400, fecha.mensaje, "fecha");
    fechaNueva = { fecha_vencimiento: fecha.valor };
  }

  const archivo = formulario.get("archivo");
  if (!(archivo instanceof File)) return error(400, MENSAJES_BIBLIOTECA.sinArchivo, "archivo");
  // Bytes reales del archivo: el tamaño y el tipo que declara el navegador no cuentan.
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const revision = validarArchivo(archivo.name, bytes);
  if (!revision.ok) return error(revision.muyGrande ? 413 : 400, revision.mensaje, "archivo");
  if (pareceDatoSensible(revision.nombreLimpio) !== null) return error(400, MENSAJES_BIBLIOTECA.nombreArchivoSensible, "archivo");

  const cliente = await crearClienteServidor();
  // El documento se revisa antes de subir el objeto, para no dejarlo sin fila.
  const documento = await leerDocumento(cliente, id);
  if (documento === null) return error(404, MENSAJES_BIBLIOTECA.noEncontrado);
  if (documento.tipo !== "ARCHIVO") return error(400, MENSAJES_BIBLIOTECA.versionSoloArchivos);
  if (documento.archivado) return error(400, MENSAJES_BIBLIOTECA.versionArchivado);
  const organizacion = await organizacionDelUsuario(cliente);
  if (organizacion === null) return error(500, MENSAJES_BIBLIOTECA.fallaLectura);

  const ruta = `${organizacion}/${randomUUID()}.${revision.ext}`;
  if ((await subirObjeto(cliente, ruta, bytes, revision.mime)) !== null) return error(500, MENSAJES_BIBLIOTECA.fallaAlmacenamiento);

  // Si la versión falla, el objeto queda sin fila: nadie puede borrarlo (mismo pendiente que la subida).
  const guardado = await insertarVersion(cliente, {
    elemento_id: id,
    ruta,
    tipo_mime: revision.mime,
    tamano_bytes: bytes.length,
    nombre_archivo: revision.nombreLimpio,
    ...fechaNueva,
  });
  if (!guardado.ok) {
    if (guardado.etapa === "vigencia") return json(200, { ok: true, numero: guardado.numero, aviso: MENSAJES_BIBLIOTECA.versionVigenciaNoGuardada });
    const traducido = mensajeDeErrorBase(guardado.error);
    return error(traducido.permisos ? 403 : traducido.datos ? 400 : 500, traducido.mensaje);
  }
  return json(200, { ok: true, numero: guardado.numero });
}
