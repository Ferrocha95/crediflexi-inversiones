"use client";

import { Download } from "lucide-react";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { MENSAJES_BIBLIOTECA, TOPE_BYTES, type ErroresBiblioteca } from "../../../aplicacion/biblioteca/reglas";
import { TEXTOS_VERSIONES as T } from "../../../aplicacion/biblioteca/textosVersiones";
import type { ElementoPantalla } from "../../../aplicacion/biblioteca/vista";
import type { TextosBiblioteca } from "../../../aplicacion/textos";
import { MENSAJE_SESION_EXPIRADA } from "../../../componentes/acceso/textos";
import { Aviso } from "../../../componentes/ui/Aviso";
import { Boton } from "../../../componentes/ui/Boton";
import { Campo, CLASE_CONTROL, Entrada } from "../../../componentes/ui/Campo";
import { Casilla } from "../../../componentes/ui/Casilla";
import { Dialogo } from "../../../componentes/ui/Dialogo";
import { cambiarVencimiento, historialDeVersiones, type VersionHistorial } from "./acciones";

const ACEPTA = ".pdf,.png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.docx,.xlsx,.pptx,.txt,.csv";

/** "DD/MM/AAAA" (como llega en la insignia) a "AAAA-MM-DD" (como lo pide el campo de fecha). */
const aIso = (fecha: string | null | undefined) => (fecha ? fecha.split("/").reverse().join("-") : "");

/**
 * Nueva versión de un documento (solo Director regional y Gerente). Manda un
 * formulario multipart a POST /biblioteca/[id]/version, que revisa todo de
 * nuevo con los bytes reales. Pide decidir qué pasa con la fecha de
 * vencimiento del documento: se conserva o se cambia (decisión 6).
 */
export function DialogoVersion({
  elemento,
  textos,
  alCerrar,
  alSubir,
  alSesionExpirada,
}: {
  readonly elemento: ElementoPantalla | null;
  readonly textos: TextosBiblioteca;
  readonly alCerrar: () => void;
  readonly alSubir: (aviso?: string) => void;
  readonly alSesionExpirada: () => void;
}) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vigencia, setVigencia] = useState<"conservar" | "cambiar" | "">("");
  const [fecha, setFecha] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [errores, setErrores] = useState<ErroresBiblioteca>({});
  const [error, setError] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  function limpiar() {
    setArchivo(null);
    setVigencia("");
    setFecha("");
    setConfirmado(false);
    setErrores({});
    setError(null);
  }

  function cerrar() {
    if (subiendo) return;
    limpiar();
    alCerrar();
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (elemento === null) return;
    setError(null);
    const previos: ErroresBiblioteca = {};
    if (archivo === null) previos.archivo = MENSAJES_BIBLIOTECA.sinArchivo;
    else if (archivo.size > TOPE_BYTES) previos.archivo = MENSAJES_BIBLIOTECA.muyGrande;
    if (vigencia === "") previos.vigencia = MENSAJES_BIBLIOTECA.versionSinDecidirVigencia;
    if (!confirmado) previos.confirmacion = MENSAJES_BIBLIOTECA.sinConfirmacion;
    setErrores(previos);
    if (Object.keys(previos).length > 0 || archivo === null) return;

    const datos = new FormData();
    datos.set("archivo", archivo);
    datos.set("vigencia", vigencia);
    if (vigencia === "cambiar") datos.set("fecha", fecha);
    datos.set("confirmacion", "si");

    setSubiendo(true);
    try {
      const r = await fetch(`/biblioteca/${elemento.id}/version`, { method: "POST", body: datos });
      if (r.status === 401) {
        setError(MENSAJE_SESION_EXPIRADA);
        alSesionExpirada();
        return;
      }
      const cuerpo = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; aviso?: string; errores?: ErroresBiblioteca } | null;
      if (!r.ok || cuerpo === null || cuerpo.ok !== true) {
        setErrores(cuerpo?.errores ?? {});
        setError(cuerpo?.error ?? textos.fallaRed);
        return;
      }
      setSubiendo(false);
      limpiar();
      alSubir(cuerpo.aviso);
    } catch {
      setError(textos.fallaRed);
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <Dialogo
      abierto={elemento !== null}
      alCerrar={cerrar}
      titulo={T.tituloNuevaVersion}
      etiquetaCerrar={textos.cerrar}
      acciones={
        <>
          <Boton variante="secundario" onClick={cerrar} disabled={subiendo}>
            {textos.cancelar}
          </Boton>
          <Boton type="submit" form="form-version" cargando={subiendo}>
            {subiendo ? T.subiendoVersion : T.subirVersion}
          </Boton>
        </>
      }
    >
      <form id="form-version" onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <p className="text-blanco">
          <strong className="break-words">{elemento?.nombre}</strong>
          {elemento?.version != null && <span className="text-hielo"> · {elemento.version}</span>}
        </p>
        <p className="text-hielo">{T.introNuevaVersion}</p>
        <Aviso tono="advertencia" titulo={textos.tituloAvisoCuentas}>
          {textos.avisoCuentas}
        </Aviso>

        {error !== null && (
          <Aviso role="alert" tono="error" titulo={textos.tituloError}>
            {error}
          </Aviso>
        )}

        <Campo id="version-archivo" etiqueta={textos.campoArchivo} ayuda={textos.ayudaArchivo} error={errores.archivo}>
          <input
            id="version-archivo"
            type="file"
            accept={ACEPTA}
            aria-describedby={["version-archivo-ayuda", errores.archivo !== undefined ? "version-archivo-error" : null].filter(Boolean).join(" ")}
            aria-invalid={errores.archivo !== undefined || undefined}
            onChange={(e) => {
              setArchivo(e.target.files?.[0] ?? null);
              setErrores((v) => ({ ...v, archivo: undefined }));
            }}
            className={`${CLASE_CONTROL} cursor-pointer file:mr-3 file:rounded-lg file:border-0 file:bg-hielo file:px-3 file:py-1.5 file:font-bold file:text-marino`}
          />
        </Campo>

        <fieldset className="flex flex-col gap-2" aria-describedby={errores.vigencia !== undefined ? "version-vigencia-error" : "version-vigencia-actual"}>
          <legend className="mb-1 font-semibold text-hielo">{T.leyendaVigencia}</legend>
          <p id="version-vigencia-actual" className="text-sm text-hielo">
            {T.fechaActual(elemento?.vigencia?.fecha ?? null)}
          </p>
          {(["conservar", "cambiar"] as const).map((opcion) => (
            <label key={opcion} className="flex min-h-11 cursor-pointer items-center gap-3 text-blanco">
              <input
                type="radio"
                name="version-vigencia"
                value={opcion}
                checked={vigencia === opcion}
                onChange={() => {
                  setVigencia(opcion);
                  setErrores((v) => ({ ...v, vigencia: undefined }));
                }}
                className="size-5 accent-hielo"
              />
              {opcion === "conservar" ? T.conservarVigencia : T.cambiarVigencia}
            </label>
          ))}
          {errores.vigencia !== undefined && (
            <p id="version-vigencia-error" className="text-sm font-semibold text-error-texto">
              {errores.vigencia}
            </p>
          )}
        </fieldset>

        {vigencia === "cambiar" && (
          <Campo id="version-fecha" etiqueta={T.campoFecha} ayuda={T.ayudaFecha} error={errores.fecha}>
            <Entrada
              id="version-fecha"
              type="date"
              value={fecha}
              onChange={(e) => {
                setFecha(e.target.value);
                setErrores((v) => ({ ...v, fecha: undefined }));
              }}
              aria-describedby={["version-fecha-ayuda", errores.fecha !== undefined ? "version-fecha-error" : null].filter(Boolean).join(" ")}
              aria-invalid={errores.fecha !== undefined || undefined}
            />
          </Campo>
        )}

        <div className="flex flex-col gap-1">
          <Casilla
            etiqueta={textos.confirmacion}
            checked={confirmado}
            onChange={(e) => {
              setConfirmado(e.target.checked);
              setErrores((v) => ({ ...v, confirmacion: undefined }));
            }}
            aria-describedby={errores.confirmacion !== undefined ? "version-confirmacion-error" : undefined}
            aria-invalid={errores.confirmacion !== undefined || undefined}
            required
          />
          {errores.confirmacion !== undefined && (
            <p id="version-confirmacion-error" className="text-sm font-semibold text-error-texto">
              {errores.confirmacion}
            </p>
          )}
        </div>
      </form>
    </Dialogo>
  );
}

/**
 * Historial de versiones de un documento: lo ve quien ve el documento
 * (decisión 2). Cada versión se descarga por su número; la primera es la
 * vigente.
 */
export function DialogoHistorial({
  elemento,
  textos,
  alCerrar,
}: {
  readonly elemento: ElementoPantalla | null;
  readonly textos: TextosBiblioteca;
  readonly alCerrar: () => void;
}) {
  const [versiones, setVersiones] = useState<readonly VersionHistorial[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, iniciar] = useTransition();
  const id = elemento?.id ?? null;

  useEffect(() => {
    if (id === null) return;
    let vigente = true;
    iniciar(async () => {
      try {
        const r = await historialDeVersiones(id);
        if (!vigente) return;
        if (r.ok) setVersiones(r.versiones);
        else setError(r.mensaje);
      } catch {
        if (vigente) setError(textos.fallaRed);
      }
    });
    return () => {
      vigente = false;
      setVersiones(null);
      setError(null);
    };
  }, [id, textos.fallaRed]);

  return (
    <Dialogo abierto={elemento !== null} alCerrar={alCerrar} titulo={T.tituloHistorial(elemento?.nombre ?? "")} etiquetaCerrar={textos.cerrar}>
      {error !== null ? (
        <Aviso role="alert" tono="error" titulo={textos.tituloError}>
          {error}
        </Aviso>
      ) : versiones === null ? (
        <p role="status" className="text-hielo">
          {T.cargandoHistorial}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {versiones.map((v) => (
            <li key={v.numero} className="flex flex-wrap items-center justify-between gap-2 border-t border-hielo/10 pt-3 first:border-t-0 first:pt-0">
              <span className="flex min-w-0 flex-col">
                <span className="font-bold text-blanco">
                  v{v.numero}
                  {v.vigente && <span className="ml-2 rounded-full bg-hielo/10 px-2 py-0.5 text-xs font-semibold text-hielo">{T.vigente}</span>}
                </span>
                <span className="text-sm break-all text-hielo">
                  {v.nombreArchivo} · {v.tamano}
                </span>
                <span className="text-sm text-hielo-tenue">{T.subidaPor(v.subidoPor, v.fecha)}</span>
              </span>
              <a
                href={`/biblioteca/${elemento?.id}/version/${v.numero}/archivo`}
                aria-label={T.descargarVersion(v.numero)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-bold text-hielo hover:bg-hielo/10 focus-visible:bg-hielo/10"
              >
                <Download aria-hidden="true" className="size-4" />
                {textos.descargar}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Dialogo>
  );
}

/** Cambiar (o quitar) la fecha de vencimiento de un documento: Director y Gerente. Debe ser posterior a hoy. */
export function DialogoVencimiento({
  elemento,
  textos,
  alCerrar,
  alGuardar,
  alSesionExpirada,
}: {
  readonly elemento: ElementoPantalla | null;
  readonly textos: TextosBiblioteca;
  readonly alCerrar: () => void;
  readonly alGuardar: () => void;
  readonly alSesionExpirada: () => void;
}) {
  const [fecha, setFecha] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();
  const valor = fecha ?? aIso(elemento?.vigencia?.fecha);

  function cerrar() {
    if (ocupado) return;
    setFecha(null);
    setError(null);
    alCerrar();
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (elemento === null) return;
    setError(null);
    iniciar(async () => {
      try {
        const r = await cambiarVencimiento({ id: elemento.id, fecha: valor });
        if (r.ok) {
          setFecha(null);
          alGuardar();
          return;
        }
        if (r.mensaje === MENSAJE_SESION_EXPIRADA) alSesionExpirada();
        setError(r.mensaje);
      } catch {
        setError(textos.fallaRed);
      }
    });
  }

  return (
    <Dialogo
      abierto={elemento !== null}
      alCerrar={cerrar}
      titulo={T.tituloVencimiento}
      etiquetaCerrar={textos.cerrar}
      acciones={
        <>
          <Boton variante="secundario" onClick={cerrar} disabled={ocupado}>
            {textos.cancelar}
          </Boton>
          <Boton type="submit" form="form-vencimiento" cargando={ocupado}>
            {T.guardar}
          </Boton>
        </>
      }
    >
      <form id="form-vencimiento" onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <p className="text-blanco">
          <strong className="break-words">{elemento?.nombre}</strong>
        </p>
        {error !== null && (
          <Aviso role="alert" tono="error" titulo={textos.tituloError}>
            {error}
          </Aviso>
        )}
        <Campo id="vencimiento-fecha" etiqueta={T.campoFecha} ayuda={T.ayudaFecha}>
          <Entrada id="vencimiento-fecha" type="date" value={valor} onChange={(e) => setFecha(e.target.value)} aria-describedby="vencimiento-fecha-ayuda" />
        </Campo>
      </form>
    </Dialogo>
  );
}
