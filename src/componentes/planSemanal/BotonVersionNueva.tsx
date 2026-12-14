"use client";

import { useState, useTransition } from "react";
import { crearVersionNueva } from "../../app/(app)/plan-semanal/acciones";
import { Aviso } from "../ui/Aviso";
import { Boton } from "../ui/Boton";

/** La última versión ya se envió: para cambiarla se crea la siguiente, con sus filas copiadas. */
export function BotonVersionNueva({
  ejecutivoId,
}: {
  /**
   * Solo cuando el superior edita la proyección de alguien de su equipo
   * (rebanada 4, tramo 3). En la propia no se pasa y no se manda nada, como antes.
   */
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
            const r = ejecutivoId === undefined ? await crearVersionNueva() : await crearVersionNueva(ejecutivoId);
            if (!r.ok) setError(r.mensaje);
          })
        }
      >
        Crear versión nueva
      </Boton>
      {error !== null && <Aviso role="alert" tono="error" titulo={error} />}
    </div>
  );
}
