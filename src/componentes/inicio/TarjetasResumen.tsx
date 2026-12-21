import { CalendarClock, CalendarDays, Circle, CircleCheck, FileClock, Hourglass, Kanban, Send, Target, TrendingUp, TriangleAlert, Wallet } from "lucide-react";
import Link from "next/link";
import { Esqueleto } from "../ui/Esqueleto";
import { ESTATUS_PIPELINE, FONDO_ESTATUS, InsigniaEstatus, type EstatusPipeline } from "../ui/InsigniaEstatus";
import { NumeroAnimado } from "../ui/NumeroAnimado";
import type { EstadoTarjetaPlan, EstadoTarjetaProyeccion } from "../../aplicacion/inicio/tarjetasPlan";
import { Aviso } from "../ui/Aviso";
import { InsigniaVigencia, type Vigencia } from "../vistas/TarjetaDocumento";
import { AnilloAvance, AnilloVacio } from "./AnilloAvance";
import { TarjetaResumen } from "./TarjetaResumen";

/*
 * Tarjetas de resumen del inicio. Solo presentan: si no reciben `datos` se
 * muestran como "Próximamente", con una silueta sin datos. Ninguna calcula:
 * las cifras llegan ya formateadas.
 */

function Lineas({ n }: { readonly n: number }) {
  return (
    <div className="flex flex-col gap-2.5">
      {Array.from({ length: n }, (_, i) => (
        <Esqueleto key={i} quieto className={`h-4 ${i % 2 === 0 ? "w-full" : "w-4/5"}`} />
      ))}
    </div>
  );
}

// Meta del mes ---------------------------------------------------------------

export interface DatosMeta {
  /** De 0 a 1, solo para dibujar el anillo. */
  readonly fraccion: number;
  readonly porcentaje: string;
  readonly logrado: string;
  readonly meta: string;
}

export function TarjetaMeta({ datos }: { readonly datos?: DatosMeta }) {
  return (
    <TarjetaResumen
      titulo="Meta del mes"
      Icono={Target}
      modulo="Se activa con el módulo de Metas."
      proximamente={datos === undefined}
      esqueleto={
        <div className="flex items-center gap-5">
          <AnilloVacio />
          <div className="flex-1"><Lineas n={2} /></div>
        </div>
      }
    >
      {datos !== undefined && (
        <div className="flex items-center gap-5">
          <AnilloAvance fraccion={datos.fraccion} etiqueta={datos.porcentaje} descripcion={`${datos.porcentaje} de avance de la meta del mes`} />
          <dl className="flex flex-col gap-1">
            <dt className="text-sm font-semibold text-hielo-tenue">Captado</dt>
            <dd className="text-lg font-extrabold"><NumeroAnimado valor={datos.logrado} /></dd>
            <dt className="mt-1 text-sm font-semibold text-hielo-tenue">Meta</dt>
            <dd className="font-bold">{datos.meta}</dd>
          </dl>
        </div>
      )}
    </TarjetaResumen>
  );
}

// Pipeline por estatus -------------------------------------------------------

export interface DatosPipelineEstatus {
  /** Número de prospectos por estatus (conteos, no dinero). */
  readonly conteos: Readonly<Record<EstatusPipeline, number>>;
}

export function TarjetaPipelineEstatus({ datos }: { readonly datos?: DatosPipelineEstatus }) {
  return (
    <TarjetaResumen
      titulo="Pipeline por estatus"
      Icono={Kanban}
      modulo="Se activa con el módulo de Pipeline."
      proximamente={datos === undefined}
      esqueleto={
        <div className="flex flex-col gap-4">
          <Esqueleto quieto className="h-3 w-full rounded-full" />
          <Lineas n={3} />
        </div>
      }
    >
      {datos !== undefined && (
        <div className="flex flex-col gap-4">
          <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-hielo/10">
            {ESTATUS_PIPELINE.map((e) => (
              <span key={e} className={FONDO_ESTATUS[e]} style={{ flexGrow: datos.conteos[e] }} />
            ))}
          </div>
          <ul className="flex flex-col gap-2">
            {ESTATUS_PIPELINE.map((e) => (
              <li key={e} className="flex items-center justify-between gap-3">
                <InsigniaEstatus estatus={e} />
                <span className="text-lg font-extrabold">{datos.conteos[e]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </TarjetaResumen>
  );
}

// Seguimientos de hoy --------------------------------------------------------

export interface DatosSeguimientos {
  readonly filas: readonly { readonly id: string; readonly nombre: string; readonly estatus: EstatusPipeline; readonly nota: string }[];
  /** Seguimientos propios vencidos (INTERESADO o INTERMITENTE), ya contados. */
  readonly vencidos: number;
}

/** "Seguimientos de hoy (N) · M vencidos"; sin la parte de vencidos si M = 0. Sin datos, solo el nombre. */
function tituloSeguimientos(datos: DatosSeguimientos | undefined): string {
  if (datos === undefined) return "Seguimientos de hoy";
  const base = `Seguimientos de hoy (${datos.filas.length})`;
  if (datos.vencidos === 0) return base;
  return `${base} · ${datos.vencidos} ${datos.vencidos === 1 ? "vencido" : "vencidos"}`;
}

export function TarjetaSeguimientos({ datos }: { readonly datos?: DatosSeguimientos }) {
  return (
    <TarjetaResumen
      titulo={tituloSeguimientos(datos)}
      Icono={CalendarClock}
      modulo="Se activa con el módulo de Pipeline."
      proximamente={datos === undefined}
      esqueleto={<Lineas n={3} />}
    >
      {datos !== undefined &&
        (datos.filas.length === 0 ? (
          <p className="text-hielo">No hay seguimientos para hoy.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {datos.filas.map((f) => (
              <li key={f.id} className="flex flex-col gap-1 border-t border-hielo/10 pt-3 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">{f.nombre}</span>
                  <InsigniaEstatus estatus={f.estatus} />
                </div>
                <span className="text-sm text-hielo">{f.nota}</span>
              </li>
            ))}
          </ul>
        ))}
    </TarjetaResumen>
  );
}

// Proyección de la semana ----------------------------------------------------

export interface DatosProyeccionSemana {
  /** Suma simple de las cantidades, ya calculada (como el total del Excel). */
  readonly total: string;
  /** Por ejemplo "4 inversionistas". */
  readonly detalle: string;
  /** Por ejemplo "Del 5 al 9 de octubre". */
  readonly semana: string;
}

/** Datos de ejemplo (/diseno) o el estado que arma estadoTarjetaProyeccion (rebanada 5). */
export type EntradaProyeccionSemana = DatosProyeccionSemana | EstadoTarjetaProyeccion;

export function TarjetaProyeccionSemana({ datos }: { readonly datos?: EntradaProyeccionSemana }) {
  return (
    <TarjetaResumen
      titulo="Proyección de la semana"
      Icono={TrendingUp}
      modulo="Se activa con el módulo de Proyección."
      proximamente={datos === undefined}
      esqueleto={
        <div className="flex flex-col gap-3">
          <Esqueleto quieto className="h-10 w-2/3" />
          <Lineas n={1} />
        </div>
      }
    >
      {datos !== undefined && <ContenidoProyeccion datos={datos} />}
    </TarjetaResumen>
  );
}

function ContenidoProyeccion({ datos }: { readonly datos: EntradaProyeccionSemana }) {
  if ("estado" in datos) {
    if (datos.estado === "error") {
      return (
        <Aviso role="alert" tono="error" titulo="No se pudo leer la proyección de la semana">
          {datos.mensaje}
        </Aviso>
      );
    }
    if (datos.estado === "sin_datos") {
      return (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-hielo-tenue">{datos.semana}</p>
          <p className="text-hielo">Sin datos: no hay una proyección enviada para esta semana.</p>
        </div>
      );
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-semibold text-hielo-tenue">{datos.semana}</p>
      <p className="text-3xl font-extrabold text-verde"><NumeroAnimado valor={datos.total} /></p>
      <p className="text-sm text-hielo">{datos.detalle}</p>
      {"desglose" in datos && (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {datos.desglose.map((l, i) => (
            <li key={i} className="flex justify-between gap-3">
              <span className="min-w-0">{l.inversionista}</span>
              <span className="font-semibold">{l.cantidad}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Plan de hoy ----------------------------------------------------------------

export interface DatosPlanHoy {
  /** «¿Dónde?» y «Qué» como los guarda la base (rebanada 5, P5), o los de /diseno. */
  readonly bloques: readonly { readonly hora: string; readonly donde: string; readonly que: string }[];
}

/** Datos de ejemplo (/diseno) o el estado que arma estadoTarjetaPlan (rebanada 5). */
export type EntradaPlanHoy = DatosPlanHoy | EstadoTarjetaPlan;

export function TarjetaPlanHoy({ datos }: { readonly datos?: EntradaPlanHoy }) {
  return (
    <TarjetaResumen
      titulo="Plan de hoy"
      Icono={CalendarDays}
      modulo="Se activa con el módulo de Plan semanal."
      proximamente={datos === undefined}
      esqueleto={<Lineas n={4} />}
    >
      {datos !== undefined && <ContenidoPlanHoy datos={datos} />}
    </TarjetaResumen>
  );
}

function ContenidoPlanHoy({ datos }: { readonly datos: EntradaPlanHoy }) {
  if ("estado" in datos) {
    if (datos.estado === "error") {
      return (
        <Aviso role="alert" tono="error" titulo="No se pudo leer el plan de hoy">
          {datos.mensaje}
        </Aviso>
      );
    }
    if (datos.estado === "sin_plan_enviado") return <p className="text-hielo">No hay plan enviado para esta semana.</p>;
    if (datos.estado === "sin_bloques_hoy") return <p className="text-hielo">No hay actividades planeadas para hoy.</p>;
  }
  return datos.bloques.length === 0 ? (
    <p className="text-hielo">No hay actividades planeadas para hoy.</p>
  ) : (
    <ol className="flex flex-col gap-2">
      {datos.bloques.map((b) => (
        <li key={b.hora} className="grid grid-cols-[3.5rem_5.5rem_1fr] items-center gap-3">
          <span className="font-bold text-hielo">{b.hora}</span>
          <span className="justify-self-start rounded-md bg-hielo/15 px-2 py-0.5 text-sm font-semibold">{b.donde}</span>
          <span className="min-w-0">{b.que}</span>
        </li>
      ))}
    </ol>
  );
}

// Envío del viernes ----------------------------------------------------------

/**
 * Estado de cada archivo, con el mismo significado que en /pipeline/envio: el
 * pipeline solo está "listo" o "con_avisos"; "pendiente" es un módulo sin
 * construir (plan y proyección).
 */
export type EstadoArchivoEnvio = "listo" | "con_avisos" | "pendiente";

const ESTADO_ENVIO: Record<EstadoArchivoEnvio, string> = { listo: "Listo", con_avisos: "Con avisos", pendiente: "Pendiente" };

export interface DatosEnvioViernes {
  /** Por ejemplo "Viernes 9 de octubre". */
  readonly fecha: string;
  readonly archivos: readonly { readonly nombre: string; readonly estado: EstadoArchivoEnvio }[];
}

export function TarjetaEnvioViernes({ datos }: { readonly datos?: DatosEnvioViernes }) {
  return (
    <TarjetaResumen
      titulo="Envío del viernes"
      Icono={Send}
      modulo="Se activa cuando estén los módulos de Pipeline, Plan semanal y Proyección."
      proximamente={datos === undefined}
      esqueleto={<Lineas n={2} />}
    >
      {datos !== undefined && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-hielo-tenue">{datos.fecha}</p>
          <ul className="flex flex-col gap-2">
            {datos.archivos.map((a) => (
              <li key={a.nombre} className="flex items-start gap-2.5">
                {a.estado === "listo" ? (
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-verde-texto" />
                ) : a.estado === "con_avisos" ? (
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-amarillo" />
                ) : (
                  <Circle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-hielo-tenue" />
                )}
                <span className="min-w-0 break-all">
                  {a.nombre}
                  <span className="block text-sm text-hielo">{ESTADO_ENVIO[a.estado]}</span>
                </span>
              </li>
            ))}
          </ul>
          <Link
            href="/pipeline/envio"
            className="inline-flex min-h-11 w-fit items-center font-semibold text-hielo underline underline-offset-4 hover:text-blanco"
          >
            Revisar y descargar
          </Link>
        </div>
      )}
    </TarjetaResumen>
  );
}

// Cartera total --------------------------------------------------------------

export interface DatosCarteraTotal {
  /** Suma de la cartera, ya calculada y formateada. */
  readonly total: string;
  /** Por ejemplo "12 clientes con inversión vigente". */
  readonly detalle: string;
}

export function TarjetaCarteraTotal({ datos }: { readonly datos?: DatosCarteraTotal }) {
  return (
    <TarjetaResumen
      titulo="Cartera total"
      Icono={Wallet}
      modulo="Se activa con el módulo de Cartera."
      proximamente={datos === undefined}
      esqueleto={
        <div className="flex flex-col gap-3">
          <Esqueleto quieto className="h-10 w-3/4" />
          <Lineas n={1} />
        </div>
      }
    >
      {datos !== undefined && (
        <div className="flex flex-col gap-1">
          <p className="text-3xl font-extrabold"><NumeroAnimado valor={datos.total} /></p>
          <p className="text-sm text-hielo">{datos.detalle}</p>
        </div>
      )}
    </TarjetaResumen>
  );
}

// Vencimientos de los próximos 30 días ----------------------------------------

export interface DatosVencimientos {
  readonly filas: readonly {
    readonly id: string;
    /** Para enlazar a /clientes/[id]. */
    readonly clienteId?: string;
    readonly nombre: string;
    readonly monto: string;
    readonly fecha: string;
    /** Solo para el gerente y el director: el ejecutivo dueño del cliente. */
    readonly ejecutivo?: string;
  }[];
}

/**
 * Vencimientos de cartera propia (tramo 5b). `dias` es el primer corte del
 * parámetro cartera.cortes_vencimiento_dias: ningún número fijo aquí. Con
 * `error`, el mensaje fijo de la app en lugar de las filas.
 */
export function TarjetaVencimientos({ datos, dias, error }: { readonly datos?: DatosVencimientos; readonly dias?: number; readonly error?: string }) {
  const periodo = dias === undefined ? "próximos" : `de los próximos ${dias} días`;
  return (
    <TarjetaResumen
      titulo={`Vencimientos ${periodo}`}
      Icono={Hourglass}
      modulo="Se activa con el módulo de Cartera."
      proximamente={datos === undefined && error === undefined}
      esqueleto={<Lineas n={3} />}
    >
      {error !== undefined ? (
        <p role="alert" className="text-hielo">
          {error}
        </p>
      ) : (
        datos !== undefined &&
        (datos.filas.length === 0 ? (
          <p className="text-hielo">{dias === undefined ? "No hay vencimientos próximos." : `No hay vencimientos en los próximos ${dias} días.`}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {datos.filas.map((f) => (
              <li key={f.id} className="flex items-baseline justify-between gap-3 border-t border-hielo/10 pt-3 first:border-t-0 first:pt-0">
                <span className="flex min-w-0 flex-col">
                  {f.clienteId === undefined ? (
                    <span className="font-bold">{f.nombre}</span>
                  ) : (
                    <Link href={`/clientes/${f.clienteId}`} className="font-bold underline-offset-4 hover:underline">
                      {f.nombre}
                    </Link>
                  )}
                  {f.ejecutivo !== undefined && <span className="text-sm text-hielo">{f.ejecutivo}</span>}
                  <span className="text-sm text-hielo">Vence el {f.fecha}</span>
                </span>
                <span className="font-extrabold whitespace-nowrap">{f.monto}</span>
              </li>
            ))}
          </ul>
        ))
      )}
    </TarjetaResumen>
  );
}

// Documentos por vencer ------------------------------------------------------

export interface DatosDocumentosPorVencer {
  readonly filas: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly vigencia: Vigencia;
    readonly fecha: string;
    /** Enlace al documento en la Biblioteca; sin él, el nombre va sin enlace. */
    readonly href?: string;
  }[];
}

/**
 * Biblioteca, vigencias: los días son el primer corte del parámetro de
 * Biblioteca y llegan por la prop; con error, el mensaje fijo de la app.
 */
export function TarjetaDocumentosPorVencer({ datos, dias, error }: { readonly datos?: DatosDocumentosPorVencer; readonly dias?: number; readonly error?: string }) {
  return (
    <TarjetaResumen
      titulo={dias === undefined ? "Documentos por vencer" : `Documentos por vencer en los próximos ${dias} días`}
      Icono={FileClock}
      modulo="Se activa con el módulo de Biblioteca."
      proximamente={datos === undefined && error === undefined}
      esqueleto={<Lineas n={3} />}
    >
      {error !== undefined ? (
        <p role="alert" className="text-hielo">
          {error}
        </p>
      ) : (
        datos !== undefined &&
        (datos.filas.length === 0 ? (
          <p className="text-hielo">{dias === undefined ? "No hay documentos por vencer." : `No hay documentos por vencer en los próximos ${dias} días.`}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {datos.filas.map((f) => (
              <li key={f.id} className="flex flex-col gap-1 border-t border-hielo/10 pt-3 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {f.href === undefined ? (
                    <span className="font-bold">{f.nombre}</span>
                  ) : (
                    <Link href={f.href} className="font-bold underline-offset-4 hover:underline">
                      {f.nombre}
                    </Link>
                  )}
                  <InsigniaVigencia vigencia={f.vigencia} />
                </div>
                <span className="text-sm text-hielo">{f.fecha}</span>
              </li>
            ))}
          </ul>
        ))
      )}
    </TarjetaResumen>
  );
}
