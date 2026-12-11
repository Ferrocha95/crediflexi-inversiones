import { envioDeLaSemana } from "../envio/envio";
import { estadoEnvioPlanYProyeccion, type EntradaEstadoEnvio } from "../envio/planYProyeccion";
import { revisarEnvio } from "../envio/revision";
import { estadoArchivos, type EstadoArchivo } from "../envio/vista";
import { contarPorEstatus, type ProspectoFila } from "../pipeline/filtros";
import { estatusEnPantalla } from "../pipeline/normalizar";

/**
 * Datos de las tarjetas reales de Inicio (Sprint 2b, etapa E). Es pura: recibe
 * los prospectos activos que el usuario ve (RLS) y "hoy" en la Ciudad de México.
 * - Pipeline por estatus: todos los activos visibles, como la barra del
 *   pipeline sin filtro (un superior ve también los de su equipo).
 * - Seguimientos de hoy y envío del viernes: solo los prospectos propios.
 * - Vencidos (decisión de Fernando, 17/11/2026): seguimiento propio con fecha
 *   anterior a hoy, en INTERESADO o INTERMITENTE; los NO INTERESADO no cuentan.
 * - En el envío, el pipeline propio solo puede estar "listo" o "con_avisos";
 *   plan y proyección (rebanada 3) sale de las versiones propias de la semana
 *   del plan: "listo" con las dos enviadas, si no "pendiente".
 * Las demás tarjetas siguen en "Próximamente": no hay datos para ellas.
 */

type EstatusEnPantalla = "INTERESADO" | "INTERMITENTE" | "NO INTERESADO";

export interface ResumenInicio {
  readonly conteos: Readonly<Record<EstatusEnPantalla, number>>;
  readonly seguimientos: {
    readonly filas: readonly { readonly id: string; readonly nombre: string; readonly estatus: EstatusEnPantalla; readonly nota: string }[];
    readonly vencidos: number;
  };
  readonly envio: { readonly fecha: string; readonly archivos: readonly { readonly nombre: string; readonly estado: EstadoArchivo }[] };
}

export interface EntradaResumen {
  readonly activos: readonly ProspectoFila[];
  readonly usuarioId: string;
  /** AAAA-MM-DD en la Ciudad de México. */
  readonly hoy: string;
  readonly diasAvisoSeguimiento: number;
  /** Versiones propias de plan y proyección de la semana del plan; sin ellas, el archivo queda pendiente. */
  readonly versionesPlan?: EntradaEstadoEnvio;
}

const SIN_COMENTARIOS = "Sin comentarios.";

export function resumenInicio({ activos, usuarioId, hoy, diasAvisoSeguimiento, versionesPlan }: EntradaResumen): ResumenInicio {
  const c = contarPorEstatus(activos);
  const propios = activos.filter((p) => p.ejecutivoId === usuarioId);

  const filas = propios
    .filter((p) => p.seguimiento === hoy)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es-MX"))
    .map((p) => ({
      id: p.id,
      nombre: p.nombre,
      estatus: estatusEnPantalla(p.estatus) as EstatusEnPantalla,
      nota: p.comentarios.trim() === "" ? SIN_COMENTARIOS : p.comentarios,
    }));

  const vencidos = propios.filter((p) => p.seguimiento !== null && p.seguimiento < hoy && p.estatus !== "NO_INTERESADO").length;

  const envio = envioDeLaSemana(hoy);
  const revision = revisarEnvio(propios, { hoy, diasAvisoSeguimiento });

  return {
    conteos: { INTERESADO: c.INTERESADO, INTERMITENTE: c.INTERMITENTE, "NO INTERESADO": c.NO_INTERESADO },
    seguimientos: { filas, vencidos },
    envio: {
      fecha: envio.fecha,
      // Con revisión, el pipeline solo puede salir "listo" o "con_avisos".
      archivos: estadoArchivos(envio, revision, estadoEnvioPlanYProyeccion(versionesPlan ?? { plan: [], proyeccion: [] })).map((a) => ({
        nombre: a.nombre,
        estado: a.estado,
      })),
    },
  };
}
