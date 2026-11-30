import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { puedeAdministrarCuentas } from "../../../componentes/estructura/navegacion";
import { Aviso } from "../../../componentes/ui/Aviso";
import { listarCuentas } from "../../../servidor/cuentas/consultas";
import { exigirUsuario } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";
import { ListaCuentas } from "./ListaCuentas";

export const metadata: Metadata = {
  title: "Cuentas · Crediflexi Inversiones",
};

/**
 * Administración de cuentas (R6, componente de servidor). La ven solo un Director
 * Regional y quien tiene la bandera Sistemas; a los demás la ruta los rechaza
 * (defensa en profundidad: la base ya los rechaza en cada RPC). El guardia usa la
 * misma función que gobierna el menú —puedeAdministrarCuentas—, no una copia.
 * La lista se lee con la sesión del usuario (RLS decide qué ve: un Director su
 * organización; Sistemas, todas, desde la migración cuentas_lectura_sistemas).
 */
export default async function PaginaCuentas() {
  // Cada página revisa al usuario: el layout no se vuelve a ejecutar al navegar.
  const usuario = await exigirUsuario();
  if (!puedeAdministrarCuentas(usuario)) redirect("/");
  await connection();

  const cliente = await crearClienteServidor();
  const resultado = await listarCuentas(cliente);

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Cuentas</h1>
      {resultado.ok ? (
        <ListaCuentas cuentas={resultado.cuentas} />
      ) : (
        <Aviso role="alert" tono="error" titulo="No se pudo leer la lista de cuentas">
          {resultado.mensaje}
        </Aviso>
      )}
    </div>
  );
}
