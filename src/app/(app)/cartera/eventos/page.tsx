import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { puedeVerPlataforma } from "../../../../aplicacion/plataforma/acceso";
import { EventosPlataforma, SinPermiso } from "../../../../componentes/plataforma/PantallasPlataforma";
import { leerEventosPlataforma } from "../../../../servidor/plataforma/fuente";
import { exigirUsuario } from "../../../../servidor/sesion";

export const metadata: Metadata = {
  title: "Aperturas y vencimientos · Crediflexi Inversiones",
};

/**
 * Aperturas y vencimientos del periodo del último corte (externo.inversiones_eventos).
 * El corte se toma de inversiones_vigentes. Mismo acceso que /cartera: solo
 * Director Regional y Gerente (la bandera Sistemas no cuenta), revisado aquí en el servidor.
 */
export default async function PaginaEventos() {
  const usuario = await exigirUsuario();
  if (!puedeVerPlataforma(usuario)) {
    return (
      <Marco>
        <SinPermiso />
      </Marco>
    );
  }
  await connection();
  const lectura = await leerEventosPlataforma();

  return (
    <Marco>
      <p>
        <Link href="/cartera" className="font-semibold text-hielo underline underline-offset-4 hover:text-blanco">
          Volver a la cartera
        </Link>
      </p>
      <EventosPlataforma lectura={lectura} />
    </Marco>
  );
}

function Marco({ children }: { readonly children: React.ReactNode }) {
  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Aperturas y vencimientos</h1>
      {children}
    </div>
  );
}
