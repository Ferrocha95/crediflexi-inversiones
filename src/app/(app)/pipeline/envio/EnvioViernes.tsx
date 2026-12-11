"use client";

import { ArrowLeft, CircleCheck, Clock, Download, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { RevisionEnvio } from "../../../../aplicacion/envio/revision";
import type { ArchivoConEstado, EstadoArchivo } from "../../../../aplicacion/envio/vista";
import { AvisoSesionExpirada } from "../../../../componentes/acceso/AvisoSesionExpirada";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { Boton } from "../../../../componentes/ui/Boton";
import { Campo } from "../../../../componentes/ui/Campo";
import { InsigniaTono, type Tono } from "../../../../componentes/ui/InsigniaTono";
import { useNotificar } from "../../../../componentes/ui/Notificaciones";
import { Selector } from "../../../../componentes/ui/Selector";
import { TarjetaVidrio } from "../../../../componentes/ui/TarjetaVidrio";
import { descargarExcelPipeline } from "../descargarExcel";
import { TarjetaPlanProyeccion, type PropsTarjetaPlanProyeccion } from "./TarjetaPlanProyeccion";
import { TEXTOS_ENVIO as T } from "./textosPantalla";

export interface PropsEnvioViernes {
  /** "Viernes 13 de noviembre de 2026" */
  readonly fecha: string;
  readonly semana: { readonly lunes: string; readonly texto: string };
  readonly archivos: readonly ArchivoConEstado[];
  /** null si todavía no hay ejecutivo elegido. */
  readonly revision: RevisionEnvio | null;
  readonly superior: boolean;
  readonly ejecutivos: readonly { readonly id: string; readonly nombre: string }[];
  readonly ejecutivoElegido: string | null;
  readonly error: string | null;
  /** Plan y proyección de la semana del plan del ejecutivo elegido; null si no hay ejecutivo elegido. */
  readonly planProyeccion: PropsTarjetaPlanProyeccion | null;
}

const TONO: Record<EstadoArchivo, Tono> = { listo: "positivo", con_avisos: "atencion", pendiente: "neutro" };
/** La insignia no hace salto de línea: lleva la palabra corta y el detalle va debajo, como texto. */
const ETIQUETA: Record<EstadoArchivo, string> = { listo: "Listo", con_avisos: "Con avisos", pendiente: "Pendiente" };
const ICONO = { listo: CircleCheck, con_avisos: TriangleAlert, pendiente: Clock } as const;

export function EnvioViernes({ fecha, semana, archivos, revision, superior, ejecutivos, ejecutivoElegido, error, planProyeccion }: PropsEnvioViernes) {
  const router = useRouter();
  const notificar = useNotificar();
  const [sesionExpirada, setSesionExpirada] = useState(false);
  const [descargando, iniciarDescarga] = useTransition();

  function descargar() {
    if (ejecutivoElegido === null) return;
    iniciarDescarga(async () => {
      const consulta = new URLSearchParams({ semana: semana.lunes });
      if (superior) consulta.set("ejecutivo", ejecutivoElegido);
      const r = await descargarExcelPipeline(consulta);
      if (r.ok) return;
      if (r.sesionExpirada) setSesionExpirada(true);
      else notificar({ tono: "error", titulo: T.descargaFalla, texto: r.mensaje });
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {sesionExpirada && <AvisoSesionExpirada siguiente="/pipeline/envio" />}

      <header className="flex flex-col gap-2">
        <Link href="/pipeline" className="inline-flex w-fit items-center gap-1.5 font-semibold text-hielo underline-offset-4 hover:underline">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {T.volverPipeline}
        </Link>
        <h1 className="text-4xl font-extrabold tracking-tight">{T.tituloPagina}</h1>
        <p className="text-xl font-bold">{fecha}</p>
        <p className="text-hielo">{T.semana(semana.texto)}</p>
        <p className="max-w-prose text-lg text-hielo">{T.intro}</p>
      </header>

      {superior && (
        <Campo id="envio-ejecutivo" etiqueta={T.ejecutivo} ayuda={T.ayudaEjecutivo} className="w-full sm:w-80">
          <Selector
            id="envio-ejecutivo"
            value={ejecutivoElegido ?? ""}
            aria-describedby="envio-ejecutivo-ayuda"
            onChange={(e) => router.push(e.target.value === "" ? "/pipeline/envio" : `/pipeline/envio?ejecutivo=${encodeURIComponent(e.target.value)}`)}
          >
            <option value="">{T.eligeEjecutivo}</option>
            {ejecutivos.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre}
              </option>
            ))}
          </Selector>
        </Campo>
      )}

      {error !== null && (
        <Aviso role="alert" tono="error" titulo={T.tituloError}>
          {error}
        </Aviso>
      )}

      <TarjetaVidrio como="section" aria-labelledby="titulo-archivos" className="flex flex-col gap-4 p-5">
        <h2 id="titulo-archivos" className="text-2xl font-bold">
          {T.tituloArchivos}
        </h2>
        <ul className="flex flex-col gap-4">
          {archivos.map((a) => (
            <li key={a.clave} className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex min-w-0 flex-col items-start gap-1.5">
                <span className="font-bold break-all">{a.nombre}</span>
                <InsigniaTono etiqueta={ETIQUETA[a.estado]} tono={TONO[a.estado]} Icono={ICONO[a.estado]} />
                {a.estado !== "listo" && !(a.clave === "plan_y_proyeccion" && planProyeccion !== null) && (
                  <span className="text-sm text-hielo">{a.texto}</span>
                )}
              </span>
              {a.clave === "pipeline" && (
                <Boton
                  variante="secundario"
                  onClick={descargar}
                  cargando={descargando}
                  disabled={ejecutivoElegido === null}
                  icono={<Download aria-hidden="true" className="size-5" />}
                >
                  {T.descargar}
                </Boton>
              )}
              {a.clave === "plan_y_proyeccion" && planProyeccion !== null && (
                <div className="w-full">
                  <TarjetaPlanProyeccion {...planProyeccion} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </TarjetaVidrio>

      <TarjetaVidrio como="section" aria-labelledby="titulo-revision" className="flex flex-col gap-4 p-5">
        <h2 id="titulo-revision" className="text-2xl font-bold">
          {T.tituloRevision}
        </h2>
        {revision === null ? (
          <p className="text-hielo">{T.revisionSinEjecutivo}</p>
        ) : revision.listo ? (
          <p>{T.revisionListo(revision.total)}</p>
        ) : (
          <>
            <p>{T.revisionConAvisos(revision.conAvisos.length, revision.total)}</p>
            <ul className="flex flex-col gap-3">
              {revision.conAvisos.map((c) => (
                <li key={c.id} className="flex flex-col gap-1">
                  <span className="font-bold">{c.nombre}</span>
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-hielo">
                    {c.avisos.map((aviso) => (
                      <li key={aviso}>{aviso}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </>
        )}
      </TarjetaVidrio>
    </div>
  );
}
