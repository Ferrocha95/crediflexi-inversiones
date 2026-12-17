import { TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { CLASE_CONTROL } from "../ui/Campo";

/**
 * Gerente o director: elige de quién ver la cartera (solo lectura). Las
 * opciones son los dueños de cartera de su cadena (listarDuenosCadena). Es un
 * formulario GET: no cambia nada, solo navega a /clientes?ejecutivo=<id>.
 */
export function SelectorEjecutivoCartera({
  opciones,
  actual,
}: {
  readonly opciones: readonly { readonly id: string; readonly nombre: string }[];
  readonly actual: string | undefined;
}) {
  if (opciones.length === 0) return <p className="text-hielo">{T.sinEquipo}</p>;
  return (
    <form method="get" action="/clientes" className="flex flex-wrap items-end gap-3">
      <div className="flex max-w-sm flex-1 flex-col gap-1.5">
        <label htmlFor="cartera-ejecutivo" className="font-semibold text-hielo">
          {T.ejecutivo}
        </label>
        <select id="cartera-ejecutivo" name="ejecutivo" defaultValue={actual ?? ""} className={CLASE_CONTROL}>
          <option value="" disabled>
            {T.eligeEjecutivo}
          </option>
          {opciones.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nombre}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="inline-flex min-h-11 items-center rounded-xl bg-hielo px-5 font-bold text-marino hover:bg-blanco">
        {T.verCartera}
      </button>
    </form>
  );
}
