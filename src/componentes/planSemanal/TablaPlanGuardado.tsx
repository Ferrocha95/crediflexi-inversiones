import type { RejillaPlan } from "../../aplicacion/planSemanal/plan";
import { fechaDeTextoIso } from "../../aplicacion/fecha";
import { horaVisible } from "./diasPlan";

/**
 * Plan semanal guardado, de solo lectura (rebanada 2): lo que ven el gerente y el
 * Director Regional, y las versiones anteriores. Sin botones ni controles.
 */
export function TablaPlanGuardado({ rejilla, titulo = "Tabla del plan semanal" }: { readonly rejilla: RejillaPlan; readonly titulo?: string }) {
  return (
    <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label={titulo}>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Plan semanal por hora y día</caption>
        <thead>
          <tr className="border-b border-hielo/25 text-hielo">
            <th scope="col" className="py-2 pr-3 font-semibold">Hora</th>
            {rejilla.dias.map((d) => (
              <th key={d.fecha} scope="col" className="py-2 pr-3 font-semibold whitespace-nowrap">
                {d.etiqueta} {fechaDeTextoIso(d.fecha)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rejilla.filas.map((f) => (
            <tr key={f.hora} className="border-b border-hielo/10 align-top">
              <th scope="row" className="py-2 pr-3 font-semibold whitespace-nowrap">{horaVisible(f.hora)}</th>
              {f.celdas.map((c) => (
                <td key={c.fecha} className="min-w-36 py-2 pr-3">
                  {c.donde !== null && c.que !== null ? (
                    <>
                      <span className="block font-semibold">{c.que}</span>
                      <span className="block text-hielo">{c.donde}</span>
                    </>
                  ) : (
                    <>
                      <span className="text-hielo/70" aria-hidden="true">—</span>
                      <span className="sr-only">Libre</span>
                    </>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
