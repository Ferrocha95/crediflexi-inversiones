"use client";

import { useState, useTransition } from "react";
import { crearVersionNueva } from "../../app/(app)/plan-semanal/acciones";
import { Aviso } from "../ui/Aviso";
import { Boton } from "../ui/Boton";

/** La última versión ya se envió: para cambiarla se crea la siguiente, con sus filas copiadas. */
export function BotonVersionNueva() {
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
            const r = await crearVersionNueva();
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
