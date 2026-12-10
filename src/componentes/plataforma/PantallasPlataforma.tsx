import type { ReactNode } from "react";
import type { EventoPlataforma } from "../../aplicacion/plataforma/filas";
import { diasLegibles, recortarDescartadas, separarPorVencimiento, sumaDe, sumar } from "../../aplicacion/plataforma/vista";
import { fechaDeTextoIso } from "../../aplicacion/fecha";
import type { Decimal } from "../../domain/comun/decimal";
import { formatearPesos } from "../../domain/comun/formato";
import type { InversionConDias, LecturaPlataforma } from "../../servidor/plataforma/fuente";
import { TEXTOS, TEXTOS_DESCARTADAS } from "../../servidor/plataforma/mensajes";
import { Aviso } from "../ui/Aviso";

/**
 * Pantallas de datos de la plataforma (commit 6): /cartera (vigentes) y
 * /cartera/eventos (aperturas y vencimientos). Componentes de servidor, sin estado.
 *
 * - El aviso del corte siempre va arriba; si no hay corte, solo TEXTOS.sinCorte.
 * - Las filas omitidas se cuentan junto al aviso del corte, con su motivo (que
 *   solo trae número de fila, clave y columna: ni nombres ni montos).
 * - Los montos llevan siempre su etiqueta («Saldo al corte», «Monto de apertura»,
 *   «Monto del evento») y cada total suma solo su campo.
 */

type Lectura<T> = LecturaPlataforma<T>;
type LecturaOk<T> = Extract<Lectura<T>, { ok: true }>;

/** Lo que ve quien no tiene permiso: un aviso, nunca una pantalla vacía. */
export function SinPermiso() {
  return (
    <Aviso role="alert" tono="error" titulo={TEXTOS.sinPermisoTitulo}>
      {TEXTOS.sinPermisoDetalle}
    </Aviso>
  );
}

function Fallo({ tipo, mensaje }: { readonly tipo: "desactivada" | "error"; readonly mensaje: string }) {
  return tipo === "error" ? (
    <Aviso role="alert" tono="error" titulo="No se pudieron leer los datos de la plataforma">
      {mensaje}
    </Aviso>
  ) : (
    <Aviso role="status" tono="info" titulo="Lectura de la plataforma desactivada">
      {mensaje}
    </Aviso>
  );
}

/** Avisos de origen, corte y filas omitidas. Devuelve false en «filas» si no hay corte: no se muestran tablas. */
function AvisosLectura<T>({ lectura }: { readonly lectura: LecturaOk<T> }) {
  const { origen, aviso, corte, hoy, cortesDistintos, descartadas, filas } = lectura;
  return (
    <div className="flex flex-col gap-3">
      {origen === "sintetica" && (
        <Aviso tono="info" titulo="Datos sintéticos">
          {TEXTOS.sinteticos}
        </Aviso>
      )}
      {aviso !== null && <Aviso tono="advertencia" titulo={aviso} />}
      {corte === null ? (
        <Aviso role="status" tono="advertencia" titulo={TEXTOS.sinCorte} />
      ) : (
        <>
          <p className="font-semibold text-blanco">{TEXTOS.datosAl(fechaDeTextoIso(corte))}</p>
          {corte < hoy && <Aviso tono="advertencia" titulo={TEXTOS.noSonDelDia(fechaDeTextoIso(corte))} />}
          {cortesDistintos > 1 && <Aviso tono="advertencia" titulo={TEXTOS.variosCortes(fechaDeTextoIso(corte), cortesDistintos)} />}
          {descartadas.length > 0 && <FilasDescartadas motivos={descartadas} total={filas.length + descartadas.length} />}
        </>
      )}
    </div>
  );
}

function FilasDescartadas({ motivos, total }: { readonly motivos: readonly string[]; readonly total: number }) {
  const { visibles, restantes } = recortarDescartadas(motivos);
  return (
    <Aviso tono="advertencia" titulo={TEXTOS_DESCARTADAS.aviso(motivos.length, total)}>
      <details>
        <summary className="cursor-pointer font-semibold">Ver el motivo de cada fila</summary>
        <ul className="mt-2 list-disc pl-5">
          {visibles.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
        {restantes > 0 && <p className="mt-1">{TEXTOS_DESCARTADAS.yMas(restantes)}</p>}
      </details>
    </Aviso>
  );
}

/** Totales con su etiqueta: cada uno suma solo su campo. */
function Totales({ renglones, desglose }: { readonly renglones: readonly { etiqueta: string; total: Decimal }[]; readonly desglose: string }) {
  return (
    <div className="vidrio flex flex-col gap-2 rounded-2xl p-5">
      <dl className="grid gap-x-8 gap-y-1 sm:grid-flow-col sm:grid-rows-2">
        {renglones.map((r) => (
          <div key={r.etiqueta} className="contents">
            <dt className="font-semibold text-hielo">{r.etiqueta}</dt>
            <dd className="text-2xl font-extrabold tracking-tight tabular-nums">{formatearPesos(r.total)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-hielo">{desglose}</p>
    </div>
  );
}

/** Tabla desplazable, enfocable con el teclado (axe, 390 px). */
function Tabla({ titulo, encabezados, children }: { readonly titulo: string; readonly encabezados: readonly { texto: string; derecha?: boolean }[]; readonly children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label={`Tabla: ${titulo}`}>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr className="border-b border-hielo/25 text-sm text-hielo">
            {encabezados.map((e) => (
              <th key={e.texto} scope="col" className={`py-2 pr-4 font-semibold ${e.derecha ? "text-right" : ""}`}>{e.texto}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const celda = "py-3 pr-4 whitespace-nowrap";
const celdaMonto = `${celda} text-right tabular-nums`;

function Seccion({ id, titulo, children }: { readonly id: string; readonly titulo: string; readonly children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="flex flex-col gap-3">
      <h2 id={`${id}-titulo`} className="text-2xl font-bold tracking-tight">{titulo}</h2>
      {children}
    </section>
  );
}

const notaOmitidas = (omitidas: number) => (omitidas > 0 ? ` No incluye las ${omitidas} filas omitidas (ver el aviso de arriba).` : "");

// ───────────────────────────── /cartera ─────────────────────────────

function SeccionInversiones({ id, titulo, tituloTabla, vacia, filas, omitidas }: {
  readonly id: string;
  readonly titulo: string;
  readonly tituloTabla: string;
  readonly vacia: string;
  readonly filas: readonly InversionConDias[];
  readonly omitidas: number;
}) {
  return (
    <Seccion id={id} titulo={titulo}>
      {filas.length === 0 ? (
        <p className="text-hielo">{vacia}</p>
      ) : (
        <>
          <Totales
            renglones={[
              { etiqueta: TEXTOS.saldoAlCorte, total: sumar(filas, (f) => f.saldoAlCorte).total },
              { etiqueta: TEXTOS.montoApertura, total: sumar(filas, (f) => f.montoApertura).total },
            ]}
            desglose={`${sumaDe(filas.length, "inversión", "inversiones")}: cada total suma solo su columna.${notaOmitidas(omitidas)}`}
          />
          <Tabla
            titulo={tituloTabla}
            encabezados={[
              { texto: "Clave" },
              { texto: "Inversionista" },
              { texto: "Ejecutivo" },
              { texto: TEXTOS.montoApertura, derecha: true },
              { texto: TEXTOS.saldoAlCorte, derecha: true },
              { texto: "Vencimiento" },
              { texto: "Días para vencer" },
            ]}
          >
            {filas.map((f) => (
              <tr key={f.clave} className="border-b border-hielo/10">
                <td className={`${celda} font-semibold`}>{f.clave}</td>
                <td className="py-3 pr-4 text-hielo">{f.inversionista ?? "—"}</td>
                <td className="py-3 pr-4 text-hielo">{f.ejecutivo ?? "—"}</td>
                <td className={celdaMonto}>{formatearPesos(f.montoApertura)}</td>
                <td className={celdaMonto}>{formatearPesos(f.saldoAlCorte)}</td>
                <td className={`${celda} text-hielo`}>{fechaDeTextoIso(f.fechaFin)}</td>
                <td className={celda}>{diasLegibles(f.diasParaVencer)}</td>
              </tr>
            ))}
          </Tabla>
        </>
      )}
    </Seccion>
  );
}

/** /cartera: inversiones vigentes del último corte, por vencer y vencidas aparte. */
export function CarteraPlataforma({ lectura }: { readonly lectura: Lectura<InversionConDias> }) {
  if (!lectura.ok) return <Fallo tipo={lectura.tipo} mensaje={lectura.mensaje} />;
  const { porVencer, vencidas } = separarPorVencimiento(lectura.filas);
  const omitidas = lectura.descartadas.length;
  return (
    <>
      <AvisosLectura lectura={lectura} />
      {lectura.corte !== null && (
        <>
          <SeccionInversiones
            id="seccion-por-vencer"
            titulo="Por vencer"
            tituloTabla="Inversiones por vencer"
            vacia="No hay inversiones por vencer en este corte."
            filas={porVencer}
            omitidas={omitidas}
          />
          <SeccionInversiones
            id="seccion-vencidas"
            titulo="Vencidas"
            tituloTabla="Inversiones vencidas"
            vacia="No hay inversiones vencidas en este corte."
            filas={vencidas}
            omitidas={omitidas}
          />
          <p className="text-sm text-hielo">
            Días para vencer contados desde hoy, {fechaDeTextoIso(lectura.hoy)} (Ciudad de México
            {lectura.origen === "real" ? ", según la plataforma" : ""}).
          </p>
        </>
      )}
    </>
  );
}

// ───────────────────────── /cartera/eventos ─────────────────────────

function SeccionEventos({ id, titulo, tituloTabla, vacia, filas, omitidas }: {
  readonly id: string;
  readonly titulo: string;
  readonly tituloTabla: string;
  readonly vacia: string;
  readonly filas: readonly EventoPlataforma[];
  readonly omitidas: number;
}) {
  const apertura = sumar(filas, (f) => f.montoApertura);
  const sinApertura = apertura.sinDato > 0 ? ` ${apertura.sinDato} sin ${TEXTOS.montoApertura.toLowerCase()}.` : "";
  return (
    <Seccion id={id} titulo={titulo}>
      {filas.length === 0 ? (
        <p className="text-hielo">{vacia}</p>
      ) : (
        <>
          <Totales
            renglones={[
              { etiqueta: TEXTOS.montoEvento, total: sumar(filas, (f) => f.montoEvento).total },
              { etiqueta: TEXTOS.montoApertura, total: apertura.total },
            ]}
            desglose={`${sumaDe(filas.length, "evento", "eventos")}: cada total suma solo su columna.${sinApertura}${notaOmitidas(omitidas)}`}
          />
          <Tabla
            titulo={tituloTabla}
            encabezados={[
              { texto: "Fecha" },
              { texto: "Clave" },
              { texto: "Inversionista" },
              { texto: "Ejecutivo" },
              { texto: TEXTOS.montoEvento, derecha: true },
              { texto: TEXTOS.montoApertura, derecha: true },
            ]}
          >
            {filas.map((f, i) => (
              <tr key={`${f.clave}-${f.fechaEvento}-${i}`} className="border-b border-hielo/10">
                <td className={`${celda} text-hielo`}>{fechaDeTextoIso(f.fechaEvento)}</td>
                <td className={`${celda} font-semibold`}>{f.clave}</td>
                <td className="py-3 pr-4 text-hielo">{f.inversionista ?? "—"}</td>
                <td className="py-3 pr-4 text-hielo">{f.ejecutivo ?? "—"}</td>
                <td className={celdaMonto}>{formatearPesos(f.montoEvento)}</td>
                <td className={celdaMonto}>{f.montoApertura === null ? "—" : formatearPesos(f.montoApertura)}</td>
              </tr>
            ))}
          </Tabla>
        </>
      )}
    </Seccion>
  );
}

/** /cartera/eventos: aperturas y vencimientos del periodo del último corte. */
export function EventosPlataforma({ lectura }: { readonly lectura: Lectura<EventoPlataforma> }) {
  if (!lectura.ok) return <Fallo tipo={lectura.tipo} mensaje={lectura.mensaje} />;
  const omitidas = lectura.descartadas.length;
  return (
    <>
      <AvisosLectura lectura={lectura} />
      {lectura.corte !== null && (
        <>
          <SeccionEventos
            id="seccion-aperturas"
            titulo="Aperturas"
            tituloTabla="Aperturas del periodo"
            vacia="No hay aperturas en el periodo de este corte."
            filas={lectura.filas.filter((f) => f.grupo === "abiertos")}
            omitidas={omitidas}
          />
          <SeccionEventos
            id="seccion-vencimientos"
            titulo="Vencimientos"
            tituloTabla="Vencimientos del periodo"
            vacia="No hay vencimientos en el periodo de este corte."
            filas={lectura.filas.filter((f) => f.grupo === "vencidos")}
            omitidas={omitidas}
          />
        </>
      )}
    </>
  );
}
