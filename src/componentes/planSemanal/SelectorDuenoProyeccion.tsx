"use client";

import { useRouter } from "next/navigation";
import type { OpcionSelector } from "../../aplicacion/planSemanal/equipo";
import { Campo } from "../ui/Campo";
import { Selector } from "../ui/Selector";

/**
 * Gerente o director: elige de quién ver la semana. Las opciones salen de
 * opcionesSelector: todo el equipo editable (tenga o no versión) y, marcado
 * «(solo lectura)», quien solo se puede ver (rebanada 4, tramo 3).
 */
export function SelectorDuenoProyeccion({
  opciones,
  actual,
}: {
  readonly opciones: readonly OpcionSelector[];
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
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.soloLectura ? `${o.nombre} (solo lectura)` : o.nombre}
          </option>
        ))}
      </Selector>
    </Campo>
  );
}
