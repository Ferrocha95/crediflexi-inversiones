import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { puedeVerPlanSemanal } from "../../../aplicacion/planSemanal/acceso";
import { calcularAvance } from "../../../aplicacion/planSemanal/avance";
import {
  AVISO_SEMANA_PROPIA,
  elegirSemana,
  notaSemanaDelPlan,
  opcionesSelector,
  puedeEditarSeccion,
  tieneSemanaPropia,
  textoEstasEditando,
  textoUltimoCambio,
  ultimoCambio,
  type Cambio,
} from "../../../aplicacion/planSemanal/equipo";
import { armarProyeccion, semanaDelPlan } from "../../../aplicacion/planSemanal/proyeccion";
import { armarRejilla } from "../../../aplicacion/planSemanal/plan";
import { fechaDeTextoIso } from "../../../aplicacion/fecha";
import { formatearPesos } from "../../../domain/comun/formato";
import { ROUND_HALF_UP } from "../../../domain/comun/decimal";
import { BotonCopiarSemana, BotonVersionNuevaPlan } from "../../../componentes/planSemanal/BotonCopiarSemana";
import { BotonVersionNueva } from "../../../componentes/planSemanal/BotonVersionNueva";
import { ProveedorEdicionProyeccion } from "../../../componentes/planSemanal/EdicionProyeccion";
import { FormularioProyeccion } from "../../../componentes/planSemanal/FormularioProyeccion";
import { RejillaPlanEditable } from "../../../componentes/planSemanal/RejillaPlanEditable";
import { SelectorDuenoProyeccion } from "../../../componentes/planSemanal/SelectorDuenoProyeccion";
import { TablaPlanGuardado } from "../../../componentes/planSemanal/TablaPlanGuardado";
import { TablaProyeccionGuardada } from "../../../componentes/planSemanal/TablaProyeccionGuardada";
import { Aviso } from "../../../componentes/ui/Aviso";
import { leerPlanSemanal, type PlanSemanal } from "../../../servidor/excel/planSemanal";
import { leerParametrosPlan, leerParametrosProyeccion } from "../../../servidor/parametros";
import { listarEquipoEditable, nombresDeUsuarios } from "../../../servidor/planSemanal/equipo";
import { leerVersionesPlan, MENSAJE_ERROR_LECTURA_PLAN } from "../../../servidor/planSemanal/plan";
import {
  leerVersiones,
  listarDuenosVisibles,
  listarProspectosElegibles,
  MENSAJE_ERROR_LECTURA_PROYECCION,
} from "../../../servidor/planSemanal/proyeccion";
import { exigirUsuario, type UsuarioSesion } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";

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
 * Rebanada 1, «Proyección guardada» (10/12/2026): la sección Proyección ya no
 * sale del archivo de ejemplo sino de la base, para la semana del plan (la
 * siguiente, la que se manda el viernes). Solo el dueño la edita; su gerente y
 * el Director Regional de su organización la ven.
 * Rebanada 2, «Plan semanal guardado» (10/12/2026): el plan de lunes a viernes
 * tampoco sale ya del archivo de ejemplo: se guarda en la base, con las listas y
 * horas de la semilla. Mismas reglas de quién edita y quién ve.
 * Rebanada 4, «Edición del equipo» (14/12/2026): el gerente y el director
 * también editan la semana de su equipo editable (aunque el ejecutivo aún no
 * tenga versión); solo el dueño la envía el viernes. Cada versión dice quién
 * hizo el último cambio.
 * La meta es mensual (confirmado con Félix, 2/12/2026); no se deriva una meta
 * semanal. Que meta y captado vengan en esa hoja sigue siendo un SUPUESTO de
 * formato (FORMATOS_EXCEL.md §5); lo captado deberá salir de Cartera.
 */
export default async function PaginaPlanSemanal({
  searchParams,
}: {
  searchParams: Promise<{ ejecutivo?: string | string[] }>;
}) {
  const usuario = await exigirUsuario();
  // Decisión 1 (15/12/2026): el externo no tiene Plan semanal ni Proyección.
  if (!puedeVerPlanSemanal(usuario)) redirect("/");
  await connection();

  const [resultado, { ejecutivo }] = await Promise.all([leerPlanSemanal(), searchParams]);
  const pedido = typeof ejecutivo === "string" ? ejecutivo : undefined;
  const proyeccion = <SeccionProyeccion usuario={usuario} pedido={pedido} />;
  const planGuardado = <SeccionPlan usuario={usuario} pedido={pedido} />;

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Plan semanal y proyección</h1>

      <Aviso tono="info" titulo="Datos de ejemplo (sintéticos)">
        La meta mensual y lo captado salen de un archivo de ejemplo con nombres y montos inventados; todavía no se
        conectan al archivo real ni se actualizan solos, y la hoja de la meta y lo captado tiene un formato por
        confirmar. La proyección semanal y el plan de lunes a viernes sí se guardan en el sistema.
      </Aviso>

      {resultado.ok ? (
        <Contenido plan={resultado.plan} proyeccion={proyeccion} planGuardado={planGuardado} />
      ) : (
        <>
          <Aviso role="alert" tono="error" titulo="No se pudo leer el archivo de plan semanal">
            {resultado.mensaje}
          </Aviso>
          {proyeccion}
          {planGuardado}
        </>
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

function Contenido({
  plan,
  proyeccion,
  planGuardado,
}: {
  readonly plan: PlanSemanal;
  readonly proyeccion: ReactNode;
  readonly planGuardado: ReactNode;
}) {
  const avance = plan.meta !== null ? calcularAvance(plan.meta, plan.captadoPorDia) : null;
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

      {proyeccion}

      {planGuardado}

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

/** Roles con selector «Ejecutivo»: editan la semana de su equipo y ven, de solo lectura, la de los demás visibles. */
const REVISAN = new Set(["GERENTE", "DIRECTOR_REGIONAL"]);

type ClienteSesion = Awaited<ReturnType<typeof crearClienteServidor>>;

/**
 * 3. De quién es la semana que se muestra (rebanada 4, tramo 3): el equipo
 * editable completo y los visibles de solo lectura, leídos con la sesión, y la
 * elección de ?ejecutivo= sobre esas opciones (un id que no salió de la base no
 * se acepta). Si una lectura falla, el error sube a la sección.
 */
async function leerSemanaElegida(cliente: ClienteSesion, usuario: UsuarioSesion, pedido: string | undefined, lunes: string) {
  const revisa = REVISAN.has(usuario.rol);
  const [equipo, visibles] = revisa
    ? await Promise.all([listarEquipoEditable(cliente, usuario), listarDuenosVisibles(cliente, usuario.id, lunes)])
    : [[], []];
  const opciones = opcionesSelector(equipo, visibles);
  return { revisa, opciones, elegida: elegirSemana(usuario, pedido, opciones) };
}

/** El último cambio de la versión y los nombres que la sesión deja leer (nunca lanza error). */
async function leerUltimoCambio(cliente: ClienteSesion, usuario: UsuarioSesion, cambios: readonly Cambio[] | undefined) {
  const cambio = ultimoCambio(cambios ?? []);
  const nombres =
    cambio?.por && cambio.por !== usuario.id ? await nombresDeUsuarios(cliente, [cambio.por]) : new Map<string, string>();
  return { cambio, nombres };
}

/**
 * Sección «Proyección» (destino del menú: /plan-semanal#proyeccion). Semana del
 * plan, versiones de la persona elegida (la propia por omisión) y, si es un
 * borrador propio o de alguien del equipo, el formulario y la tabla editable.
 */
async function SeccionProyeccion({ usuario, pedido }: { readonly usuario: UsuarioSesion; readonly pedido: string | undefined }) {
  const semana = semanaDelPlan(new Date());
  const encabezado = (
    <>
      <h2 id="titulo-proyeccion" className="text-2xl font-bold tracking-tight">
        Proyección semanal
      </h2>
      <p className="text-hielo">
        Semana del plan: del {fechaDeTextoIso(semana.lunes)} al {fechaDeTextoIso(semana.viernes)} {notaSemanaDelPlan(usuario.rol)}.
      </p>
    </>
  );

  let datos;
  try {
    const cliente = await crearClienteServidor();
    const { revisa, opciones, elegida } = await leerSemanaElegida(cliente, usuario, pedido, semana.lunes);
    const [versiones, prospectos, parametros] = await Promise.all([
      leerVersiones(cliente, elegida.id, semana.lunes),
      elegida.propia || elegida.enEquipo ? listarProspectosElegibles(cliente, elegida.id) : Promise.resolve([]),
      leerParametrosProyeccion(),
    ]);
    const { cambio, nombres } = await leerUltimoCambio(cliente, usuario, versiones.at(-1)?.cambios);
    datos = { revisa, opciones, elegida, versiones, prospectos, parametros, cambio, nombres };
  } catch {
    return (
      <section id="proyeccion" aria-labelledby="titulo-proyeccion" className="flex scroll-mt-6 flex-col gap-3">
        {encabezado}
        <Aviso role="alert" tono="error" titulo="No se pudo leer la proyección">
          {MENSAJE_ERROR_LECTURA_PROYECCION}
        </Aviso>
      </section>
    );
  }

  const { revisa, opciones, elegida, versiones, prospectos, parametros, cambio, nombres } = datos;
  const { propia, enEquipo } = elegida;
  // Desde el 27/12/2026 (migración 20261227120000) el gerente y el director tienen
  // proyección propia; la guardia se queda para un rol sin semana propia (P-C-2).
  if (propia && !tieneSemanaPropia(usuario.rol)) {
    return (
      <section id="proyeccion" aria-labelledby="titulo-proyeccion" className="flex scroll-mt-6 flex-col gap-4">
        {encabezado}
        {revisa && <SelectorDuenoProyeccion opciones={opciones} actual="" />}
        <Aviso tono="info" titulo={AVISO_SEMANA_PROPIA.titulo}>
          {AVISO_SEMANA_PROPIA.detalle}
        </Aviso>
      </section>
    );
  }
  const ultima = versiones.at(-1);
  const anteriores = versiones.slice(0, -1).reverse();
  const editable = puedeEditarSeccion({ propia, enEquipo, estado: ultima?.estado ?? null });
  const filasUltima = ultima?.filas ?? [];
  // Solo en la semana de alguien del equipo; en la propia no se pasan.
  const ejecutivoId = propia ? undefined : elegida.id;
  const nombreDueno = propia ? undefined : (elegida.nombre ?? undefined);

  return (
    <section id="proyeccion" aria-labelledby="titulo-proyeccion" className="flex scroll-mt-6 flex-col gap-4">
      {encabezado}
      {revisa && <SelectorDuenoProyeccion opciones={opciones} actual={propia ? "" : elegida.id} />}
      {enEquipo && elegida.nombre !== null && (
        <Aviso tono="info" titulo={textoEstasEditando("proyeccion", elegida.nombre, semana)} />
      )}
      {ultima && (
        <p className="text-sm text-hielo">
          Versión {ultima.numero} · {ultima.estado === "enviada" ? "enviada, ya no cambia" : "borrador"}
        </p>
      )}
      {cambio && <p className="text-sm text-hielo">{textoUltimoCambio(cambio, usuario.id, nombres)}</p>}
      <ProveedorEdicionProyeccion>
        {editable &&
          (parametros.ok ? (
            <FormularioProyeccion
              ejecutivoId={ejecutivoId}
              nombreDueno={nombreDueno}
              prospectos={prospectos}
              opcionesCierre={parametros.valor.opcionesCierre}
              semana={semana}
              filas={filasUltima.map((f) => ({
                id: f.id,
                prospectoId: f.prospectoId,
                fecha: f.fecha,
                cantidad: f.cantidad.toFixed(2),
                cierre: f.cierre.toString(),
              }))}
            />
          ) : (
            <Aviso role="alert" tono="error" titulo="No se pudieron leer las opciones del % de cierre">
              {parametros.error.mensaje}
            </Aviso>
          ))}
        <TablaProyeccionGuardada vista={armarProyeccion(filasUltima)} editable={editable && parametros.ok} />
      </ProveedorEdicionProyeccion>
      {(propia || enEquipo) && ultima?.estado === "enviada" && <BotonVersionNueva ejecutivoId={ejecutivoId} />}
      {anteriores.map((v) => (
        <details key={v.id} className="rounded-xl border border-hielo/20 p-4">
          <summary className="cursor-pointer font-semibold">
            Versión {v.numero} ({v.estado === "enviada" ? "enviada" : "borrador"})
          </summary>
          <div className="mt-3">
            <TablaProyeccionGuardada vista={armarProyeccion(v.filas)} editable={false} titulo={`Tabla de la versión ${v.numero}`} />
          </div>
        </details>
      ))}
    </section>
  );
}

/**
 * Sección «Plan de lunes a viernes» (rebanada 2, id plan). Semana del plan,
 * versiones de la persona elegida en el selector «Ejecutivo» de la proyección
 * (la propia por omisión). La rejilla la edita el dueño o su superior mientras
 * sea borrador; quien solo la ve, de solo lectura.
 */
async function SeccionPlan({ usuario, pedido }: { readonly usuario: UsuarioSesion; readonly pedido: string | undefined }) {
  const semana = semanaDelPlan(new Date());
  const encabezado = (
    <h2 id="titulo-plan" className="text-2xl font-bold tracking-tight">
      Plan de lunes a viernes
    </h2>
  );

  let datos;
  try {
    const cliente = await crearClienteServidor();
    const { elegida } = await leerSemanaElegida(cliente, usuario, pedido, semana.lunes);
    const [versiones, parametros] = await Promise.all([leerVersionesPlan(cliente, elegida.id, semana.lunes), leerParametrosPlan()]);
    const { cambio, nombres } = await leerUltimoCambio(cliente, usuario, versiones.at(-1)?.cambios);
    datos = { elegida, versiones, parametros, cambio, nombres };
  } catch {
    return (
      <section id="plan" aria-labelledby="titulo-plan" className="flex scroll-mt-6 flex-col gap-3">
        {encabezado}
        <Aviso role="alert" tono="error" titulo="No se pudo leer el plan semanal">
          {MENSAJE_ERROR_LECTURA_PLAN}
        </Aviso>
      </section>
    );
  }

  const { elegida, versiones, parametros, cambio, nombres } = datos;
  if (!parametros.ok) {
    return (
      <section id="plan" aria-labelledby="titulo-plan" className="flex scroll-mt-6 flex-col gap-3">
        {encabezado}
        <Aviso role="alert" tono="error" titulo="No se pudieron leer las listas del plan">
          {parametros.error.mensaje}
        </Aviso>
      </section>
    );
  }

  const { lugares, tareas, horas } = parametros.valor;
  const { propia, enEquipo } = elegida;
  // Desde el 27/12/2026 (migración 20261227120000) el gerente y el director tienen
  // plan propio; la guardia se queda para un rol sin semana propia (P-C-2).
  if (propia && !tieneSemanaPropia(usuario.rol)) {
    return (
      <section id="plan" aria-labelledby="titulo-plan" className="flex scroll-mt-6 flex-col gap-3">
        {encabezado}
        <Aviso tono="info" titulo={AVISO_SEMANA_PROPIA.titulo}>
          {AVISO_SEMANA_PROPIA.detalle}
        </Aviso>
      </section>
    );
  }
  const ultima = versiones.at(-1);
  const anteriores = versiones.slice(0, -1).reverse();
  const editable = puedeEditarSeccion({ propia, enEquipo, estado: ultima?.estado ?? null });
  // Solo en la semana de alguien del equipo; en la propia no se pasan.
  const ejecutivoId = propia ? undefined : elegida.id;
  const nombreDueno = propia ? undefined : (elegida.nombre ?? undefined);
  const rejilla = armarRejilla(semana, horas, ultima?.bloques ?? []);

  return (
    <section id="plan" aria-labelledby="titulo-plan" className="flex scroll-mt-6 flex-col gap-4">
      {encabezado}
      <p className="text-hielo">
        {propia ? "Tu plan" : `Plan de ${elegida.nombre}`} para la semana del {fechaDeTextoIso(semana.lunes)} al{" "}
        {fechaDeTextoIso(semana.viernes)}. Cada bloque va libre o con ¿dónde? y qué.
      </p>
      {enEquipo && elegida.nombre !== null && <Aviso tono="info" titulo={textoEstasEditando("plan", elegida.nombre, semana)} />}
      {ultima && (
        <p className="text-sm text-hielo">
          Versión {ultima.numero} · {ultima.estado === "enviada" ? "enviada, ya no cambia" : "borrador"}
        </p>
      )}
      {cambio && <p className="text-sm text-hielo">{textoUltimoCambio(cambio, usuario.id, nombres)}</p>}
      {editable ? (
        <>
          <BotonCopiarSemana ejecutivoId={ejecutivoId} nombreDueno={nombreDueno} />
          <RejillaPlanEditable
            ejecutivoId={ejecutivoId}
            key={ultima?.id ?? "nueva"}
            rejilla={rejilla}
            lugares={lugares}
            tareas={tareas}
          />
        </>
      ) : ultima === undefined ? (
        <p className="text-hielo">Todavía no hay plan guardado para esta semana.</p>
      ) : (
        <TablaPlanGuardado rejilla={rejilla} />
      )}
      {rejilla.fueraDeRejilla.length > 0 && (
        <Aviso tono="advertencia" titulo="Bloques fuera de la rejilla">
          {rejilla.fueraDeRejilla.length === 1 ? "Un bloque guardado no cabe" : `${rejilla.fueraDeRejilla.length} bloques guardados no caben`} en
          las horas actuales del plan; se conservan en la base.
        </Aviso>
      )}
      {(propia || enEquipo) && ultima?.estado === "enviada" && <BotonVersionNuevaPlan ejecutivoId={ejecutivoId} />}
      {anteriores.map((v) => (
        <details key={v.id} className="rounded-xl border border-hielo/20 p-4">
          <summary className="cursor-pointer font-semibold">
            Versión {v.numero} del plan ({v.estado === "enviada" ? "enviada" : "borrador"})
          </summary>
          <div className="mt-3">
            <TablaPlanGuardado rejilla={armarRejilla(semana, horas, v.bloques)} titulo={`Tabla del plan, versión ${v.numero}`} />
          </div>
        </details>
      ))}
    </section>
  );
}
