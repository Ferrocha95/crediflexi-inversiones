"use client";

import { useState, useTransition } from "react";
import { copiarSemanaAnterior, crearVersionNuevaPlan } from "../../app/(app)/plan-semanal/acciones";
import { Aviso } from "../ui/Aviso";
import { Boton } from "../ui/Boton";

type Estado = { readonly tono: "exito" | "error"; readonly texto: string } | null;

/**
 * Pregunta antes de reemplazar el borrador de alguien del equipo: dice de quién
 * es el plan, con el nombre que llegó de la lectura del servidor; sin nombre,
 * «este ejecutivo». En el propio se usa la pregunta del servidor, sin cambio.
 */
function preguntaReemplazoDe(nombreDueno: string | undefined): string {
  const nombre = nombreDueno?.trim();
  return `El borrador de ${nombre ? nombre : "este ejecutivo"} ya tiene bloques: copiar la semana anterior los reemplaza. Confirma para seguir.`;
}

/**
 * «Copiar la semana anterior» (rebanada 2). Si el borrador ya tiene bloques, el
 * servidor pide confirmación antes de reemplazarlos: se muestra la pregunta con
 * «Sí, reemplazar» y «Cancelar».
 */
export function BotonCopiarSemana({
  ejecutivoId,
  nombreDueno,
}: {
  /**
   * Solo cuando el superior edita el plan de alguien de su equipo (rebanada 4,
   * tramo 3). En el propio no se pasa y no se manda nada, como antes.
   */
  readonly ejecutivoId?: string;
  /** Nombre del ejecutivo tal como llegó de la lectura del servidor; solo con ejecutivoId. */
  readonly nombreDueno?: string;
} = {}) {
  const [pendiente, iniciar] = useTransition();
  const [pregunta, setPregunta] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>(null);

  const copiar = (confirmado: boolean) =>
    iniciar(async () => {
      setEstado(null);
      const r =
        ejecutivoId === undefined ? await copiarSemanaAnterior(confirmado) : await copiarSemanaAnterior(confirmado, ejecutivoId);
      if (r.ok) {
        setPregunta(null);
        const omitidos = r.omitidos ?? 0;
        setEstado({
          tono: "exito",
          texto:
            omitidos > 0
              ? `Se copió la semana anterior. ${omitidos === 1 ? "Un bloque no se copió" : `${omitidos} bloques no se copiaron`} porque su opción u hora ya no existe.`
              : "Se copió la semana anterior.",
        });
      } else if (r.confirmar) {
        setPregunta(ejecutivoId === undefined ? r.mensaje : preguntaReemplazoDe(nombreDueno));
      } else {
        setPregunta(null);
        setEstado({ tono: "error", texto: r.mensaje });
      }
    });

  return (
    <div className="flex flex-col gap-3">
      {pregunta === null ? (
        <Boton variante="secundario" className="self-start" cargando={pendiente} onClick={() => copiar(false)}>
          Copiar la semana anterior
        </Boton>
      ) : (
        <div role="alertdialog" aria-labelledby="pregunta-copiar" className="flex flex-col gap-3 rounded-xl border border-amarillo/70 p-4">
          <p id="pregunta-copiar" className="font-semibold">
            {pregunta}
          </p>
          <div className="flex flex-wrap gap-3">
            <Boton cargando={pendiente} onClick={() => copiar(true)}>
              Sí, reemplazar
            </Boton>
            <Boton variante="fantasma" disabled={pendiente} onClick={() => setPregunta(null)}>
              Cancelar
            </Boton>
          </div>
        </div>
      )}
      {estado !== null && <Aviso role={estado.tono === "error" ? "alert" : "status"} tono={estado.tono} titulo={estado.texto} />}
    </div>
  );
}

/** La última versión del plan ya se envió: para cambiarla se crea la siguiente, con sus bloques copiados. */
export function BotonVersionNuevaPlan({
  ejecutivoId,
}: {
  /** Solo en el plan de alguien del equipo (rebanada 4, tramo 3); en el propio no se pasa. */
  readonly ejecutivoId?: string;
} = {}) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <Boton
        className="self-start"
        cargando={pendiente}
        onClick={() =>
          iniciar(async () => {
            setError(null);
            const r = ejecutivoId === undefined ? await crearVersionNuevaPlan() : await crearVersionNuevaPlan(ejecutivoId);
            if (!r.ok) setError(r.mensaje);
          })
        }
      >
        Crear versión nueva del plan
      </Boton>
      {error !== null && <Aviso role="alert" tono="error" titulo={error} />}
    </div>
  );
}
