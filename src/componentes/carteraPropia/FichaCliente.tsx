import type { CambioHistorial, OrigenCliente } from "../../servidor/carteraPropia/lecturas";
import { formatoFolio } from "../../aplicacion/carteraPropia/folio";
import { TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { fechaEnMexico } from "../../aplicacion/fecha";
import { BotonArchivarCliente } from "./FormularioCliente";
import { TablaInversionesCliente, type FilaInversionFicha } from "./TablaInversionesCliente";
import Link from "next/link";

const formatoFechaHora = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const ORIGENES: Record<string, string> = { ALTA: T.historialAlta, IMPORTACION: T.historialImportacion };

/**
 * Ficha del cliente: folio (solo para mostrar, con CAR-), nombre, teléfono,
 * notas, prospecto de origen, inversiones e historial de ejecutivo. Solo el
 * dueño de un cliente activo ve Editar, Agregar inversión y Archivar; el
 * superior la ve en solo lectura.
 * Eliminar no existe: se archiva. Componente del servidor.
 */
export function FichaCliente({
  cliente,
  inversiones,
  dueno,
}: {
  readonly cliente: {
    readonly id: string;
    readonly folio: string;
    readonly nombre: string;
    readonly telefono: string;
    readonly notas: string;
    readonly archivadoEn: string | null;
    readonly historial: readonly CambioHistorial[];
    /** Ausente o null: no viene de un prospecto (decisión h, UC-8). */
    readonly origen?: OrigenCliente;
  };
  readonly inversiones: readonly FilaInversionFicha[];
  /** Quien consulta es el dueño (puedeEditarCarteraDe). */
  readonly dueno: boolean;
}) {
  const archivado = cliente.archivadoEn !== null;
  const editable = dueno && !archivado;
  // Un folio que no es número (no debería pasar: lo pone la base) se muestra tal cual, sin error (P-V5-4).
  const folio = formatoFolio(cliente.folio);
  const origen = cliente.origen ?? null;
  return (
    <div className="flex flex-col gap-6">
      {!dueno && <p className="text-hielo">{T.soloLectura}</p>}
      {archivado && <p className="font-semibold text-amarillo">{T.archivado}</p>}

      <section aria-labelledby="titulo-datos" className="vidrio flex flex-col gap-3 rounded-2xl p-5">
        <h2 id="titulo-datos" className="text-xl font-bold">
          {cliente.nombre}
        </h2>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          <dt className="text-hielo">{T.folio}</dt>
          <dd className="tabular-nums">{folio.ok ? folio.valor : cliente.folio}</dd>
          <dt className="text-hielo">{T.telefono}</dt>
          <dd className="tabular-nums">{cliente.telefono}</dd>
          <dt className="text-hielo">{T.notas}</dt>
          <dd className="whitespace-pre-line">{cliente.notas}</dd>
        </dl>
        {editable && (
          <div className="flex flex-wrap items-start gap-3">
            <Link href={`/clientes/${cliente.id}/editar`} className="inline-flex min-h-11 items-center rounded-xl bg-hielo px-5 font-bold text-marino hover:bg-blanco">
              {T.editar}
            </Link>
            <Link
              href={`/clientes/${cliente.id}/inversiones/nueva`}
              className="inline-flex min-h-11 items-center rounded-xl bg-hielo px-5 font-bold text-marino hover:bg-blanco"
            >
              {T.agregarInversion}
            </Link>
            <BotonArchivarCliente id={cliente.id} />
          </div>
        )}
      </section>

      {origen !== null && (
        <section aria-labelledby="titulo-origen" className="vidrio flex flex-col gap-3 rounded-2xl p-5">
          <h2 id="titulo-origen" className="text-xl font-bold">
            {origen.visible ? T.origenTitulo : T.origenNoVisible}
          </h2>
          {origen.visible ? (
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
              <dt className="text-hielo">{T.origenFechaAlta}</dt>
              <dd className="tabular-nums">{fechaEnMexico(new Date(origen.creadoEn))}</dd>
              <dt className="text-hielo">{T.origenComentarios}</dt>
              <dd className="whitespace-pre-line">{origen.comentarios.trim() === "" ? T.origenSinComentarios : origen.comentarios}</dd>
            </dl>
          ) : (
            <p className="text-hielo">{T.origenNoVisibleExplicacion}</p>
          )}
        </section>
      )}

      <section aria-labelledby="titulo-inversiones" className="vidrio flex flex-col gap-3 rounded-2xl p-5">
        <h2 id="titulo-inversiones" className="text-xl font-bold">
          {T.inversiones}
        </h2>
        <TablaInversionesCliente filas={inversiones} editable={editable} />
      </section>

      <section aria-labelledby="titulo-historial" className="vidrio flex flex-col gap-3 rounded-2xl p-5">
        <h2 id="titulo-historial" className="text-xl font-bold">
          {T.historial}
        </h2>
        <ul className="flex flex-col gap-1 text-hielo">
          {cliente.historial.map((h) => (
            <li key={`${h.origen}-${h.cambiadoEn}`}>
              {ORIGENES[h.origen] ?? h.origen}: {formatoFechaHora.format(new Date(h.cambiadoEn))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
