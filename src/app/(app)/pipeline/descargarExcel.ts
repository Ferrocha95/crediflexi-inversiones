import { TIPO_XLSX } from "../../../aplicacion/excel/archivo";
import { TEXTOS } from "./textosPantalla";

export type ResultadoDescarga =
  | { readonly ok: true }
  | { readonly ok: false; readonly sesionExpirada: true }
  | { readonly ok: false; readonly sesionExpirada: false; readonly mensaje: string };

/**
 * Pide GET /pipeline/excel con la consulta dada (semana y, para un superior,
 * ejecutivo) y descarga el archivo con el nombre que manda el servidor. La usan
 * el pipeline y el envío del viernes.
 */
export function descargarExcelPipeline(consulta: URLSearchParams): Promise<ResultadoDescarga> {
  return descargarExcel("/pipeline/excel", consulta, "PIPELINE.xlsx");
}

/**
 * Pide una ruta que responde un .xlsx (GET /pipeline/excel o
 * /plan-semanal/excel) y lo descarga con el nombre que manda el servidor. Se
 * pide con fetch para mostrar los errores en la pantalla en vez de navegar a una
 * página de error. Solo en el navegador.
 */
export async function descargarExcel(ruta: string, consulta: URLSearchParams, nombrePorOmision: string): Promise<ResultadoDescarga> {
  try {
    const r = await fetch(`${ruta}?${consulta.toString()}`);
    if (r.status === 401) return { ok: false, sesionExpirada: true };
    if (!r.ok || r.headers.get("content-type") !== TIPO_XLSX) {
      const cuerpo = (await r.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, sesionExpirada: false, mensaje: cuerpo?.error ?? TEXTOS.importarFalla };
    }
    const nombre = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? nombrePorOmision;
    const url = URL.createObjectURL(await r.blob());
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = nombre;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true };
  } catch {
    return { ok: false, sesionExpirada: false, mensaje: TEXTOS.importarFalla };
  }
}
