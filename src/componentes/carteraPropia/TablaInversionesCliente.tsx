import { TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { fechaDeTextoIso } from "../../aplicacion/fecha";
import type { Decimal } from "../../domain/comun/decimal";
import { formatearPesos } from "../../domain/comun/formato";
import { BotonArchivarInversion } from "./FormularioInversion";

export interface FilaInversionFicha {
  readonly id: string;
  readonly monto: Decimal;
  readonly fechaVencimiento: string;
  readonly fechaDeposito: string | null;
  readonly dias: number;
  /** Grupo de vencimiento; null si no se pudieron leer los cortes. */
  readonly grupo: string | null;
  readonly porRenovar: boolean;
}

/**
 * Inversiones vigentes del cliente: monto en MXN, vencimiento, días para
 * vencer, grupo, si está por renovar y si ya se captó (tiene depósito). Con
 * `editable` (solo el dueño, cliente activo) cada fila trae «Archivar
 * inversión». Componente del servidor; el botón es del cliente.
 */
export function TablaInversionesCliente({ filas, editable }: { readonly filas: readonly FilaInversionFicha[]; readonly editable: boolean }) {
  if (filas.length === 0) return <p className="text-hielo">{T.sinInversiones}</p>;
  return (
    <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label={T.inversiones}>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{T.inversiones}</caption>
        <thead>
          <tr className="border-b border-hielo/25 text-sm text-hielo">
            <th scope="col" className="py-2 pr-4 text-right font-semibold">{T.monto}</th>
            <th scope="col" className="py-2 pr-4 font-semibold">{T.fechaVencimiento}</th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold">{T.diasParaVencer}</th>
            <th scope="col" className="py-2 pr-4 font-semibold">{T.grupo}</th>
            <th scope="col" className="py-2 pr-4 font-semibold">{T.estado}</th>
            {editable && <th scope="col" className="py-2 pr-4 font-semibold">{T.archivarInversion}</th>}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id} className="border-b border-hielo/10">
              <td className="py-2 pr-4 text-right tabular-nums">{formatearPesos(f.monto)}</td>
              <td className="py-2 pr-4 tabular-nums">{fechaDeTextoIso(f.fechaVencimiento)}</td>
              <td className="py-2 pr-4 text-right tabular-nums">{f.dias}</td>
              <td className="py-2 pr-4">{f.grupo ?? "—"}</td>
              <td className="py-2 pr-4">
                {[
                  f.fechaDeposito === null ? T.sinDeposito : `${T.captada} (${fechaDeTextoIso(f.fechaDeposito)})`,
                  ...(f.porRenovar ? [T.porRenovar] : []),
                ].join(" · ")}
              </td>
              {editable && (
                <td className="py-2 pr-4">
                  <BotonArchivarInversion id={f.id} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
