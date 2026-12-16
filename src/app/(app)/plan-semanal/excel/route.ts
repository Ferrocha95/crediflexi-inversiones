import { TIPO_XLSX } from "../../../../aplicacion/excel/archivo";
import { estadoEnvioPlanYProyeccion, MENSAJES_ENVIO_PLAN, nombreArchivoPlanYProyeccion } from "../../../../aplicacion/envio/planYProyeccion";
import { puedeVerPlanSemanal } from "../../../../aplicacion/planSemanal/acceso";
import { esUuid, semanaDelPlan } from "../../../../aplicacion/planSemanal/proyeccion";
import { MENSAJE_SESION_EXPIRADA } from "../../../../componentes/acceso/textos";
import { exportarPlanYProyeccion } from "../../../../servidor/excel/planYProyeccion";
import { rechazoPorHost } from "../../../../servidor/guardiaHost";
import { leerParametrosPlan } from "../../../../servidor/parametros";
import { ejecutivosVisibles } from "../../../../servidor/pipeline/consultas";
import { leerVersionesPlan } from "../../../../servidor/planSemanal/plan";
import { leerVersiones } from "../../../../servidor/planSemanal/proyeccion";
import { usuarioActual } from "../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../servidor/supabase/servidor";

/** Segundos máximos de la función en Vercel (genera un Excel). */
export const maxDuration = 60;

/**
 * GET /plan-semanal/excel?ejecutivo=<id>: descarga «PLAN Y PROYECCION SEMANAL
 * DEL … .xlsx» de la semana del plan (rebanada 3). Lleva la última versión
 * ENVIADA del plan y de la proyección; si alguno no tiene versión enviada,
 * responde 409 (pregunta 2). Lo revisa aquí, sin confiar en lo que mostraba
 * la pantalla.
 *
 * Repite el guardia de host, exige usuario activo y lee con la sesión del
 * usuario (RLS). Un ejecutivo descarga lo suyo; un superior elige a un
 * ejecutivo que pueda ver y solo descarga lo enviado (pregunta 3).
 */

const json = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request): Promise<Response> {
  const rechazo = rechazoPorHost(request.headers.get("host"));
  if (rechazo !== null) return rechazo;
  const usuario = await usuarioActual();
  if (usuario === null) return json(401, MENSAJE_SESION_EXPIRADA);
  // Decisión 1 (15/12/2026): el externo no tiene Plan semanal ni Proyección.
  if (!puedeVerPlanSemanal(usuario)) return json(403, MENSAJES_ENVIO_PLAN.sinPlanSemanal);

  const pedido = new URL(request.url).searchParams.get("ejecutivo");
  if (usuario.rol === "EJECUTIVO" && pedido !== null && pedido !== usuario.id) return json(403, MENSAJES_ENVIO_PLAN.soloElPropio);
  if (usuario.rol !== "EJECUTIVO" && (pedido === null || !esUuid(pedido))) return json(400, MENSAJES_ENVIO_PLAN.eligeEjecutivo);

  const semana = semanaDelPlan(new Date());
  try {
    const cliente = await crearClienteServidor();
    let ejecutivo: { readonly id: string; readonly nombre: string };
    if (usuario.rol === "EJECUTIVO") {
      ejecutivo = { id: usuario.id, nombre: usuario.nombre };
    } else {
      const visible = (await ejecutivosVisibles(cliente)).find((e) => e.id === pedido);
      if (visible === undefined) return json(404, MENSAJES_ENVIO_PLAN.ejecutivoNoVisible);
      ejecutivo = visible;
    }

    const [planes, proyecciones, parametros] = await Promise.all([
      leerVersionesPlan(cliente, ejecutivo.id, semana.lunes),
      leerVersiones(cliente, ejecutivo.id, semana.lunes),
      leerParametrosPlan(),
    ]);
    if (!parametros.ok) return json(500, parametros.error.mensaje);

    const estado = estadoEnvioPlanYProyeccion({ plan: planes, proyeccion: proyecciones });
    const plan = planes.find((v) => v.id === estado.exportar.plan);
    const proyeccion = proyecciones.find((v) => v.id === estado.exportar.proyeccion);
    if (!estado.puedeDescargar || plan === undefined || proyeccion === undefined) return json(409, MENSAJES_ENVIO_PLAN.faltaEnviar);

    const archivo = await exportarPlanYProyeccion({
      ejecutivo: ejecutivo.nombre,
      semana,
      horas: parametros.valor.horas,
      bloques: plan.bloques,
      filas: proyeccion.filas,
    });
    return new Response(new Uint8Array(archivo), {
      headers: {
        "content-type": TIPO_XLSX,
        "content-disposition": `attachment; filename="${nombreArchivoPlanYProyeccion(semana)}"`,
        "cache-control": "no-store",
      },
    });
  } catch {
    return json(500, MENSAJES_ENVIO_PLAN.fallaLectura);
  }
}
