import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { puedeVerPlataforma } from "../../../aplicacion/plataforma/acceso";
import { CarteraPlataforma, SinPermiso } from "../../../componentes/plataforma/PantallasPlataforma";
import { leerVigentesPlataforma } from "../../../servidor/plataforma/fuente";
import { exigirUsuario } from "../../../servidor/sesion";

export const metadata: Metadata = {
  title: "Cartera · Crediflexi Inversiones",
};

/**
 * Cartera con los datos de la plataforma (commit 6, opción A del plan v4): las
 * inversiones vigentes del último corte de externo.inversiones_vigentes, por
 * vencer y vencidas aparte. Fuera de producción la fuente es sintética.
 *
 * Acceso (decisión del 10/12/2026): solo Director Regional y Gerente; la bandera
 * Sistemas no concede acceso aquí.
 * Se revisa AQUÍ, en el servidor, antes de leer nada; quien no tiene permiso
 * recibe el aviso «Sin permiso». El menú solo lo refleja.
 */
export default async function PaginaCartera() {
  const usuario = await exigirUsuario();
  if (!puedeVerPlataforma(usuario)) {
    return (
      <Marco>
        <SinPermiso />
      </Marco>
    );
  }
  await connection();
  const lectura = await leerVigentesPlataforma();

  return (
    <Marco>
      <p>
        <Link href="/cartera/eventos" className="font-semibold text-hielo underline underline-offset-4 hover:text-blanco">
          Ver aperturas y vencimientos
        </Link>
      </p>
      <CarteraPlataforma lectura={lectura} />
    </Marco>
  );
}

function Marco({ children }: { readonly children: React.ReactNode }) {
  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Cartera</h1>
      {children}
    </div>
  );
}
