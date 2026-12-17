import type { GrupoAlerta } from "../../aplicacion/carteraPropia/alertas";
import { TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { formatearPesos } from "../../domain/comun/formato";

/**
 * Resumen de vencimientos de la cartera: un renglón por grupo (los cortes salen
 * del parámetro cartera.cortes_vencimiento_dias) con su total en MXN y el
 * desglose de cada inversión (regla 7). Componente del servidor.
 */
export function ResumenVencimientos({ grupos }: { readonly grupos: readonly GrupoAlerta[] }) {
  const conInversiones = grupos.filter((g) => g.inversiones.length > 0);
  return (
    <section aria-labelledby="titulo-vencimientos" className="vidrio flex flex-col gap-3 rounded-2xl p-5">
      <h2 id="titulo-vencimientos" className="text-xl font-bold">
        {T.vencimientos}
      </h2>
      <p className="text-sm text-hielo-tenue">{T.explicacionVencimientos}</p>
      {conInversiones.length === 0 ? (
        <p className="text-hielo">{T.sinVencimientos}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {conInversiones.map((g) => (
            <li key={g.clave}>
              <details>
                <summary className="cursor-pointer font-semibold">
                  {g.titulo}: {formatearPesos(g.total)} ({g.inversiones.length})
                </summary>
                <ul className="mt-2 flex flex-col gap-1 pl-5 text-hielo">
                  {g.inversiones.map((i) => (
                    <li key={i.id}>
                      {i.cliente}: {formatearPesos(i.monto)}, {i.dias < 0 ? `venció hace ${-i.dias} días` : `vence en ${i.dias} días`}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
