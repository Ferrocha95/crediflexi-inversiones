import type { FichaEjecutivo, SeccionEquipo as DatosSeccionEquipo } from "../../aplicacion/inicio/equipoSemana";
import type { EstadoTarjetaPlan, EstadoTarjetaProyeccion } from "../../aplicacion/inicio/tarjetasPlan";
import { Aviso } from "../ui/Aviso";

/*
 * Vista de equipo, tramo T3 (C:\dev\informes\vista_equipo_plan.md): sección
 * «Tu equipo esta semana» de Inicio, en SOLO LECTURA (sin formularios, botones
 * ni enlaces para editar, A6). Solo presenta lo que arma seccionEquipo (T1):
 * - gerente: una ficha compacta por ejecutivo de su cadena de mando (A5);
 * - director: sucursal arriba y gerente debajo (A3), con «Sin gerente
 *   asignado» al final de la sucursal;
 * - el desglose de la proyección va plegado (<details>), con «N inversionistas»
 *   como resumen;
 * - los textos de cada estado son los de las tarjetas propias de Inicio.
 */

type Nivel = "h3" | "h5";

function PlanCompacto({ plan }: { readonly plan: EstadoTarjetaPlan }) {
  if (plan.estado === "error") {
    return (
      <Aviso role="alert" tono="error" titulo="No se pudo leer el plan de hoy">
        {plan.mensaje}
      </Aviso>
    );
  }
  if (plan.estado === "sin_plan_enviado") return <p className="text-sm text-hielo">No hay plan enviado para esta semana.</p>;
  if (plan.estado === "sin_bloques_hoy") return <p className="text-sm text-hielo">No hay actividades planeadas para hoy.</p>;
  return (
    <ol className="flex flex-col gap-1 text-sm">
      {plan.bloques.map((b) => (
        <li key={b.hora} className="flex flex-wrap gap-x-2">
          <span className="font-bold text-hielo">{b.hora}</span>
          <span className="font-semibold">{b.donde}</span>
          <span className="min-w-0">{b.que}</span>
        </li>
      ))}
    </ol>
  );
}

function ProyeccionCompacta({ proyeccion }: { readonly proyeccion: EstadoTarjetaProyeccion }) {
  if (proyeccion.estado === "error") {
    return (
      <Aviso role="alert" tono="error" titulo="No se pudo leer la proyección de la semana">
        {proyeccion.mensaje}
      </Aviso>
    );
  }
  if (proyeccion.estado === "sin_datos") return <p className="text-sm text-hielo">Sin datos: no hay una proyección enviada para esta semana.</p>;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-xl font-extrabold text-verde">{proyeccion.total}</p>
      <details>
        <summary className="cursor-pointer text-hielo">{proyeccion.detalle}</summary>
        <ul className="mt-1 flex flex-col gap-1">
          {proyeccion.desglose.map((l, i) => (
            <li key={i} className="flex justify-between gap-3">
              <span className="min-w-0">{l.inversionista}</span>
              <span className="font-semibold">{l.cantidad}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Ficha({ ficha, Titulo }: { readonly ficha: FichaEjecutivo; readonly Titulo: Nivel }) {
  return (
    <li className="vidrio flex flex-col gap-3 rounded-2xl p-4">
      <Titulo className="text-lg font-bold">{ficha.nombre}</Titulo>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-hielo-tenue">Plan de hoy</p>
        <PlanCompacto plan={ficha.plan} />
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-hielo-tenue">Proyección de la semana</p>
        <ProyeccionCompacta proyeccion={ficha.proyeccion} />
      </div>
    </li>
  );
}

const REJILLA = "grid gap-4 md:grid-cols-2 xl:grid-cols-3";

export function SeccionEquipo({ datos }: { readonly datos: DatosSeccionEquipo }) {
  return (
    <section aria-labelledby="titulo-equipo" className="flex flex-col gap-4">
      <h2 id="titulo-equipo" className="text-2xl font-bold">
        Tu equipo esta semana
      </h2>
      {datos.estado === "error" && <Aviso role="alert" tono="error" titulo={datos.mensaje} />}
      {datos.estado === "vacio" && <p className="text-hielo">{datos.mensaje}</p>}
      {datos.estado === "gerente" && (
        <ul className={REJILLA}>
          {datos.ejecutivos.map((f) => (
            <Ficha key={f.id} ficha={f} Titulo="h3" />
          ))}
        </ul>
      )}
      {datos.estado === "director" &&
        datos.sucursales.map((s) => (
          <div key={s.id} className="flex flex-col gap-3">
            <h3 className="text-xl font-bold">{s.nombre}</h3>
            {s.gerentes.map((g) => (
              <div key={g.gerente?.id ?? "sin-gerente"} className="flex flex-col gap-3">
                <h4 className="text-lg font-semibold text-hielo">{g.gerente?.nombre ?? "Sin gerente asignado"}</h4>
                <ul className={REJILLA}>
                  {g.ejecutivos.map((f) => (
                    <Ficha key={f.id} ficha={f} Titulo="h5" />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
    </section>
  );
}
