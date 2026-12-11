"use client";

import { useRouter } from "next/navigation";
import { Campo } from "../ui/Campo";
import { Selector } from "../ui/Selector";

/** Gerente o director: elige de quién ver la proyección (solo las que RLS le deja ver). */
export function SelectorDuenoProyeccion({
  duenos,
  actual,
}: {
  readonly duenos: readonly { readonly id: string; readonly nombre: string }[];
  readonly actual: string;
}) {
  const router = useRouter();
  return (
    <Campo id="proyeccion-ejecutivo" etiqueta="Ejecutivo" className="max-w-sm">
      <Selector
        id="proyeccion-ejecutivo"
        value={actual}
        onChange={(e) =>
          router.push(e.target.value === "" ? "/plan-semanal#proyeccion" : `/plan-semanal?ejecutivo=${e.target.value}#proyeccion`)
        }
      >
        <option value="">Mi proyección</option>
        {duenos.map((d) => (
          <option key={d.id} value={d.id}>
            {d.nombre}
          </option>
        ))}
      </Selector>
    </Campo>
  );
}
