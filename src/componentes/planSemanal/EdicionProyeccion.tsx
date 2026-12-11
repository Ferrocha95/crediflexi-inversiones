"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * Qué fila de la proyección se está editando (rebanada 1). La tabla pone el id
 * con su botón «Editar»; el formulario lo lee y se llena con esa fila. Sin
 * proveedor (por ejemplo, en una prueba) no se edita nada.
 */
interface Edicion {
  readonly editando: string | null;
  readonly editar: (id: string | null) => void;
}

const Contexto = createContext<Edicion>({ editando: null, editar: () => undefined });

export function ProveedorEdicionProyeccion({ children }: { readonly children: ReactNode }) {
  const [editando, editar] = useState<string | null>(null);
  return <Contexto.Provider value={{ editando, editar }}>{children}</Contexto.Provider>;
}

export const useEdicionProyeccion = () => useContext(Contexto);
