import type { Metadata } from "next";
import { connection } from "next/server";
import { agruparPorVencimiento, type GrupoVencimiento } from "../../../aplicacion/cartera/vencimientos";
import { fechaDeTextoIso, fechaIsoEnMexico } from "../../../aplicacion/fecha";
import { Decimal } from "../../../domain/comun/decimal";
import { formatearPesos } from "../../../domain/comun/formato";
import { Aviso } from "../../../componentes/ui/Aviso";
import { InsigniaTono, type Tono } from "../../../componentes/ui/InsigniaTono";
import { leerCartera } from "../../../servidor/excel/cartera";
import { leerParametrosCartera } from "../../../servidor/parametros";
import { exigirUsuario } from "../../../servidor/sesion";

export const metadata: Metadata = {
  title: "Cartera · Crediflexi Inversiones",
};

/**
 * Cartera básica/visual (1/12/2026, para la junta): lee el archivo Excel de
 * EJEMPLO con datos sintéticos (seed/ejemplos/cartera-sintetica.xlsx) y agrupa las
 * inversiones por días para vencer, con los cortes de la semilla (cartera.
 * cortes_vencimiento_dias). Sin base de datos, sin sincronización diaria y sin
 * datos bancarios. El formato del archivo es un SUPUESTO hasta tener el de Junius.
 */
export default async function PaginaCartera() {
  await exigirUsuario();
  await connection();

  const [parametros, cartera] = await Promise.all([leerParametrosCartera(), leerCartera()]);
  const hoy = fechaIsoEnMexico(new Date());

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Cartera</h1>

      <Aviso tono="info" titulo="Datos de ejemplo (sintéticos)">
        Esta vista lee un archivo de ejemplo con nombres y montos inventados. Todavía no se conecta al archivo real
        ni se actualiza sola, y el formato de sus columnas está por confirmar.
      </Aviso>

      {!parametros.ok ? (
        <Aviso role="alert" tono="error" titulo="No se pudieron leer los parámetros de la cartera">
          {parametros.error.mensaje}
        </Aviso>
      ) : !cartera.ok ? (
        <Aviso role="alert" tono="error" titulo="No se pudo leer el archivo de cartera">
          {cartera.mensaje}
        </Aviso>
      ) : (
        <Contenido
          grupos={agruparPorVencimiento(cartera.lectura.inversiones, hoy, parametros.valor.cortesVencimientoDias)}
          hojas={cartera.lectura.hojas}
          avisos={cartera.lectura.avisos}
          hoy={hoy}
        />
      )}
    </div>
  );
}

const TONO_GRUPO = (clave: string, indice: number): Tono =>
  clave === "vencidas" ? "alerta" : indice === 1 ? "atencion" : "neutro";

function diasLegibles(dias: number): string {
  if (dias < 0) return `Venció hace ${-dias} ${-dias === 1 ? "día" : "días"}`;
  if (dias === 0) return "Vence hoy";
  return `${dias} ${dias === 1 ? "día" : "días"}`;
}

function Contenido({
  grupos,
  hojas,
  avisos,
  hoy,
}: {
  readonly grupos: readonly GrupoVencimiento[];
  readonly hojas: readonly string[];
  readonly avisos: readonly string[];
  readonly hoy: string;
}) {
  const porVencer = grupos.filter((g) => g.clave !== "vencidas");
  const totalPorVencer = porVencer.reduce((s, g) => s.plus(g.total), new Decimal(0));
  const cuantasPorVencer = porVencer.reduce((s, g) => s + g.inversiones.length, 0);

  return (
    <>
      <section aria-labelledby="titulo-resumen" className="flex flex-col gap-4">
        <h2 id="titulo-resumen" className="sr-only">
          Resumen por vencimiento
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="vidrio flex flex-col gap-1 rounded-2xl p-5 sm:col-span-2 lg:col-span-3">
            <p className="font-semibold text-hielo">Cartera por vencer</p>
            <p className="text-3xl font-extrabold tracking-tight">{formatearPesos(totalPorVencer)}</p>
            <p className="text-sm text-hielo">
              Suma de {cuantasPorVencer} inversiones que aún no vencen:{" "}
              {porVencer.map((g) => `${g.titulo} ${formatearPesos(g.total)}`).join(" + ")}.
            </p>
          </div>
          {grupos.map((g, i) => (
            <div key={g.clave} className="vidrio flex flex-col gap-2 rounded-2xl p-5">
              <InsigniaTono etiqueta={g.titulo} tono={TONO_GRUPO(g.clave, i)} />
              <p className="text-2xl font-extrabold tracking-tight">{formatearPesos(g.total)}</p>
              <p className="text-sm text-hielo">
                {g.inversiones.length === 1 ? "1 inversión" : `${g.inversiones.length} inversiones`}
              </p>
            </div>
          ))}
        </div>
      </section>

      {grupos
        .filter((g) => g.inversiones.length > 0)
        .map((g) => (
          <section key={g.clave} aria-labelledby={`grupo-${g.clave}`} className="flex flex-col gap-3">
            <h2 id={`grupo-${g.clave}`} className="text-2xl font-bold tracking-tight">
              {g.titulo}{" "}
              <span className="text-base font-semibold text-hielo">
                · {g.inversiones.length} · {formatearPesos(g.total)}
              </span>
            </h2>
            {/* En el celular la tabla se desplaza de lado: el contenedor se enfoca con el teclado. */}
            <div
              className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo"
              tabIndex={0}
              role="region"
              aria-label={`Tabla de inversiones: ${g.titulo}`}
            >
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Inversiones: {g.titulo}</caption>
                <thead>
                  <tr className="border-b border-hielo/25 text-sm text-hielo">
                    <th scope="col" className="py-2 pr-4 font-semibold">Inversión</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Cliente</th>
                    <th scope="col" className="py-2 pr-4 text-right font-semibold">Monto</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Vencimiento</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Días para vencer</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Hoja</th>
                  </tr>
                </thead>
                <tbody>
                  {g.inversiones.map((inv) => (
                    <tr key={`${inv.hoja}-${inv.inversion}`} className="border-b border-hielo/10">
                      <td className="py-3 pr-4 font-semibold whitespace-nowrap">{inv.inversion}</td>
                      <td className="py-3 pr-4 text-hielo">{inv.cliente}</td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap tabular-nums">{formatearPesos(inv.monto)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap text-hielo">{fechaDeTextoIso(inv.vencimiento)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">{diasLegibles(inv.dias)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap text-hielo">{inv.hoja}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

      {avisos.length > 0 && (
        <Aviso tono="advertencia" titulo="Filas que no se pudieron leer">
          <ul className="list-disc pl-5">
            {avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Aviso>
      )}

      <p className="text-sm text-hielo">
        Fuente: archivo de ejemplo con las hojas {hojas.join(", ")}. Días contados desde hoy, {fechaDeTextoIso(hoy)}{" "}
        (hora de la Ciudad de México).
      </p>
    </>
  );
}
