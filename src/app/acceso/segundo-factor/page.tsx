import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { MENSAJES_SEGUNDO_FACTOR } from "../../../aplicacion/acceso/segundoFactor";
import { siguienteSeguro } from "../../../aplicacion/acceso/siguiente";
import { AvisoEntorno } from "../../../componentes/estructura/AvisoEntorno";
import { Aviso } from "../../../componentes/ui/Aviso";
import { TarjetaVidrio } from "../../../componentes/ui/TarjetaVidrio";
import { leerAvisoEntorno } from "../../../servidor/parametros";
import { leerSegundoFactor, type EstadoSegundoFactor } from "../../../servidor/segundoFactor";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";
import { FormularioSegundoFactor } from "./FormularioSegundoFactor";

export const metadata: Metadata = { title: "Segundo factor · Crediflexi Inversiones" };

/**
 * Segundo factor (TOTP), después del correo y la contraseña. Sin sesión, va a
 * /acceso; con sesión aal2, sigue a su destino. Con sesión aal1:
 *   - sin factor verificado: REGISTRARLO es obligatorio ahora mismo (no hay
 *     "más tarde"; la otra salida es cerrar sesión);
 *   - con factor: escribir el código.
 * No lee public.usuarios: solo muestra el correo del token firmado.
 */
export default async function SegundoFactor({ searchParams }: PageProps<"/acceso/segundo-factor">) {
  const parametros = await searchParams;
  const siguiente = siguienteSeguro(parametros.siguiente);

  let estado: EstadoSegundoFactor | null;
  let fallo = false;
  try {
    estado = await leerSegundoFactor(await crearClienteServidor());
  } catch {
    estado = null;
    fallo = true;
  }
  if (!fallo && estado === null) redirect(siguiente === "/" ? "/acceso" : `/acceso?siguiente=${encodeURIComponent(siguiente)}`);
  if (estado?.aal2) redirect(siguiente);
  const avisoEntorno = await leerAvisoEntorno();
  const registrar = estado?.modo === "registrar";

  return (
    <>
      <AvisoEntorno texto={avisoEntorno} />
      <main id="contenido" className="grid min-h-dvh place-items-center px-4 py-10">
        <TarjetaVidrio como="section" aria-labelledby="titulo-segundo-factor" className="flex w-full max-w-md flex-col gap-6 sm:p-8">
          <Image src="/logo-blanco.png" alt="Crediflexi" width={640} height={201} loading="eager" unoptimized className="h-auto w-48" />
          <div className="flex flex-col gap-1">
            <h1 id="titulo-segundo-factor" className="text-3xl font-extrabold tracking-tight">
              {registrar ? "Activa tu segundo factor" : "Escribe tu código"}
            </h1>
            {estado !== null && (
              <p className="text-hielo">
                {registrar
                  ? "Para entrar necesitas, además de tu contraseña, un código de 6 dígitos de una app de autenticación en tu teléfono (por ejemplo, Google Authenticator o Microsoft Authenticator). Es obligatorio y se configura una sola vez."
                  : "Abre tu app de autenticación y escribe el código de 6 dígitos de Crediflexi."}
              </p>
            )}
            {estado !== null && estado.correo !== "" && <p className="text-sm text-hielo-tenue">Cuenta: {estado.correo}</p>}
          </div>
          {estado === null ? (
            <Aviso tono="error" role="alert" titulo={MENSAJES_SEGUNDO_FACTOR.sinServicio} />
          ) : (
            <FormularioSegundoFactor modo={estado.modo} siguiente={siguiente} />
          )}
        </TarjetaVidrio>
      </main>
    </>
  );
}
