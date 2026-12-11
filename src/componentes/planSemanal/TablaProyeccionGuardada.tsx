import { desgloseFila, type VistaProyeccion } from "../../aplicacion/planSemanal/proyeccion";
import { fechaDeTextoIso } from "../../aplicacion/fecha";
import { formatearPesos } from "../../domain/comun/formato";
import { BotonesFilaProyeccion } from "./BotonesFilaProyeccion";

/**
 * Proyección guardada de una versión (rebanada 1): filas con el desglose de su
 * ponderado y los totales simple y ponderado (regla 7). Componente del
 * servidor; solo los botones de cada fila son del cliente. Sin `editable`
 * (gerente, director o una versión enviada) no hay botones.
 */
export function TablaProyeccionGuardada({
  vista,
  editable,
  titulo = "Tabla de la proyección semanal",
}: {
  readonly vista: VistaProyeccion;
  readonly editable: boolean;
  readonly titulo?: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      {vista.filas.length === 0 ? (
        <p className="text-hielo">Todavía no hay filas en la proyección de esta semana.</p>
      ) : (
        <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label={titulo}>
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">{titulo}</caption>
            <thead>
              <tr className="border-b border-hielo/25 text-sm text-hielo">
                <th scope="col" className="py-2 pr-4 font-semibold">Fecha</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Inversionista</th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">Cantidad</th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">% de cierre</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Ponderado</th>
                {editable && <th scope="col" className="py-2 pr-4 font-semibold">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {vista.filas.map((f) => (
                <tr key={f.id} className="border-b border-hielo/10 align-top">
                  <td className="py-3 pr-4 whitespace-nowrap">{fechaDeTextoIso(f.fecha)}</td>
                  <td className="py-3 pr-4">
                    {f.inversionista}
                    {f.prospectoArchivado && <span className="block text-sm text-hielo"> (prospecto archivado)</span>}
                  </td>
                  <td className="py-3 pr-4 text-right whitespace-nowrap tabular-nums">{formatearPesos(f.cantidad)}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">{f.cierre.toString()}%</td>
                  <td className="py-3 pr-4 whitespace-nowrap tabular-nums">{desgloseFila(f)}</td>
                  {editable && (
                    <td className="py-2 pr-4">
                      <BotonesFilaProyeccion id={f.id} nombre={f.inversionista} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="flex flex-wrap gap-x-6 gap-y-1 text-hielo">
        <span>
          Total simple: <strong className="text-blanco tabular-nums">{formatearPesos(vista.totales.simple)}</strong>
        </span>
        <span>
          Total ponderado: <strong className="text-blanco tabular-nums">{formatearPesos(vista.totales.ponderado)}</strong>
        </span>
      </p>
      <p className="text-sm text-hielo">
        Ponderado de cada fila = cantidad × % de cierre. Los totales suman todas las filas; el ponderado se calcula con
        los valores exactos y se redondea una sola vez al centavo, por eso puede diferir por centavos de la suma de las
        filas.
      </p>
    </div>
  );
}
