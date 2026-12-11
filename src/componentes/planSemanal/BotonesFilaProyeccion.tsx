"use client";

import { useState, useTransition } from "react";
import { borrarFilaProyeccion } from "../../app/(app)/plan-semanal/acciones";
import { Boton } from "../ui/Boton";
import { useEdicionProyeccion } from "./EdicionProyeccion";

/** «Editar» y «Borrar» de una fila; solo los ve el dueño de un borrador. */
export function BotonesFilaProyeccion({ id, nombre }: { readonly id: string; readonly nombre: string }) {
  const { editar } = useEdicionProyeccion();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const borrar = () =>
    iniciar(async () => {
      setError(null);
      const r = await borrarFilaProyeccion(id);
      if (!r.ok) setError(r.mensaje);
      else editar(null);
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Boton variante="secundario" aria-label={`Editar la fila de ${nombre}`} onClick={() => editar(id)}>
        Editar
      </Boton>
      <Boton variante="fantasma" aria-label={`Borrar la fila de ${nombre}`} cargando={pendiente} onClick={borrar}>
        Borrar
      </Boton>
      {error !== null && (
        <p role="alert" className="text-sm font-semibold text-error-texto">
          {error}
        </p>
      )}
    </div>
  );
}
