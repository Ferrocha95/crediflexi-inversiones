"use client";

import { Download, Send } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { EstadoEnvioPlanYProyeccion } from "../../../../aplicacion/envio/planYProyeccion";
import { AvisoSesionExpirada } from "../../../../componentes/acceso/AvisoSesionExpirada";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { Boton } from "../../../../componentes/ui/Boton";
import { enviarPlanYProyeccion } from "../../plan-semanal/acciones";
import { descargarExcel } from "../descargarExcel";
import { TEXTOS_ENVIO as T } from "./textosPantalla";

export interface PropsTarjetaPlanProyeccion {
  /** Semana del plan (la siguiente a la del envío). */
  readonly semana: { readonly lunes: string; readonly texto: string };
  readonly nombreArchivo: string;
  readonly estado: EstadoEnvioPlanYProyeccion;
  /** Última versión de cada uno, o null si no hay. */
  readonly plan: { readonly numero: number; readonly estado: "borrador" | "enviada"; readonly bloques: number } | null;
  readonly proyeccion: { readonly numero: number; readonly estado: "borrador" | "enviada"; readonly filas: number } | null;
  /** El usuario es el ejecutivo dueño: solo él envía (gerente y director solo ven, pregunta 3). */
  readonly propio: boolean;
  readonly ejecutivoId: string | null;
  /** Meta mensual y captado del mes, ya con formato, del archivo de ejemplo; null si no se pudieron leer. */
  readonly ejemplo: { readonly meta: string; readonly captado: string } | null;
}

type Resultado = { readonly tono: "exito" | "error"; readonly texto: string } | null;

const cuenta = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Plan y proyección de la semana del plan en el Envío del viernes (rebanada 3).
 * Un solo botón envía lo que siga en borrador, con confirmación, porque una
 * versión enviada queda congelada (pregunta 1). «Descargar» se activa cuando
 * los dos tienen una versión enviada y baja la última enviada (pregunta 2).
 */
export function TarjetaPlanProyeccion({ semana, nombreArchivo, estado, plan, proyeccion, propio, ejecutivoId, ejemplo }: PropsTarjetaPlanProyeccion) {
  const [confirmando, setConfirmando] = useState(false);
  const [resultado, setResultado] = useState<Resultado>(null);
  const [sesionExpirada, setSesionExpirada] = useState(false);
  const [enviando, iniciarEnvio] = useTransition();
  const [descargando, iniciarDescarga] = useTransition();

  const lineaPlan =
    plan === null
      ? T.planSinVersion
      : `Plan: versión ${plan.numero}, ${plan.estado === "enviada" ? "enviada" : "borrador"}, ${cuenta(plan.bloques, "bloque", "bloques")}.`;
  const lineaProyeccion =
    proyeccion === null
      ? T.proyeccionSinVersion
      : `Proyección: versión ${proyeccion.numero}, ${proyeccion.estado === "enviada" ? "enviada" : "borrador"}, ${cuenta(proyeccion.filas, "fila", "filas")}.`;

  function enviar() {
    iniciarEnvio(async () => {
      setResultado(null);
      const r = await enviarPlanYProyeccion(estado.porEnviar);
      setConfirmando(false);
      if (r.ok) {
        setResultado({ tono: "exito", texto: T.envioListo });
        return;
      }
      const parcial = r.enviados.includes("proyeccion") ? ` ${T.proyeccionQuedoEnviada}` : "";
      setResultado({ tono: "error", texto: `${r.mensaje}${parcial}` });
    });
  }

  function descargar() {
    iniciarDescarga(async () => {
      const consulta = new URLSearchParams();
      if (ejecutivoId !== null) consulta.set("ejecutivo", ejecutivoId);
      const r = await descargarExcel("/plan-semanal/excel", consulta, nombreArchivo);
      if (r.ok) return;
      if (r.sesionExpirada) setSesionExpirada(true);
      else setResultado({ tono: "error", texto: r.mensaje });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {sesionExpirada && <AvisoSesionExpirada siguiente="/pipeline/envio" />}
      <h3 className="text-xl font-bold">{T.tituloPlan}</h3>
      <p className="font-bold break-all">{nombreArchivo}</p>
      <p className="text-hielo">{T.semanaPlan(semana.texto)}</p>
      <ul className="flex flex-col gap-1">
        <li>{lineaPlan}</li>
        <li>{lineaProyeccion}</li>
      </ul>

      {estado.bloqueos.length > 0 && (
        <Aviso tono="advertencia" titulo={T.tituloBloqueos}>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {estado.bloqueos.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <Link href="/plan-semanal" className="mt-2 inline-block font-semibold underline underline-offset-4">
            {T.irAPlanSemanal}
          </Link>
        </Aviso>
      )}
      {estado.avisos.map((a) => (
        <Aviso key={a} tono="info" titulo={a} />
      ))}

      <div className="flex flex-wrap gap-3">
        {propio && estado.puedeEnviar && !confirmando && (
          <Boton onClick={() => setConfirmando(true)} icono={<Send aria-hidden="true" className="size-5" />}>
            {T.enviar}
          </Boton>
        )}
        <Boton
          variante="secundario"
          onClick={descargar}
          cargando={descargando}
          disabled={!estado.puedeDescargar}
          aria-describedby={estado.puedeDescargar ? undefined : "plan-descarga-ayuda"}
          icono={<Download aria-hidden="true" className="size-5" />}
        >
          {T.descargarPlan}
        </Boton>
      </div>
      {!estado.puedeDescargar && (
        <p id="plan-descarga-ayuda" className="text-sm text-hielo">
          {T.descargaCuandoEnviado}
        </p>
      )}

      {confirmando && (
        <div role="alertdialog" aria-labelledby="pregunta-enviar-plan" className="flex flex-col gap-3 rounded-xl border border-amarillo/70 p-4">
          <p id="pregunta-enviar-plan" className="font-semibold">
            {T.confirmarEnvio}
          </p>
          <div className="flex flex-wrap gap-3">
            <Boton cargando={enviando} onClick={enviar}>
              {T.siEnviar}
            </Boton>
            <Boton variante="fantasma" disabled={enviando} onClick={() => setConfirmando(false)}>
              {T.cancelar}
            </Boton>
          </div>
        </div>
      )}
      {resultado !== null && <Aviso role={resultado.tono === "error" ? "alert" : "status"} tono={resultado.tono} titulo={resultado.texto} />}

      {ejemplo === null ? (
        <p className="text-sm text-hielo">{T.sinMeta}</p>
      ) : (
        <Aviso tono="info" titulo={T.tituloEjemplo}>
          {T.metaYCaptado(ejemplo.meta, ejemplo.captado)}
        </Aviso>
      )}
    </div>
  );
}
