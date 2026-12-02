import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { calcularAvance, totalesProyeccion } from "../../../aplicacion/planSemanal/avance";
import { fechaDeTextoIso } from "../../../aplicacion/fecha";
import { formatearPesos } from "../../../domain/comun/formato";
import { ROUND_HALF_UP } from "../../../domain/comun/decimal";
import { Aviso } from "../../../componentes/ui/Aviso";
import { leerPlanSemanal, type PlanSemanal } from "../../../servidor/excel/planSemanal";
import { exigirUsuario } from "../../../servidor/sesion";

export const metadata: Metadata = {
  title: "Plan semanal · Crediflexi Inversiones",
};

/**
 * Plan semanal y proyección, versión básica/visual (1/12/2026, para la reunión
 * con Félix). Lee el archivo de EJEMPLO con datos sintéticos
 * (seed/ejemplos/plan-semanal-sintetico.xlsx): meta MENSUAL y captado del mes con
 * su avance (captado ÷ meta × 100), captado por día (desglose informativo dentro
 * del mes, no una submeta), proyección con total simple y ponderado, y el plan de
 * lunes a viernes. Sin base de datos ni sincronización.
 * La meta es mensual (confirmado con Félix, 2/12/2026); no se deriva una meta
 * semanal. Que meta y captado vengan en esa hoja sigue siendo un SUPUESTO de
 * formato (FORMATOS_EXCEL.md §5); lo captado deberá salir de Cartera.
 */
export default async function PaginaPlanSemanal() {
  await exigirUsuario();
  await connection();

  const resultado = await leerPlanSemanal();

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Plan semanal y proyección</h1>

      <Aviso tono="info" titulo="Datos de ejemplo (sintéticos)">
        Esta vista lee un archivo de ejemplo con nombres y montos inventados. Todavía no se conecta al archivo real
        ni se actualiza sola. La meta mensual y lo captado vienen de una hoja cuyo formato está por confirmar.
      </Aviso>

      {resultado.ok ? (
        <Contenido plan={resultado.plan} />
      ) : (
        <Aviso role="alert" tono="error" titulo="No se pudo leer el archivo de plan semanal">
          {resultado.mensaje}
        </Aviso>
      )}
    </div>
  );
}

const pct = (d: { toFixed: (n: number, r: number) => string }) => `${d.toFixed(2, ROUND_HALF_UP)}%`;

/** Contenedor de tabla desplazable, enfocable con el teclado (axe, 390 px). */
function TablaDesplazable({ etiqueta, children }: { readonly etiqueta: string; readonly children: ReactNode }) {
  return (
    <div
      className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo"
      tabIndex={0}
      role="region"
      aria-label={etiqueta}
    >
      {children}
    </div>
  );
}

function Contenido({ plan }: { readonly plan: PlanSemanal }) {
  const avance = plan.meta !== null ? calcularAvance(plan.meta, plan.captadoPorDia) : null;
  const totales = totalesProyeccion(plan.proyeccion);
  const semana =
    plan.dias.length > 0 && plan.dias[0].fecha && plan.dias[plan.dias.length - 1].fecha
      ? `Semana del ${fechaDeTextoIso(plan.dias[0].fecha)} al ${fechaDeTextoIso(plan.dias[plan.dias.length - 1].fecha!)}`
      : null;
  const ancho = avance?.porcentaje ? Math.min(100, Math.max(0, avance.porcentaje.toNumber())) : 0;

  return (
    <>
      {(semana || plan.ejecutivo) && (
        <p className="text-lg text-hielo">
          {semana}
          {semana && plan.ejecutivo ? " · " : ""}
          {plan.ejecutivo ? `Ejecutivo: ${plan.ejecutivo}` : ""}
        </p>
      )}

      {/* Meta, captado y avance */}
      <section aria-labelledby="titulo-avance" className="vidrio flex flex-col gap-4 rounded-2xl p-5">
        <h2 id="titulo-avance" className="text-2xl font-bold tracking-tight">
          Avance del mes
        </h2>
        {avance === null ? (
          <p className="text-hielo">El archivo no trae la meta mensual: no se puede calcular el avance.</p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="font-semibold text-hielo">Meta mensual de captación</p>
                <p className="text-3xl font-extrabold tracking-tight">{formatearPesos(avance.meta)}</p>
              </div>
              <div>
                <p className="font-semibold text-hielo">Captado en el mes</p>
                <p className="text-3xl font-extrabold tracking-tight">{formatearPesos(avance.captado)}</p>
              </div>
              <div>
                <p className="font-semibold text-hielo">Avance</p>
                <p className="text-3xl font-extrabold tracking-tight">
                  {avance.porcentaje ? pct(avance.porcentaje) : "—"}
                </p>
              </div>
            </div>
            <div
              role="progressbar"
              aria-label="Avance hacia la meta mensual"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(ancho)}
              className="h-3 w-full overflow-hidden rounded-full bg-hielo/15"
            >
              <div className="h-full rounded-full bg-verde" style={{ width: `${ancho}%` }} />
            </div>
            <p className="text-sm text-hielo">
              Fórmula: captado del mes ÷ meta mensual × 100 = {formatearPesos(avance.captado)} ÷ {formatearPesos(avance.meta)} × 100
              {avance.porcentaje ? ` = ${pct(avance.porcentaje)}` : ""}. Falta {formatearPesos(avance.falta)} para la
              meta del mes.
            </p>
          </>
        )}
      </section>

      {/* Desglose por día: informativo dentro del mes, no una submeta semanal */}
      {plan.captadoPorDia.length > 0 && (
        <section aria-labelledby="titulo-por-dia" className="flex flex-col gap-3">
          <h2 id="titulo-por-dia" className="text-2xl font-bold tracking-tight">
            Captado por día
          </h2>
          <TablaDesplazable etiqueta="Tabla de captado por día">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Captado por día de la semana</caption>
              <thead>
                <tr className="border-b border-hielo/25 text-sm text-hielo">
                  <th scope="col" className="py-2 pr-4 font-semibold">Fecha</th>
                  <th scope="col" className="py-2 pr-4 text-right font-semibold">Captado</th>
                </tr>
              </thead>
              <tbody>
                {plan.captadoPorDia.map((d) => (
                  <tr key={d.fecha} className="border-b border-hielo/10">
                    <td className="py-3 pr-4">{fechaDeTextoIso(d.fecha)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatearPesos(d.monto)}</td>
                  </tr>
                ))}
                {avance && (
                  <tr className="font-bold">
                    <td className="py-3 pr-4">Total</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatearPesos(avance.captado)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </TablaDesplazable>
        </section>
      )}

      {/* Proyección */}
      <section aria-labelledby="titulo-proyeccion" className="flex flex-col gap-3">
        <h2 id="titulo-proyeccion" className="text-2xl font-bold tracking-tight">
          Proyección semanal
        </h2>
        {plan.proyeccion.length === 0 ? (
          <p className="text-hielo">El archivo no trae filas de proyección.</p>
        ) : (
          <>
            <TablaDesplazable etiqueta="Tabla de proyección semanal">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Proyección semanal</caption>
                <thead>
                  <tr className="border-b border-hielo/25 text-sm text-hielo">
                    <th scope="col" className="py-2 pr-4 font-semibold">Fecha</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Inversionista</th>
                    <th scope="col" className="py-2 pr-4 text-right font-semibold">Cantidad</th>
                    <th scope="col" className="py-2 pr-4 text-right font-semibold">% cierre</th>
                    <th scope="col" className="py-2 pr-4 text-right font-semibold">Ponderado</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.proyeccion.map((f, i) => (
                    <tr key={`${f.fecha}-${i}`} className="border-b border-hielo/10">
                      <td className="py-3 pr-4 whitespace-nowrap">{fechaDeTextoIso(f.fecha)}</td>
                      <td className="py-3 pr-4 text-hielo">{f.inversionista}</td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap tabular-nums">{formatearPesos(f.cantidad)}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{pct(f.cierre.times(100))}</td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap tabular-nums">
                        {formatearPesos(f.cantidad.times(f.cierre))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TablaDesplazable>
            <p className="text-sm text-hielo">
              Total simple (el del Excel): <strong className="text-blanco">{formatearPesos(totales.simple)}</strong> ·
              Total ponderado (cantidad × % cierre, solo en pantalla):{" "}
              <strong className="text-blanco">{formatearPesos(totales.ponderado)}</strong>
            </p>
          </>
        )}
      </section>

      {/* Plan de lunes a viernes */}
      {plan.horas.length > 0 && (
        <section aria-labelledby="titulo-plan" className="flex flex-col gap-3">
          <h2 id="titulo-plan" className="text-2xl font-bold tracking-tight">
            Plan de lunes a viernes
          </h2>
          <TablaDesplazable etiqueta="Tabla del plan semanal">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Plan semanal por hora y día</caption>
              <thead>
                <tr className="border-b border-hielo/25 text-hielo">
                  <th scope="col" className="py-2 pr-3 font-semibold">Hora</th>
                  {plan.dias.map((d) => (
                    <th key={d.etiqueta} scope="col" className="py-2 pr-3 font-semibold whitespace-nowrap">
                      {d.etiqueta} {d.fecha ? fechaDeTextoIso(d.fecha) : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {plan.horas.map((h) => (
                  <tr key={h.hora} className="border-b border-hielo/10 align-top">
                    <th scope="row" className="py-2 pr-3 font-semibold whitespace-nowrap">{h.hora}</th>
                    {h.celdas.map((c, i) => (
                      <td key={i} className="min-w-36 py-2 pr-3">
                        {c.donde || c.que ? (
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
          </TablaDesplazable>
        </section>
      )}

      {plan.avisos.length > 0 && (
        <Aviso tono="advertencia" titulo="Partes del archivo que no se pudieron leer">
          <ul className="list-disc pl-5">
            {plan.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Aviso>
      )}
    </>
  );
}
