"use client";

import { useState, useTransition } from "react";
import { copiarSemanaAnterior, crearVersionNuevaPlan } from "../../app/(app)/plan-semanal/acciones";
import { Aviso } from "../ui/Aviso";
import { Boton } from "../ui/Boton";

type Estado = { readonly tono: "exito" | "error"; readonly texto: string } | null;

/**
 * «Copiar la semana anterior» (rebanada 2). Si el borrador ya tiene bloques, el
 * servidor pide confirmación antes de reemplazarlos: se muestra la pregunta con
 * «Sí, reemplazar» y «Cancelar».
 */
export function BotonCopiarSemana() {
  const [pendiente, iniciar] = useTransition();
  const [pregunta, setPregunta] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>(null);

  const copiar = (confirmado: boolean) =>
    iniciar(async () => {
      setEstado(null);
      const r = await copiarSemanaAnterior(confirmado);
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
        setPregunta(r.mensaje);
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
export function BotonVersionNuevaPlan() {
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
            const r = await crearVersionNuevaPlan();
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
