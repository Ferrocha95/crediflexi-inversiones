import type { Metadata } from "next";
import Image from "next/image";
import { MENSAJES_INVITACION, TIPO_INVITACION, tokenHashValido } from "../../../aplicacion/acceso/invitacion";
import { AvisoEntorno } from "../../../componentes/estructura/AvisoEntorno";
import { Aviso } from "../../../componentes/ui/Aviso";
import { TarjetaVidrio } from "../../../componentes/ui/TarjetaVidrio";
import { leerAvisoEntorno } from "../../../servidor/parametros";
import { FormularioInvitacion } from "./FormularioInvitacion";

export const metadata: Metadata = { title: "Activa tu cuenta · Crediflexi Inversiones" };

/** Un parámetro de la URL como texto (el primero si viene repetido), o "". */
function parametro(valor: string | string[] | undefined): string {
  return typeof valor === "string" ? valor : Array.isArray(valor) ? (valor[0] ?? "") : "";
}

/**
 * Alta por invitación (R5e): la persona invitada abre el enlace del correo
 * (token_hash + type=invite), pone su contraseña y activa su cuenta. La página NO
 * verifica el token al cargar (para que un escáner de correo no lo gaste): solo
 * muestra el formulario, y la verificación ocurre al enviar. Si el enlace llega
 * sin la forma mínima (type o token_hash), muestra el aviso en vez del formulario.
 * Está bajo /acceso, así que carga sin sesión y el proxy no la redirige.
 */
export default async function Invitacion({ searchParams }: PageProps<"/acceso/invitacion">) {
  const parametros = await searchParams;
  const tokenHash = parametro(parametros.token_hash);
  const tipo = parametro(parametros.type);
  const enlaceValido = tipo === TIPO_INVITACION && tokenHashValido(tokenHash);
  const avisoEntorno = await leerAvisoEntorno();

  return (
    <>
      <AvisoEntorno texto={avisoEntorno} />
      <main id="contenido" className="grid min-h-dvh place-items-center px-4 py-10">
        <TarjetaVidrio como="section" aria-labelledby="titulo-invitacion" className="flex w-full max-w-md flex-col gap-6 sm:p-8">
          <Image src="/logo-blanco.png" alt="Crediflexi" width={640} height={201} loading="eager" unoptimized className="h-auto w-48" />
          <div className="flex flex-col gap-1">
            <h1 id="titulo-invitacion" className="text-3xl font-extrabold tracking-tight">
              Activa tu cuenta
            </h1>
            <p className="text-hielo">
              {enlaceValido
                ? "Crea tu contraseña para entrar. Después registrarás tu segundo factor en la app de autenticación."
                : "Abre esta página desde el enlace del correo de invitación que te llegó."}
            </p>
          </div>
          {enlaceValido ? (
            <FormularioInvitacion tokenHash={tokenHash} tipo={tipo} />
          ) : (
            <Aviso tono="error" role="alert" titulo={MENSAJES_INVITACION.enlaceInvalido} />
          )}
        </TarjetaVidrio>
      </main>
    </>
  );
}
