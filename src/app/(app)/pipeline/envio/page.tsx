import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { envioDeLaSemana, semanaSiguiente } from "../../../../aplicacion/envio/envio";
import { estadoEnvioPlanYProyeccion, MENSAJES_ENVIO_PLAN, nombreArchivoPlanYProyeccion } from "../../../../aplicacion/envio/planYProyeccion";
import { revisarEnvio } from "../../../../aplicacion/envio/revision";
import { elegirEjecutivo, estadoArchivos, puedeVerEnvioViernes } from "../../../../aplicacion/envio/vista";
import { fechaIsoEnMexico } from "../../../../aplicacion/fecha";
import { leerFiltros, type ParametrosUrl, type ProspectoFila } from "../../../../aplicacion/pipeline/filtros";
import { rangoSemanaEnTexto } from "../../../../aplicacion/pipeline/semana";
import { esSuperiorEnPipeline } from "../../../../aplicacion/pipeline/superior";
import { puedeVerPlanSemanal } from "../../../../aplicacion/planSemanal/acceso";
import { calcularAvance } from "../../../../aplicacion/planSemanal/avance";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { formatearPesos } from "../../../../domain/comun/formato";
import { leerPlanSemanal } from "../../../../servidor/excel/planSemanal";
import { leerParametrosPipeline } from "../../../../servidor/parametros";
import { ejecutivosVisibles, listarProspectos, MENSAJE_ERROR_LECTURA_PIPELINE, type EjecutivoVisible } from "../../../../servidor/pipeline/consultas";
import { leerVersionesPlan, type VersionPlan } from "../../../../servidor/planSemanal/plan";
import { leerVersiones, type VersionProyeccion } from "../../../../servidor/planSemanal/proyeccion";
import { exigirUsuario } from "../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../servidor/supabase/servidor";
import { EnvioViernes } from "./EnvioViernes";
import { TEXTOS_ENVIO } from "./textosPantalla";

export const metadata: Metadata = {
  title: "Envío del viernes · Crediflexi Inversiones",
};

function Falla({ mensaje }: { readonly mensaje: string }) {
  return (
    <div className="flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">{TEXTOS_ENVIO.tituloPagina}</h1>
      <Aviso role="alert" tono="error" titulo={TEXTOS_ENVIO.tituloError}>
        {mensaje}
      </Aviso>
    </div>
  );
}

/** Meta mensual y captado del mes del archivo de EJEMPLO (sintético), con formato; null si no se pueden leer. */
async function leerEjemplo(): Promise<{ meta: string; captado: string } | null> {
  const r = await leerPlanSemanal();
  if (!r.ok || r.plan.meta === null) return null;
  const avance = calcularAvance(r.plan.meta, r.plan.captadoPorDia);
  return { meta: formatearPesos(avance.meta), captado: formatearPesos(avance.captado) };
}

const ultima = <V extends { numero: number }>(vs: readonly V[]): V | null => [...vs].sort((a, b) => b.numero - a.numero)[0] ?? null;

/**
 * Envío del viernes (componente de servidor). Lee con la sesión del usuario
 * (RLS), revisa el pipeline de UN ejecutivo con los avisos del pipeline y
 * ofrece la descarga de GET /pipeline/excel de la semana. Rebanada 3: también
 * el plan y la proyección de la semana del plan (la siguiente) de ese
 * ejecutivo, para enviarlos (solo el ejecutivo dueño) y descargarlos.
 */
export default async function PaginaEnvio({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  // Cada página revisa al usuario: el layout no se vuelve a ejecutar al navegar.
  const usuario = await exigirUsuario();
  // Decisión 3 (15/12/2026): el externo no tiene Envío del viernes; va a Inicio.
  if (!puedeVerEnvioViernes(usuario)) redirect("/");
  // "Hoy" y la semana dependen de la hora de la petición.
  await connection();
  const hoy = fechaIsoEnMexico(new Date());
  const pedido = leerFiltros(await searchParams).ejecutivo;
  // A3: solo Gerente y Director Regional eligen ejecutivo; un externo, no.
  const superior = esSuperiorEnPipeline(usuario.rol);

  const parametros = await leerParametrosPipeline();
  if (!parametros.ok) return <Falla mensaje={parametros.error.mensaje} />;

  let activos: ProspectoFila[];
  let ejecutivos: EjecutivoVisible[] = [];
  try {
    const cliente = await crearClienteServidor();
    [activos, ejecutivos] = await Promise.all([
      listarProspectos(cliente, { archivados: false }),
      superior ? ejecutivosVisibles(cliente) : Promise.resolve([]),
    ]);
  } catch {
    return <Falla mensaje={MENSAJE_ERROR_LECTURA_PIPELINE} />;
  }

  const envio = envioDeLaSemana(hoy);
  const semanaPlan = semanaSiguiente(envio.semana);
  const eleccion = elegirEjecutivo(usuario, ejecutivos, pedido);

  let versiones: { plan: VersionPlan[]; proyeccion: VersionProyeccion[] } | null = null;
  let ejemplo: { meta: string; captado: string } | null = null;
  // Decisión 1 (15/12/2026): el externo no tiene Plan semanal ni Proyección.
  const conPlanSemanal = puedeVerPlanSemanal(usuario);
  const conPlan = eleccion.ok && puedeVerPlanSemanal(usuario);
  if (conPlan) {
    try {
      const cliente = await crearClienteServidor();
      const [plan, proyeccion, leido] = await Promise.all([
        leerVersionesPlan(cliente, eleccion.ejecutivo.id, semanaPlan.lunes),
        leerVersiones(cliente, eleccion.ejecutivo.id, semanaPlan.lunes),
        leerEjemplo(),
      ]);
      versiones = { plan, proyeccion };
      ejemplo = leido;
    } catch {
      return <Falla mensaje={MENSAJES_ENVIO_PLAN.fallaLectura} />;
    }
  }
  const estadoPlan = versiones === null ? null : estadoEnvioPlanYProyeccion(versiones);
  const planActual = versiones === null ? null : ultima(versiones.plan);
  const proyeccionActual = versiones === null ? null : ultima(versiones.proyeccion);
  const revision = eleccion.ok
    ? revisarEnvio(
        activos.filter((p) => p.ejecutivoId === eleccion.ejecutivo.id),
        { hoy, diasAvisoSeguimiento: parametros.valor.diasAvisoSeguimiento },
      )
    : null;

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-8 sm:py-8">
      <EnvioViernes
        fecha={envio.fecha}
        semana={{ lunes: envio.semana.lunes, texto: rangoSemanaEnTexto(envio.semana) }}
        archivos={estadoArchivos(envio, revision, estadoPlan, conPlanSemanal)}
        revision={revision}
        superior={superior}
        ejecutivos={ejecutivos.map((e) => ({ id: e.id, nombre: e.nombre }))}
        ejecutivoElegido={eleccion.ok ? eleccion.ejecutivo.id : null}
        // Sin elegir todavía no es un error: la pantalla pide elegir.
        error={!eleccion.ok && pedido !== null ? eleccion.mensaje : null}
        planProyeccion={
          conPlanSemanal && eleccion.ok && estadoPlan !== null
            ? {
                semana: { lunes: semanaPlan.lunes, texto: rangoSemanaEnTexto(semanaPlan) },
                nombreArchivo: nombreArchivoPlanYProyeccion(semanaPlan),
                estado: estadoPlan,
                plan: planActual && { numero: planActual.numero, estado: planActual.estado, bloques: planActual.bloques.length },
                proyeccion: proyeccionActual && { numero: proyeccionActual.numero, estado: proyeccionActual.estado, filas: proyeccionActual.filas.length },
                // Gerente y director solo ven (decisión 3): envía solo el ejecutivo dueño.
                propio: usuario.rol === "EJECUTIVO" && eleccion.ejecutivo.id === usuario.id,
                ejecutivoId: eleccion.ejecutivo.id,
                ejemplo,
              }
            : null
        }
      />
    </div>
  );
}
