"use client";

import { useState, useTransition } from "react";
import { guardarBloque } from "../../app/(app)/plan-semanal/acciones";
import type { RejillaPlan } from "../../aplicacion/planSemanal/plan";
import { fechaDeTextoIso } from "../../aplicacion/fecha";
import { Aviso } from "../ui/Aviso";
import { horaVisible, nombreDia } from "./diasPlan";

interface ValorCelda {
  readonly donde: string;
  readonly que: string;
}

const clave = (fecha: string, hora: string) => `${fecha}|${hora}`;

const CLASE_SELECTOR =
  "w-full min-h-11 cursor-pointer rounded-lg border border-hielo/30 bg-marino-alto px-2 text-sm text-blanco focus-visible:outline-2 focus-visible:outline-hielo";

/**
 * Rejilla del dueño (rebanada 2): lunes a viernes × las horas de la semilla, con
 * dos selectores nativos por bloque (¿DÓNDE? y QUÉ, listas de la semilla). Cada
 * celda se guarda sola cuando tiene los dos valores, o se libera cuando los dos
 * quedan vacíos. El resultado se anuncia en una región aria-live. En el celular
 * se ve un día a la vez.
 */
export function RejillaPlanEditable({
  rejilla,
  lugares,
  tareas,
  ejecutivoId,
}: {
  readonly rejilla: RejillaPlan;
  readonly lugares: readonly string[];
  readonly tareas: readonly string[];
  /**
   * Solo cuando el superior edita el plan de alguien de su equipo (rebanada 4,
   * tramo 3): se manda al guardar cada bloque. En el propio no se pasa.
   */
  readonly ejecutivoId?: string;
}) {
  const [valores, setValores] = useState<Record<string, ValorCelda>>(() => {
    const inicial: Record<string, ValorCelda> = {};
    for (const f of rejilla.filas) for (const c of f.celdas) inicial[clave(c.fecha, c.hora)] = { donde: c.donde ?? "", que: c.que ?? "" };
    return inicial;
  });
  const [dia, setDia] = useState(0);
  const [estado, setEstado] = useState<{ readonly tono: "ok" | "error"; readonly texto: string } | null>(null);
  const [, iniciar] = useTransition();

  const cambiar = (fecha: string, hora: string, etiqueta: string, campo: keyof ValorCelda, valor: string) => {
    const k = clave(fecha, hora);
    const nuevo = { ...valores[k], [campo]: valor };
    setValores((v) => ({ ...v, [k]: nuevo }));
    const nombre = `${nombreDia(etiqueta)} ${horaVisible(hora)}`;
    const completo = nuevo.donde !== "" && nuevo.que !== "";
    const vacio = nuevo.donde === "" && nuevo.que === "";
    if (!completo && !vacio) {
      setEstado({ tono: "ok", texto: `${nombre}: falta ${nuevo.donde === "" ? "¿dónde?" : "qué"} para guardar el bloque.` });
      return;
    }
    iniciar(async () => {
      const r =
        ejecutivoId === undefined
          ? await guardarBloque({ fecha, hora, donde: nuevo.donde, que: nuevo.que })
          : await guardarBloque({ fecha, hora, donde: nuevo.donde, que: nuevo.que }, ejecutivoId);
      if (r.ok) setEstado({ tono: "ok", texto: vacio ? `${nombre}: bloque libre.` : `${nombre}: guardado.` });
      else setEstado({ tono: "error", texto: `${nombre}: ${Object.values(r.errores)[0] ?? r.mensaje}` });
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 sm:hidden">
        <span className="font-semibold">Día</span>
        <select className={CLASE_SELECTOR} value={dia} onChange={(e) => setDia(Number(e.target.value))}>
          {rejilla.dias.map((d, i) => (
            <option key={d.fecha} value={i}>
              {nombreDia(d.etiqueta)} {fechaDeTextoIso(d.fecha)}
            </option>
          ))}
        </select>
      </label>

      <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label="Rejilla editable del plan semanal">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">Plan semanal por hora y día; cada bloque con ¿dónde? y qué</caption>
          <thead>
            <tr className="border-b border-hielo/25 text-hielo">
              <th scope="col" className="py-2 pr-3 font-semibold">Hora</th>
              {rejilla.dias.map((d, i) => (
                <th key={d.fecha} scope="col" className={`py-2 pr-3 font-semibold whitespace-nowrap ${i === dia ? "" : "hidden sm:table-cell"}`}>
                  {d.etiqueta} {fechaDeTextoIso(d.fecha)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rejilla.filas.map((f) => (
              <tr key={f.hora} className="border-b border-hielo/10 align-top">
                <th scope="row" className="py-2 pr-3 font-semibold whitespace-nowrap">{horaVisible(f.hora)}</th>
                {f.celdas.map((c, i) => {
                  const etiqueta = rejilla.dias[i].etiqueta;
                  const nombre = `${nombreDia(etiqueta)} ${horaVisible(c.hora)}`;
                  const v = valores[clave(c.fecha, c.hora)];
                  return (
                    <td key={c.fecha} className={`min-w-40 py-2 pr-3 ${i === dia ? "" : "hidden sm:table-cell"}`}>
                      <div className="flex flex-col gap-1">
                        <select
                          aria-label={`${nombre}, ¿dónde?`}
                          className={CLASE_SELECTOR}
                          value={v.donde}
                          onChange={(e) => cambiar(c.fecha, c.hora, etiqueta, "donde", e.target.value)}
                        >
                          <option value="">¿Dónde? (libre)</option>
                          {lugares.map((l) => (
                            <option key={l} value={l}>
                              {l}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`${nombre}, qué`}
                          className={CLASE_SELECTOR}
                          value={v.que}
                          onChange={(e) => cambiar(c.fecha, c.hora, etiqueta, "que", e.target.value)}
                        >
                          <option value="">Qué (libre)</option>
                          {tareas.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p role="status" aria-live="polite" className="text-sm text-hielo">
        {estado?.tono === "ok" ? estado.texto : ""}
      </p>
      {estado?.tono === "error" && <Aviso role="alert" tono="error" titulo={estado.texto} />}
    </div>
  );
}
