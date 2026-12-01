import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { puedeAdministrarCuentas } from "../../../../componentes/estructura/navegacion";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { listarCandidatosAlta, listarSucursalesParaAlta } from "../../../../servidor/cuentas/consultas";
import { exigirUsuario } from "../../../../servidor/sesion";
import { crearClienteServidor } from "../../../../servidor/supabase/servidor";
import { AltaCuenta } from "./FormularioAlta";

export const metadata: Metadata = {
  title: "Nueva cuenta · Crediflexi Inversiones",
};

/**
 * Alta por invitación (R6b, componente de servidor). La ven solo un Director
 * Regional y quien tiene la bandera Sistemas; a los demás la ruta los rechaza,
 * con la MISMA función que gobierna el menú y la lista —puedeAdministrarCuentas—,
 * no una copia. Defensa en profundidad: darDeAltaCuenta y las RPC de la base ya
 * rechazan a quien no administra. Los selectores se leen con la sesión de quien
 * administra (sucursales por una RPC acotada; candidatos por la RLS de usuarios).
 */
export default async function PaginaNuevaCuenta() {
  const usuario = await exigirUsuario();
  if (!puedeAdministrarCuentas(usuario)) redirect("/");
  await connection();

  const cliente = await crearClienteServidor();
  const [sucursales, candidatos] = await Promise.all([
    listarSucursalesParaAlta(cliente),
    listarCandidatosAlta(cliente),
  ]);

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="text-4xl font-extrabold tracking-tight">Nueva cuenta</h1>
      {!sucursales.ok ? (
        <Aviso role="alert" tono="error" titulo="No se pudo preparar el alta">
          {sucursales.mensaje}
        </Aviso>
      ) : !candidatos.ok ? (
        <Aviso role="alert" tono="error" titulo="No se pudo preparar el alta">
          {candidatos.mensaje}
        </Aviso>
      ) : (
        <AltaCuenta sucursales={sucursales.sucursales} candidatos={candidatos.candidatos} />
      )}
    </div>
  );
}
