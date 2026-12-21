import { Calculator, UserPlus } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { envioDeLaSemana, semanaSiguiente } from "../../aplicacion/envio/envio";
import type { EntradaEstadoEnvio } from "../../aplicacion/envio/planYProyeccion";
import { puedeVerEnvioViernes } from "../../aplicacion/envio/vista";
import { fechaIsoEnMexico } from "../../aplicacion/fecha";
import { documentosPorVencerInicio } from "../../aplicacion/biblioteca/alertas";
import { ROLES_LECTURA_CADENA } from "../../aplicacion/carteraPropia/acceso";
import { equipoVisible, puedeVerEquipoEnInicio, seccionEquipo, type PersonaConSucursal, type SeccionEquipo as DatosSeccionEquipo } from "../../aplicacion/inicio/equipoSemana";
import { resumenInicio, type ResumenInicio } from "../../aplicacion/inicio/resumen";
import { cadenaDe, datosVencimientosInicio, idsCarteraInicio } from "../../aplicacion/inicio/vencimientos";
import {
  estadoTarjetaPlan,
  estadoTarjetaProyeccion,
  puedeVerPlanEnInicio,
  semanaDeInicio,
  type EstadoTarjetaPlan,
  type EstadoTarjetaProyeccion,
} from "../../aplicacion/inicio/tarjetasPlan";
import { fechaDeHoy, horaEnMexico, saludoPara } from "../../componentes/inicio/saludo";
import { SeccionEquipo } from "../../componentes/inicio/SeccionEquipo";
import {
  TarjetaCarteraTotal,
  TarjetaDocumentosPorVencer,
  TarjetaEnvioViernes,
  TarjetaMeta,
  TarjetaPipelineEstatus,
  TarjetaPlanHoy,
  TarjetaProyeccionSemana,
  TarjetaSeguimientos,
  TarjetaVencimientos,
  type DatosDocumentosPorVencer,
  type DatosVencimientos,
} from "../../componentes/inicio/TarjetasResumen";
import { Aviso } from "../../componentes/ui/Aviso";
import { LineaFlecha } from "../../componentes/ui/LineaFlecha";
import { listarDocumentosConVigencia, MENSAJE_ERROR_LECTURA_DOCUMENTOS } from "../../servidor/biblioteca/vigencias";
import { listarInversionesVigentes, MENSAJE_ERROR_LECTURA_CARTERA } from "../../servidor/carteraPropia/lecturas";
import { listarEquipoVisible } from "../../servidor/inicio/equipo";
import { leerPlanesDelEquipo, leerProyeccionesDelEquipo } from "../../servidor/inicio/semanaEquipo";
import { leerParametrosBiblioteca, leerParametrosCartera, leerParametrosPipeline } from "../../servidor/parametros";
import { listarProspectos, MENSAJE_ERROR_LECTURA_PIPELINE } from "../../servidor/pipeline/consultas";
import { leerVersionesPlan } from "../../servidor/planSemanal/plan";
import { leerVersiones } from "../../servidor/planSemanal/proyeccion";
import { exigirUsuario } from "../../servidor/sesion";
import { crearClienteServidor } from "../../servidor/supabase/servidor";

const ACCESO =
  "flex min-h-24 items-center gap-4 rounded-2xl p-5 text-left";

/**
 * Inicio. Siete tarjetas tienen datos reales, leídos con la sesión del usuario
 * (RLS): pipeline por estatus, seguimientos de hoy y envío del viernes (Sprint
 * 2b, etapa E, armados por resumenInicio), plan de hoy y proyección de la
 * semana (rebanada 5, armados por tarjetasPlan), vencimientos (cartera propia,
 * tramo 5b) y documentos por vencer (Biblioteca, versiones y vigencias). Las
 * otras dos siguen en "Próximamente" y NO reciben datos. Los datos de ejemplo viven solo en /diseno.
 */

/** Versiones propias de plan y proyección de la semana del plan; si no se pueden leer, el archivo queda pendiente. */
async function leerVersionesPropias(cliente: Awaited<ReturnType<typeof crearClienteServidor>>, usuarioId: string, hoy: string): Promise<EntradaEstadoEnvio | undefined> {
  const lunes = semanaSiguiente(envioDeLaSemana(hoy).semana).lunes;
  try {
    const [plan, proyeccion] = await Promise.all([leerVersionesPlan(cliente, usuarioId, lunes), leerVersiones(cliente, usuarioId, lunes)]);
    return { plan, proyeccion };
  } catch {
    return undefined;
  }
}

/** Lee los activos visibles y los parámetros del pipeline; si algo falla, devuelve el mensaje para mostrarlo. */
async function leerResumen(usuarioId: string, ahora: Date): Promise<{ resumen: ResumenInicio } | { error: string }> {
  const parametros = await leerParametrosPipeline();
  if (!parametros.ok) return { error: parametros.error.mensaje };
  const hoy = fechaIsoEnMexico(ahora);
  try {
    const cliente = await crearClienteServidor();
    const [activos, versionesPlan] = await Promise.all([listarProspectos(cliente, { archivados: false }), leerVersionesPropias(cliente, usuarioId, hoy)]);
    return {
      resumen: resumenInicio({ activos, usuarioId, hoy, diasAvisoSeguimiento: parametros.valor.diasAvisoSeguimiento, versionesPlan }),
    };
  } catch {
    return { error: MENSAJE_ERROR_LECTURA_PIPELINE };
  }
}
/**
 * Plan de hoy y proyección de la SEMANA ACTUAL (rebanada 5; no la semana del
 * envío del viernes), con la sesión del usuario. Cada lectura por separado: si
 * una falla, solo su tarjeta muestra el error, con el mensaje fijo de la app.
 */
async function leerTarjetasPlan(usuarioId: string, ahora: Date): Promise<{ plan: EstadoTarjetaPlan; proyeccion: EstadoTarjetaProyeccion }> {
  const { lunes } = semanaDeInicio(ahora);
  let cliente: Awaited<ReturnType<typeof crearClienteServidor>>;
  try {
    cliente = await crearClienteServidor();
  } catch (err) {
    const fallo: PromiseRejectedResult = { status: "rejected", reason: err };
    return { plan: estadoTarjetaPlan(fallo, ahora), proyeccion: estadoTarjetaProyeccion(fallo, ahora) };
  }
  const [plan, proyeccion] = await Promise.allSettled([leerVersionesPlan(cliente, usuarioId, lunes), leerVersiones(cliente, usuarioId, lunes)]);
  return { plan: estadoTarjetaPlan(plan, ahora), proyeccion: estadoTarjetaProyeccion(proyeccion, ahora) };
}

/**
 * Vista de equipo (rebanada 6, T3; C:\dev\informes\vista_equipo_plan.md): la
 * semana actual del equipo, en solo lectura, con la sesión del usuario. Solo
 * GERENTE y DIRECTOR_REGIONAL; para cualquier otro rol no se lee nada. El
 * alcance es la cadena de mando por jefe_id (equipoVisible). Las versiones se
 * leen en bloque, una consulta para planes y otra para proyecciones (A8); si
 * una lectura falla, solo su parte muestra el mensaje fijo de la app.
 */
async function leerSeccionEquipo(
  usuario: Awaited<ReturnType<typeof exigirUsuario>>,
  ahora: Date,
  equipo: (cliente: Awaited<ReturnType<typeof crearClienteServidor>>) => Promise<PersonaConSucursal[]>,
): Promise<DatosSeccionEquipo | null> {
  if (!puedeVerEquipoEnInicio(usuario)) return null;
  const { lunes } = semanaDeInicio(ahora);
  let cliente: Awaited<ReturnType<typeof crearClienteServidor>>;
  try {
    cliente = await crearClienteServidor();
  } catch (err) {
    const fallo: PromiseRejectedResult = { status: "rejected", reason: err };
    return seccionEquipo({ yoId: usuario.id, rol: usuario.rol, personas: fallo, plan: fallo, proyeccion: fallo, ahora });
  }
  const [personas] = await Promise.allSettled([equipo(cliente)]);
  const ids = personas.status === "fulfilled" ? equipoVisible(usuario.id, personas.value).map((p) => p.id) : [];
  const [plan, proyeccion] = await Promise.allSettled([leerPlanesDelEquipo(cliente, ids, lunes), leerProyeccionesDelEquipo(cliente, ids, lunes)]);
  return seccionEquipo({ yoId: usuario.id, rol: usuario.rol, personas, plan, proyeccion, ahora });
}

/**
 * Una sola lectura del equipo por página: la comparten la sección del equipo y
 * la tarjeta de vencimientos.
 */
function equipoUnaVez(usuario: Awaited<ReturnType<typeof exigirUsuario>>) {
  let lectura: Promise<PersonaConSucursal[]> | undefined;
  return (cliente: Awaited<ReturnType<typeof crearClienteServidor>>) => (lectura ??= listarEquipoVisible(cliente, usuario));
}

/**
 * Tarjeta de vencimientos (cartera propia, tramo 5b): el ejecutivo y el
 * externo, sus clientes; el gerente y el director, su cadena de mando con el
 * nombre del ejecutivo. Con la sesión del usuario; los días salen del primer
 * corte del parámetro. Si algo falla, el mensaje fijo de la app.
 */
async function leerVencimientos(
  usuario: Awaited<ReturnType<typeof exigirUsuario>>,
  ahora: Date,
  equipo: (cliente: Awaited<ReturnType<typeof crearClienteServidor>>) => Promise<PersonaConSucursal[]>,
): Promise<{ readonly dias?: number; readonly datos?: DatosVencimientos; readonly error?: string }> {
  try {
    const parametros = await leerParametrosCartera();
    if (!parametros.ok) return { error: MENSAJE_ERROR_LECTURA_CARTERA };
    const cliente = await crearClienteServidor();
    const cadena = ROLES_LECTURA_CADENA.includes(usuario.rol) ? cadenaDe(usuario.id, await equipo(cliente)) : [];
    const { dias, filas } = datosVencimientosInicio({
      yo: usuario,
      equipo: cadena,
      inversiones: await listarInversionesVigentes(cliente, idsCarteraInicio(usuario, cadena)),
      hoy: fechaIsoEnMexico(ahora),
      cortes: parametros.valor.cortesVencimientoDias,
    });
    return { dias, datos: { filas } };
  } catch {
    return { error: MENSAJE_ERROR_LECTURA_CARTERA };
  }
}

/**
 * Tarjeta «Documentos por vencer» (Biblioteca, versiones y vigencias): con la
 * sesión del usuario, la RLS deja solo los documentos que puede ver; los días
 * salen del primer corte del parámetro propio de Biblioteca. Si algo falla, el
 * mensaje fijo de la app.
 */
async function leerDocumentosPorVencer(ahora: Date): Promise<{ readonly dias?: number; readonly datos?: DatosDocumentosPorVencer; readonly error?: string }> {
  try {
    const parametros = await leerParametrosBiblioteca();
    if (!parametros.ok) return { error: MENSAJE_ERROR_LECTURA_DOCUMENTOS };
    const cliente = await crearClienteServidor();
    const { dias, filas } = documentosPorVencerInicio({
      documentos: await listarDocumentosConVigencia(cliente),
      hoy: fechaIsoEnMexico(ahora),
      cortes: parametros.valor.cortesVigenciaDias,
    });
    return { dias, datos: { filas } };
  } catch {
    return { error: MENSAJE_ERROR_LECTURA_DOCUMENTOS };
  }
}

export default async function Home() {
  // Cada página revisa al usuario: el layout no se vuelve a ejecutar al navegar.
  const usuario = await exigirUsuario();
  // El saludo y la fecha dependen de la hora: sin esto se fijarían al compilar.
  await connection();
  const ahora = new Date();
  // El Externo no ve plan ni proyección (P7): no se lee su semana. El
  // Ejecutivo y el Externo no ven el equipo: leerSeccionEquipo no lee nada.
  // Decisión 2 (15/12/2026): Gerente y Director Regional no tienen plan propio;
  // en lugar de las tarjetas personales ven la sección de su equipo.
  const leerEquipo = equipoUnaVez(usuario);
  const [lectura, tarjetasPlan, equipo, vencimientos, documentos] = await Promise.all([
    leerResumen(usuario.id, ahora),
    puedeVerPlanEnInicio(usuario) ? leerTarjetasPlan(usuario.id, ahora) : Promise.resolve(null),
    leerSeccionEquipo(usuario, ahora, leerEquipo),
    leerVencimientos(usuario, ahora, leerEquipo),
    leerDocumentosPorVencer(ahora),
  ]);
  const resumen = "resumen" in lectura ? lectura.resumen : null;

  return (
    <div className="flex w-full max-w-7xl flex-col gap-10 px-4 py-8 sm:px-8">
      <header className="flex flex-col gap-2">
        <p className="font-semibold text-hielo">{fechaDeHoy(ahora)}</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-cifra">{saludoPara(horaEnMexico(ahora))}</h1>
        <LineaFlecha className="max-w-64" />
      </header>

      <section aria-labelledby="titulo-accesos" className="flex flex-col gap-4">
        <h2 id="titulo-accesos" className="text-2xl font-bold">
          Accesos rápidos
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:max-w-4xl">
          <Link href="/cotizador" className={`${ACCESO} vidrio elevable`}>
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-hielo text-marino">
              <Calculator aria-hidden="true" className="size-6" />
            </span>
            <span className="flex flex-col">
              <span className="text-lg font-bold">Nueva cotización</span>
              <span className="text-hielo">Calcula una inversión con las tasas vigentes.</span>
            </span>
          </Link>
          <Link href="/pipeline?nuevo=1" className={`${ACCESO} vidrio elevable`}>
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-hielo text-marino">
              <UserPlus aria-hidden="true" className="size-6" />
            </span>
            <span className="flex flex-col">
              <span className="text-lg font-bold">Nuevo prospecto</span>
              <span className="text-hielo">Registra un prospecto en tu pipeline.</span>
            </span>
          </Link>
        </div>
      </section>

      <section aria-labelledby="titulo-resumen" className="flex flex-col gap-4">
        <h2 id="titulo-resumen" className="text-2xl font-bold">
          Resumen
        </h2>
        {"error" in lectura && (
          <Aviso role="alert" tono="error" titulo="No se pudo leer el resumen">
            {lectura.error}
          </Aviso>
        )}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <TarjetaMeta />
          <TarjetaPipelineEstatus datos={resumen === null ? undefined : { conteos: resumen.conteos }} />
          <TarjetaSeguimientos datos={resumen?.seguimientos} />
          {tarjetasPlan && <TarjetaProyeccionSemana datos={tarjetasPlan.proyeccion} />}
          {tarjetasPlan && <TarjetaPlanHoy datos={tarjetasPlan.plan} />}
          {/* Decisión 3 (15/12/2026): el externo no tiene Envío del viernes. */}
          {puedeVerEnvioViernes(usuario) && <TarjetaEnvioViernes datos={resumen?.envio} />}
          <TarjetaCarteraTotal />
          <TarjetaVencimientos datos={vencimientos.datos} dias={vencimientos.dias} error={vencimientos.error} />
          <TarjetaDocumentosPorVencer datos={documentos.datos} dias={documentos.dias} error={documentos.error} />
        </div>
      </section>

      {equipo && <SeccionEquipo datos={equipo} />}
    </div>
  );
}
