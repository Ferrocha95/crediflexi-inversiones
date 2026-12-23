import type { ClienteLeido } from "../../servidor/carteraPropia/lecturas";
import { formatoFolio } from "../../aplicacion/carteraPropia/folio";
import { TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { Decimal } from "../../domain/comun/decimal";
import { formatearPesos } from "../../domain/comun/formato";
import Link from "next/link";

/**
 * Lista de clientes: folio (solo para mostrar, con CAR-), nombre con enlace a
 * la ficha, teléfono y lo vigente (inversiones sin archivar y su suma en MXN).
 * Sin datos bancarios ni de identidad. Componente del servidor.
 */
export function ListaClientes({ clientes }: { readonly clientes: readonly ClienteLeido[] }) {
  if (clientes.length === 0) return <p className="text-hielo">{T.sinClientes}</p>;
  return (
    <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label={T.titulo}>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{T.titulo}</caption>
        <thead>
          <tr className="border-b border-hielo/25 text-sm text-hielo">
            <th scope="col" className="py-2 pr-4 font-semibold">{T.folio}</th>
            <th scope="col" className="py-2 pr-4 font-semibold">{T.nombre}</th>
            <th scope="col" className="py-2 pr-4 font-semibold">{T.telefono}</th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold">{T.inversiones}</th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold">{T.total}</th>
          </tr>
        </thead>
        <tbody>
          {clientes.map((c) => {
            const vigentes = c.inversiones.filter((i) => i.archivadoEn === null);
            const total = vigentes.reduce((s, i) => s.plus(i.monto), new Decimal(0));
            // Un folio que no es número se muestra tal cual, sin error (P-V5-4).
            const folio = formatoFolio(c.folio);
            return (
              <tr key={c.id} className="border-b border-hielo/10">
                <td className="py-2 pr-4 tabular-nums">{folio.ok ? folio.valor : c.folio}</td>
                <td className="py-2 pr-4">
                  <Link href={`/clientes/${c.id}`} className="font-semibold underline underline-offset-4">
                    {c.nombre}
                  </Link>
                </td>
                <td className="py-2 pr-4 tabular-nums">{c.telefono}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{vigentes.length}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{formatearPesos(total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
