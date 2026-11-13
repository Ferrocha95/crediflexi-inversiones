import type { Metadata } from "next";
import { connection } from "next/server";
import { envioDeLaSemana } from "../../../../aplicacion/envio/envio";
import { revisarEnvio } from "../../../../aplicacion/envio/revision";
import { elegirEjecutivo, estadoArchivos } from "../../../../aplicacion/envio/vista";
import { fechaIsoEnMexico } from "../../../../aplicacion/fecha";
import { leerFiltros, type ParametrosUrl, type ProspectoFila } from "../../../../aplicacion/pipeline/filtros";
import { rangoSemanaEnTexto } from "../../../../aplicacion/pipeline/semana";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { leerParametrosPipeline } from "../../../../servidor/parametros";
import { ejecutivosVisibles, listarProspectos, MENSAJE_ERROR_LECTURA_PIPELINE, type EjecutivoVisible } from "../../../../servidor/pipeline/consultas";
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

/**
 * Envío del viernes (componente de servidor). Lee con la sesión del usuario
 * (RLS), revisa el pipeline de UN ejecutivo con los avisos del pipeline y
 * ofrece la descarga de GET /pipeline/excel de la semana. El plan y la
 * proyección se muestran pendientes hasta que exista ese módulo.
 */
export default async function PaginaEnvio({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  // Cada página revisa al usuario: el layout no se vuelve a ejecutar al navegar.
  const usuario = await exigirUsuario();
  // "Hoy" y la semana dependen de la hora de la petición.
  await connection();
  const hoy = fechaIsoEnMexico(new Date());
  const pedido = leerFiltros(await searchParams).ejecutivo;
  const superior = usuario.rol !== "EJECUTIVO";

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
  const eleccion = elegirEjecutivo(usuario, ejecutivos, pedido);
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
        archivos={estadoArchivos(envio, revision)}
        revision={revision}
        superior={superior}
        ejecutivos={ejecutivos.map((e) => ({ id: e.id, nombre: e.nombre }))}
        ejecutivoElegido={eleccion.ok ? eleccion.ejecutivo.id : null}
        // Sin elegir todavía no es un error: la pantalla pide elegir.
        error={!eleccion.ok && pedido !== null ? eleccion.mensaje : null}
      />
    </div>
  );
}
