import { Decimal } from "../../domain/comun/decimal";
import { formatearPesos, formatearPorcentaje } from "../../domain/comun/formato";

/**
 * Parámetros editables, versión básica/visual (1/12/2026): arma, desde la semilla
 * versionada (seed/parametros_iniciales.json), la vista de SOLO LECTURA de
 * /parametros. Es pura y no decide nada: muestra lo que la app usa hoy. Si una
 * parte de la semilla no tiene la forma esperada, esa sección dice que no se pudo
 * leer en vez de inventar un valor.
 */

export interface FilaParametro {
  readonly nombre: string;
  readonly valor: string;
  readonly descripcion: string;
}

export interface TablaTasas {
  readonly titulo: string;
  readonly descripcion: string;
  readonly plazos: readonly number[];
  /** Una fila por tramo: el rango y la tasa de cada plazo (mensual / al final del plazo). */
  readonly filas: readonly { readonly tramo: string; readonly tasas: readonly string[] }[];
}

export interface SeccionParametros {
  readonly clave: string;
  readonly titulo: string;
  readonly filas: readonly FilaParametro[];
  readonly tablas: readonly TablaTasas[];
  /** Si la sección no se pudo leer, el motivo (y no hay filas ni tablas). */
  readonly error?: string;
}

export interface VistaParametros {
  readonly version: string;
  readonly secciones: readonly SeccionParametros[];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const pct = (v: unknown) => formatearPorcentaje(new Decimal(String(v)));
const pesos = (v: unknown) => formatearPesos(new Decimal(String(v)));
const miles = (n: number) => n.toLocaleString("en-US");
const entidad = (clave: string) => clave.replace(/_/g, " ");

function rango(desde: unknown, hasta: unknown, moneda: "MXN" | "USD"): string {
  const signo = moneda === "MXN" ? "$" : "";
  const sufijo = moneda === "USD" ? " USD" : "";
  if (typeof desde !== "number") throw new Error("tramo sin «desde»");
  return hasta === null || hasta === undefined
    ? `Desde ${signo}${miles(desde)}${sufijo}`
    : `${signo}${miles(desde)} a ${signo}${miles(hasta as number)}${sufijo}`;
}

function tablaDeTramos(
  titulo: string,
  descripcion: string,
  tramos: readonly { desde: unknown; hasta: unknown; mensual: Json; final: Json }[],
  moneda: "MXN" | "USD",
): TablaTasas {
  const plazos = Object.keys(tramos[0]?.mensual ?? {})
    .map(Number)
    .filter((n) => Number.isInteger(n))
    .sort((a, b) => a - b);
  return {
    titulo,
    descripcion,
    plazos,
    filas: tramos.map((t) => ({
      tramo: rango(t.desde, t.hasta, moneda),
      tasas: plazos.map((p) => `${pct(t.mensual[String(p)])} / ${pct(t.final[String(p)])}`),
    })),
  };
}

function seccion(clave: string, titulo: string, armar: () => { filas?: FilaParametro[]; tablas?: TablaTasas[] }): SeccionParametros {
  try {
    const { filas = [], tablas = [] } = armar();
    return { clave, titulo, filas, tablas };
  } catch {
    return { clave, titulo, filas: [], tablas: [], error: "Esta parte de la semilla no tiene la forma esperada; no se muestra." };
  }
}

export function armarVistaParametros(semilla: unknown): VistaParametros {
  const s = obj(semilla) ?? {};
  const version = typeof s.version === "string" ? s.version : "desconocida";

  const tasas = seccion("tasas", "Tasas de interés", () => {
    const mxn = obj(s.tasas_mxn)!;
    const tramosMxn = (mxn.tramos as Json[]).map((t) => ({ desde: t.desde, hasta: t.hasta, mensual: obj(t.mensual)!, final: obj(t.final_del_plazo)! }));
    const usd = obj(s.tasas_usd)!;
    const m = usd.mensual as Json[];
    const f = usd.final_del_plazo as Json[];
    const tramosUsd = m.map((t, i) => ({ desde: t.desde, hasta: t.hasta, mensual: t, final: f[i] }));
    return {
      tablas: [
        tablaDeTramos(
          "En pesos (MXN)",
          `Tasa anual por monto y plazo: pago mensual / al final del plazo. Aplica a ${(mxn.aplica_a_entidades as string[]).map(entidad).join(" y ")}.`,
          tramosMxn,
          "MXN",
        ),
        tablaDeTramos(
          "En dólares (USD)",
          `Tasa anual por monto y plazo: pago mensual / al final del plazo. Aplica a ${(usd.aplica_a_entidades as string[]).map(entidad).join(" y ")}.`,
          tramosUsd,
          "USD",
        ),
      ],
    };
  });

  const plazosYMontos = seccion("plazos", "Plazos y montos", () => {
    const tramos = obj(s.tasas_mxn)!.tramos as Json[];
    const usd = (obj(s.tasas_usd)!.mensual as Json[])[0];
    const plazos = tramos[0].plazos_disponibles as number[];
    const fecha = obj(obj(s.cotizador)!.fecha_inicio)!;
    return {
      filas: [
        { nombre: "Plazos disponibles", valor: plazos.map((p) => `${p} meses`).join(", "), descripcion: "Plazos que ofrece el cotizador." },
        { nombre: "Monto mínimo en pesos", valor: pesos(tramos[0].desde), descripcion: "Inicio del primer tramo de la tabla en pesos." },
        { nombre: "Monto mínimo en dólares", valor: `${miles(usd.desde as number)} USD`, descripcion: "Inicio del primer tramo de la tabla en dólares." },
        {
          nombre: "Fecha de inicio permitida",
          valor: `De ${fecha.dias_atras} días atrás a ${fecha.dias_adelante} días adelante`,
          descripcion: "Rango de la fecha de inicio en el cotizador, contado desde hoy.",
        },
      ],
    };
  });

  const metas = seccion("metas", "Metas y comisiones", () => {
    const p = obj(s.parametros)!;
    const metasMes = obj(p.metas_mensuales)!;
    const meta = (rol: string) => (metasMes[rol] === null ? "Sin meta" : pesos(metasMes[rol]));
    return {
      filas: [
        { nombre: "Meta mensual de Ejecutivo", valor: meta("EJECUTIVO"), descripcion: "Captación del mes para cumplir la meta." },
        { nombre: "Meta mensual de Gerente", valor: meta("GERENTE"), descripcion: "Se mide sobre su propia captación." },
        { nombre: "Meta mensual de Director Regional", valor: meta("DIRECTOR_REGIONAL"), descripcion: "Hoy no tiene meta definida." },
        {
          nombre: "Umbral de desbloqueo",
          valor: pct(obj(p.desbloqueo)!.umbral),
          descripcion: "Parte de la meta (en captación nueva) que desbloquea la comisión del mes.",
        },
        { nombre: "Monto mínimo con comisión", valor: pesos(p.monto_minimo_comision), descripcion: "Inversiones menores no pagan comisión." },
        { nombre: "Nivel de comisión vigente", valor: String(p.nivel_vigente), descripcion: "Tabla de comisión que se aplica hoy." },
        { nombre: "Bono de gerente", valor: pct(obj(p.bono_gerente)!.porcentaje), descripcion: "Sobre la comisión N1 de las inversiones de su equipo." },
        { nombre: "Comisión por red externa", valor: pct(obj(p.red_externa)!.porcentaje), descripcion: "Sobre la comisión N1 de las inversiones de sus externos." },
        {
          nombre: "Metas por sucursal o por ejecutivo",
          valor: "Pendiente",
          descripcion: "No existen todavía: hoy la meta es por rol. Falta definir si se agregan y quién las fija.",
        },
      ],
    };
  });

  const seguimiento = seccion("seguimiento", "Pipeline y cartera", () => ({
    filas: [
      {
        nombre: "Aviso de seguimiento antiguo",
        valor: `${obj(s.pipeline)!.dias_aviso_seguimiento} días`,
        descripcion: "Una fecha de seguimiento más antigua que esto avisa (sin bloquear).",
      },
      {
        nombre: "Cortes de vencimiento de la cartera",
        valor: (obj(s.cartera)!.cortes_vencimiento_dias as number[]).map((d) => `${d}`).join(", ") + " días",
        descripcion: "Grupos de la pantalla Cartera por días para vencer.",
      },
    ],
  }));

  return { version, secciones: [tasas, plazosYMontos, metas, seguimiento] };
}
