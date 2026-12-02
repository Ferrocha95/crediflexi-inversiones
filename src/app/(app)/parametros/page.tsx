import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { armarVistaParametros, type SeccionParametros } from "../../../aplicacion/parametros/vista";
import { puedeAdministrarCuentas } from "../../../componentes/estructura/navegacion";
import { Aviso } from "../../../componentes/ui/Aviso";
import { leerSemillaCruda } from "../../../servidor/parametros";
import { exigirUsuario } from "../../../servidor/sesion";

export const metadata: Metadata = {
  title: "Parámetros · Crediflexi Inversiones",
};

/**
 * Parámetros editables, versión básica/visual (1/12/2026, para la reunión con
 * Félix): muestra en SOLO LECTURA los parámetros que la app usa hoy, leídos de la
 * semilla versionada (seed/parametros_iniciales.json). No edita nada: la edición
 * real necesita tabla en la base, permisos y bitácora (PENDIENTES_TECNICOS.md).
 * La ven quienes administran (Director Regional o bandera Sistemas), con la misma
 * función que gobierna el menú; quién podrá EDITAR está por decidir.
 */
export default async function PaginaParametros() {
  const usuario = await exigirUsuario();
  if (!puedeAdministrarCuentas(usuario)) redirect("/");
  await connection();

  const semilla = await leerSemillaCruda();
  const vista = semilla.ok ? armarVistaParametros(semilla.valor) : null;

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Parámetros</h1>

      <Aviso tono="info" titulo="Vista preliminar: solo lectura, edición aún no conectada">
        Estos son los parámetros que la app usa hoy (semilla versionada{vista ? ` ${vista.version}` : ""}). Todavía no se
        pueden editar desde aquí: para cambiar uno, hoy se cambia la semilla con su versión y su prueba.
      </Aviso>

      {!semilla.ok ? (
        <Aviso role="alert" tono="error" titulo="No se pudieron leer los parámetros">
          {semilla.error.mensaje}
        </Aviso>
      ) : (
        vista!.secciones.map((s) => <Seccion key={s.clave} seccion={s} />)
      )}
    </div>
  );
}

/** Contenedor de tabla desplazable, enfocable con el teclado (axe, 390 px). */
function TablaDesplazable({ etiqueta, children }: { readonly etiqueta: string; readonly children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-hielo" tabIndex={0} role="region" aria-label={etiqueta}>
      {children}
    </div>
  );
}

function Seccion({ seccion: s }: { readonly seccion: SeccionParametros }) {
  return (
    <section aria-labelledby={`seccion-${s.clave}`} className="flex flex-col gap-4">
      <h2 id={`seccion-${s.clave}`} className="text-2xl font-bold tracking-tight">
        {s.titulo}
      </h2>

      {s.error && (
        <Aviso role="alert" tono="advertencia" titulo={`No se pudo mostrar «${s.titulo}»`}>
          {s.error}
        </Aviso>
      )}

      {s.tablas.map((t) => (
        <div key={t.titulo} className="flex flex-col gap-2">
          <h3 className="text-lg font-bold">{t.titulo}</h3>
          <p className="text-sm text-hielo">{t.descripcion}</p>
          <TablaDesplazable etiqueta={`Tabla de tasas ${t.titulo}`}>
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Tasas {t.titulo}: pago mensual / al final del plazo</caption>
              <thead>
                <tr className="border-b border-hielo/25 text-sm text-hielo">
                  <th scope="col" className="py-2 pr-4 font-semibold">Monto</th>
                  {t.plazos.map((p) => (
                    <th key={p} scope="col" className="py-2 pr-4 text-right font-semibold whitespace-nowrap">
                      {p} meses
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.filas.map((f) => (
                  <tr key={f.tramo} className="border-b border-hielo/10">
                    <th scope="row" className="py-3 pr-4 font-semibold whitespace-nowrap">{f.tramo}</th>
                    {f.tasas.map((tasa, i) => (
                      <td key={i} className="py-3 pr-4 text-right whitespace-nowrap tabular-nums">{tasa}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TablaDesplazable>
        </div>
      ))}

      {s.filas.length > 0 && (
        <TablaDesplazable etiqueta={`Tabla de parámetros: ${s.titulo}`}>
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Parámetros: {s.titulo}</caption>
            <thead>
              <tr className="border-b border-hielo/25 text-sm text-hielo">
                <th scope="col" className="py-2 pr-4 font-semibold">Parámetro</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Valor</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Descripción</th>
              </tr>
            </thead>
            <tbody>
              {s.filas.map((f) => (
                <tr key={f.nombre} className="border-b border-hielo/10 align-top">
                  <th scope="row" className="py-3 pr-4 font-semibold">{f.nombre}</th>
                  <td className="py-3 pr-4 whitespace-nowrap tabular-nums">{f.valor}</td>
                  <td className="min-w-48 py-3 pr-4 text-hielo">{f.descripcion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TablaDesplazable>
      )}
    </section>
  );
}
