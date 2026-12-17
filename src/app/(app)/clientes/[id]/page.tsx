import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ROLES_LECTURA_CADENA, puedeEditarCarteraDe, puedeTenerCartera } from "../../../../aplicacion/carteraPropia/acceso";
import { estaPorRenovar, vencimientosDeFicha } from "../../../../aplicacion/carteraPropia/alertas";
import { TEXTOS_CLIENTES as T } from "../../../../aplicacion/carteraPropia/textos";
import { diasEntre } from "../../../../aplicacion/cartera/vencimientos";
import { fechaIsoEnMexico } from "../../../../aplicacion/fecha";
import { FichaCliente } from "../../../../componentes/carteraPropia/FichaCliente";
import type { FilaInversionFicha } from "../../../../componentes/carteraPropia/TablaInversionesCliente";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { leerCliente, MENSAJE_ERROR_LECTURA_CARTERA, type FichaClienteLeida } from "../../../../servidor/carteraPropia/lecturas";
import { leerParametrosCartera } from "../../../../servidor/parametros";
import { exigirUsuario } from "../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../servidor/supabase/servidor";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Cliente · Crediflexi Inversiones",
};

/**
 * Ficha de un cliente (rebanada 7, tramo 4). La lee la sesión: RLS solo deja
 * ver al dueño y a su cadena de mando. Solo el dueño de un cliente activo ve
 * Editar, Agregar inversión y Archivar.
 */
export default async function PaginaCliente({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirUsuario();
  if (!puedeTenerCartera(usuario) && !ROLES_LECTURA_CADENA.includes(usuario.rol)) redirect("/");
  await connection();
  const { id } = await params;

  let ficha: FichaClienteLeida | null = null;
  let error: string | null = null;
  try {
    ficha = await leerCliente(await crearClienteServidor(), id);
  } catch {
    error = MENSAJE_ERROR_LECTURA_CARTERA;
  }

  let contenido;
  if (error !== null) {
    contenido = <Aviso role="alert" tono="error" titulo={error} />;
  } else if (ficha === null) {
    contenido = <Aviso role="alert" tono="error" titulo={T.clienteNoEncontrado} />;
  } else {
    const parametros = await leerParametrosCartera();
    const hoy = fechaIsoEnMexico(new Date());
    const vigentes = ficha.inversiones
      .filter((i) => i.archivadoEn === null)
      .map((i) => ({
        ...i,
        clienteId: ficha.id,
        cliente: ficha.nombre,
        archivada: false,
        clienteArchivado: ficha.archivadoEn !== null,
      }));
    const filas: FilaInversionFicha[] = parametros.ok
      ? vencimientosDeFicha(vigentes, hoy, parametros.valor.cortesVencimientoDias)
      : vigentes
          .map((i) => ({ ...i, dias: diasEntre(hoy, i.fechaVencimiento), grupo: null, porRenovar: estaPorRenovar(i.fechaVencimiento, hoy) }))
          .sort((a, b) => a.dias - b.dias);
    contenido = (
      <>
        {!parametros.ok && <Aviso role="alert" tono="error" titulo={parametros.error.mensaje} />}
        <FichaCliente cliente={ficha} inversiones={filas} dueno={puedeEditarCarteraDe(usuario, ficha.ejecutivoId)} />
      </>
    );
  }

  const volver = ficha !== null && !puedeTenerCartera(usuario) ? `/clientes?ejecutivo=${ficha.ejecutivoId}` : "/clientes";
  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <Link href={volver} className="text-hielo underline underline-offset-4">
        {T.volverLista}
      </Link>
      <h1 className="text-4xl font-extrabold tracking-tight">{T.titulo}</h1>
      {contenido}
    </div>
  );
}
