"use client";

import { useState, useTransition, type FormEvent } from "react";
import { crearFilaProyeccion, editarFilaProyeccion, type RespuestaProyeccion } from "../../app/(app)/plan-semanal/acciones";
import type { CampoProyeccion, EntradaFila } from "../../aplicacion/planSemanal/proyeccion";
import { Aviso } from "../ui/Aviso";
import { Boton } from "../ui/Boton";
import { Campo, Entrada } from "../ui/Campo";
import { Selector } from "../ui/Selector";
import { useEdicionProyeccion } from "./EdicionProyeccion";

/** Una fila guardada, en texto, para llenar el formulario al editarla. */
export interface FilaParaEditar extends EntradaFila {
  readonly id: string;
}

export interface PropsFormularioProyeccion {
  /** Prospectos activos del dueño (el inversionista solo se elige de aquí). */
  readonly prospectos: readonly { readonly id: string; readonly nombre: string }[];
  /** Opciones del % de cierre, de la semilla. */
  readonly opcionesCierre: readonly number[];
  readonly semana: { readonly lunes: string; readonly viernes: string };
  readonly filas: readonly FilaParaEditar[];
  /**
   * Solo cuando el superior edita la semana de alguien de su equipo (rebanada 4,
   * tramo 3): el id del ejecutivo, que se manda al crear la fila. En la propia
   * no se pasa y el formulario se comporta como antes.
   */
  readonly ejecutivoId?: string;
  /** Nombre del ejecutivo tal como llegó de la lectura del servidor; sin él, texto genérico. */
  readonly nombreDueno?: string;
}

/** Ayuda del inversionista y texto sin prospectos: de quién es el pipeline. */
function textosPipeline(ejecutivoId: string | undefined, nombreDueno: string | undefined) {
  if (ejecutivoId === undefined) {
    return {
      ayuda: "De los prospectos de tu pipeline.",
      sinProspectos: "No tienes prospectos activos en tu pipeline. Agrega uno en el Pipeline para proyectarlo aquí.",
    };
  }
  const nombre = nombreDueno?.trim();
  return nombre
    ? {
        ayuda: `De los prospectos del pipeline de ${nombre}.`,
        sinProspectos: `${nombre} no tiene prospectos activos en su pipeline. Agrega uno en el Pipeline para proyectarlo aquí.`,
      }
    : {
        ayuda: "De los prospectos del pipeline de este ejecutivo.",
        sinProspectos: "Este ejecutivo no tiene prospectos activos en su pipeline. Pídele que agregue uno en el Pipeline para proyectarlo aquí.",
      };
}

const VACIA: EntradaFila = { prospectoId: "", fecha: "", cantidad: "", cierre: "" };

/**
 * Agregar o editar una fila de la proyección (rebanada 1). Lo ve solo el dueño
 * de un borrador. Valida en el servidor; los errores se anuncian (role=alert)
 * y cada campo enlaza el suyo con aria-describedby.
 */
export function FormularioProyeccion(props: PropsFormularioProyeccion) {
  const { editando } = useEdicionProyeccion();
  const fila = editando === null ? undefined : props.filas.find((f) => f.id === editando);
  // Se vuelve a montar al cambiar de fila: los campos arrancan con sus valores.
  return <Formulario key={fila?.id ?? "nueva"} {...props} fila={fila} />;
}

function Formulario({
  prospectos,
  opcionesCierre,
  semana,
  fila,
  ejecutivoId,
  nombreDueno,
}: PropsFormularioProyeccion & { readonly fila: FilaParaEditar | undefined }) {
  const textos = textosPipeline(ejecutivoId, nombreDueno);
  const { editar } = useEdicionProyeccion();
  const [valores, setValores] = useState<EntradaFila>(
    fila ? { prospectoId: fila.prospectoId, fecha: fila.fecha, cantidad: fila.cantidad, cierre: fila.cierre } : VACIA,
  );
  const [respuesta, setRespuesta] = useState<Extract<RespuestaProyeccion, { ok: false }> | null>(null);
  const [pendiente, iniciar] = useTransition();
  const errores = respuesta?.errores ?? {};

  const cambiar = (campo: CampoProyeccion) => (e: { target: { value: string } }) =>
    setValores((v) => ({ ...v, [campo]: e.target.value }));

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    iniciar(async () => {
      // Editar no lleva ejecutivoId: el dueño sale de la fila. Crear lo lleva solo en la semana de alguien del equipo.
      const r = fila
        ? await editarFilaProyeccion(fila.id, valores)
        : ejecutivoId === undefined
          ? await crearFilaProyeccion(valores)
          : await crearFilaProyeccion(valores, ejecutivoId);
      if (r.ok) {
        setRespuesta(null);
        setValores(VACIA);
        editar(null);
      } else {
        setRespuesta(r);
      }
    });
  };

  const descrita = (campo: CampoProyeccion) => (errores[campo] ? `proyeccion-${campo}-error` : undefined);
  const mensajesCampo = Object.values(errores);
  // El prospecto de una fila que se edita puede ya no estar activo: se muestra igual.
  const sinProspectos = prospectos.length === 0 && !fila;

  return (
    <form
      onSubmit={enviar}
      noValidate
      className="vidrio flex flex-col gap-4 rounded-2xl p-5"
      aria-labelledby="titulo-formulario-proyeccion"
    >
      <h3 id="titulo-formulario-proyeccion" className="text-xl font-bold">
        {fila ? "Editar una fila" : "Agregar una fila"}
      </h3>
      {respuesta && (
        <Aviso role="alert" tono="error" titulo={respuesta.mensaje}>
          {mensajesCampo.length > 0 ? (
            <ul className="list-disc pl-5">
              {mensajesCampo.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : undefined}
        </Aviso>
      )}
      {sinProspectos ? (
        <p className="text-hielo">{textos.sinProspectos}</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Campo id="proyeccion-prospectoId" etiqueta="Inversionista" error={errores.prospectoId} ayuda={textos.ayuda}>
              <Selector
                id="proyeccion-prospectoId"
                value={valores.prospectoId}
                onChange={cambiar("prospectoId")}
                aria-invalid={errores.prospectoId ? true : undefined}
                aria-describedby={descrita("prospectoId") ?? "proyeccion-prospectoId-ayuda"}
              >
                <option value="">Elige un prospecto</option>
                {fila && !prospectos.some((p) => p.id === fila.prospectoId) && (
                  <option value={fila.prospectoId}>Prospecto actual (archivado)</option>
                )}
                {prospectos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </Selector>
            </Campo>
            <Campo id="proyeccion-fecha" etiqueta="Fecha" error={errores.fecha}>
              <Entrada
                id="proyeccion-fecha"
                type="date"
                min={semana.lunes}
                max={semana.viernes}
                value={valores.fecha}
                onChange={cambiar("fecha")}
                aria-invalid={errores.fecha ? true : undefined}
                aria-describedby={descrita("fecha")}
              />
            </Campo>
            <Campo id="proyeccion-cantidad" etiqueta="Cantidad" error={errores.cantidad}>
              <Entrada
                id="proyeccion-cantidad"
                inputMode="decimal"
                autoComplete="off"
                value={valores.cantidad}
                onChange={cambiar("cantidad")}
                aria-invalid={errores.cantidad ? true : undefined}
                aria-describedby={descrita("cantidad")}
              />
            </Campo>
            <Campo id="proyeccion-cierre" etiqueta="% de cierre" error={errores.cierre}>
              <Selector
                id="proyeccion-cierre"
                value={valores.cierre}
                onChange={cambiar("cierre")}
                aria-invalid={errores.cierre ? true : undefined}
                aria-describedby={descrita("cierre")}
              >
                <option value="">Elige</option>
                {opcionesCierre.map((o) => (
                  <option key={o} value={String(o)}>
                    {o}%
                  </option>
                ))}
              </Selector>
            </Campo>
          </div>
          <div className="flex flex-wrap gap-3">
            <Boton type="submit" cargando={pendiente}>
              {fila ? "Guardar cambios" : "Agregar a la proyección"}
            </Boton>
            {fila && (
              <Boton variante="fantasma" onClick={() => editar(null)}>
                Cancelar
              </Boton>
            )}
          </div>
        </>
      )}
    </form>
  );
}
