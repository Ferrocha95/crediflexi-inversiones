import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ROLES_LECTURA_CADENA, puedeEditarCarteraDe, puedeTenerCartera } from "../../../../../aplicacion/carteraPropia/acceso";
import { TEXTOS_CLIENTES as T } from "../../../../../aplicacion/carteraPropia/textos";
import { FormularioCliente } from "../../../../../componentes/carteraPropia/FormularioCliente";
import { Aviso } from "../../../../../componentes/ui/Aviso";
import { leerCliente, MENSAJE_ERROR_LECTURA_CARTERA, type FichaClienteLeida } from "../../../../../servidor/carteraPropia/lecturas";
import { exigirUsuario } from "../../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../../servidor/supabase/servidor";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Editar cliente · Crediflexi Inversiones",
};

/**
 * Editar nombre, teléfono y notas. Solo el dueño de un cliente activo; los
 * demás pasan a la ficha. El folio se muestra, no se edita; no hay ejecutivo.
 */
export default async function PaginaEditarCliente({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirUsuario();
  const { id } = await params;
  if (!puedeTenerCartera(usuario)) redirect(ROLES_LECTURA_CADENA.includes(usuario.rol) ? `/clientes/${id}` : "/");
  await connection();

  let ficha: FichaClienteLeida | null = null;
  let error: string | null = null;
  try {
    ficha = await leerCliente(await crearClienteServidor(), id);
  } catch {
    error = MENSAJE_ERROR_LECTURA_CARTERA;
  }
  if (ficha !== null && (!puedeEditarCarteraDe(usuario, ficha.ejecutivoId) || ficha.archivadoEn !== null)) redirect(`/clientes/${id}`);

  return (
    <div className="flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <Link href={`/clientes/${id}`} className="text-hielo underline underline-offset-4">
        {T.volver}
      </Link>
      <h1 className="text-4xl font-extrabold tracking-tight">{T.tituloEditar}</h1>
      {error !== null ? (
        <Aviso role="alert" tono="error" titulo={error} />
      ) : ficha === null ? (
        <Aviso role="alert" tono="error" titulo={T.clienteNoEncontrado} />
      ) : (
        <FormularioCliente
          modo="edicion"
          cliente={{ id: ficha.id, folio: ficha.folio, nombre: ficha.nombre, telefono: ficha.telefono, notas: ficha.notas }}
        />
      )}
    </div>
  );
}
