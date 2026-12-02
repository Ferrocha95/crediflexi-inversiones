import { UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { puedeAdministrarCuentas } from "../../../componentes/estructura/navegacion";
import { Aviso } from "../../../componentes/ui/Aviso";
import {
  listarCuentas,
  listarInvitacionesPendientes,
  organizacionDeSucursal,
  type Alcance,
} from "../../../servidor/cuentas/consultas";
import { exigirUsuario } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";
import { InvitacionesPendientes } from "./InvitacionesPendientes";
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
 *
 * R6b, sub-paso 3: botón «Nueva cuenta» (D11), sección «Invitaciones pendientes»
 * solo con Reenviar (cancelar va aparte, D12) y distintivo en la tabla (D2+D3).
 * Nota de duplicación: «mi organización» la decide RLS para listarCuentas, pero
 * para las pendientes (que salen de Auth, fuera de RLS) se calcula aquí desde la
 * sucursal de quien mira. Misma regla, dos orígenes: si cambia, tocar los dos.
 */
export default async function PaginaCuentas() {
  // Cada página revisa al usuario: el layout no se vuelve a ejecutar al navegar.
  const usuario = await exigirUsuario();
  if (!puedeAdministrarCuentas(usuario)) redirect("/");
  await connection();

  const cliente = await crearClienteServidor();
  const [resultado, pendientes] = await Promise.all([listarCuentas(cliente), leerPendientes(cliente, usuario)]);

  const idsPendientes = pendientes.ok
    ? pendientes.invitaciones.flatMap((i) => (i.usuarioId !== null ? [i.usuarioId] : []))
    : [];

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-extrabold tracking-tight">Cuentas</h1>
        <Link
          href="/cuentas/nueva"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-hielo px-5 font-bold text-marino transition-colors duration-150 hover:bg-blanco focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hielo"
        >
          <UserPlus aria-hidden="true" className="size-5" />
          Nueva cuenta
        </Link>
      </div>
      {resultado.ok ? (
        <ListaCuentas cuentas={resultado.cuentas} pendientes={idsPendientes} />
      ) : (
        <Aviso role="alert" tono="error" titulo="No se pudo leer la lista de cuentas">
          {resultado.mensaje}
        </Aviso>
      )}

      <section aria-labelledby="titulo-pendientes" className="flex flex-col gap-4">
        <h2 id="titulo-pendientes" className="text-2xl font-bold tracking-tight">
          Invitaciones pendientes
        </h2>
        {pendientes.ok ? (
          <InvitacionesPendientes invitaciones={pendientes.invitaciones} />
        ) : (
          <Aviso role="alert" tono="error" titulo="No se pudieron leer las invitaciones pendientes">
            {pendientes.mensaje}
          </Aviso>
        )}
      </section>
    </div>
  );
}

type Cliente = Awaited<ReturnType<typeof crearClienteServidor>>;

/** Alcance de quien mira (Sistemas: todas; Director: su organización) y la lista de pendientes. */
async function leerPendientes(cliente: Cliente, usuario: Awaited<ReturnType<typeof exigirUsuario>>) {
  if (usuario.sistemas) return listarInvitacionesPendientes(cliente, { sistemas: true, organizacionId: null });
  const org = await organizacionDeSucursal(cliente, usuario.sucursal.id);
  if (!org.ok) return org;
  const alcance: Alcance = { sistemas: false, organizacionId: org.organizacionId };
  return listarInvitacionesPendientes(cliente, alcance);
}
