import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ROLES_LECTURA_CADENA, puedeCrearCliente } from "../../../../aplicacion/carteraPropia/acceso";
import { TEXTOS_CLIENTES as T } from "../../../../aplicacion/carteraPropia/textos";
import { FormularioCliente } from "../../../../componentes/carteraPropia/FormularioCliente";
import { exigirUsuario } from "../../../../servidor/sesion";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Nuevo cliente · Crediflexi Inversiones",
};

/**
 * Alta de un cliente con su primera inversión (atómica, tramo 3). Solo quien
 * tiene cartera propia; el gerente y el director pasan a la lista (solo leen).
 */
export default async function PaginaNuevoCliente() {
  const usuario = await exigirUsuario();
  if (!puedeCrearCliente(usuario)) redirect(ROLES_LECTURA_CADENA.includes(usuario.rol) ? "/clientes" : "/");
  await connection();
  return (
    <div className="flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <Link href="/clientes" className="text-hielo underline underline-offset-4">
        {T.volverLista}
      </Link>
      <h1 className="text-4xl font-extrabold tracking-tight">{T.tituloNuevo}</h1>
      <FormularioCliente modo="alta" />
    </div>
  );
}
