"use client";

import { KeyRound, LogOut, QrCode, ShieldCheck } from "lucide-react";
import Image from "next/image";
import { useActionState, useState, useTransition } from "react";
import { Aviso } from "../../../componentes/ui/Aviso";
import { Boton } from "../../../componentes/ui/Boton";
import { Campo, Entrada } from "../../../componentes/ui/Campo";
import { salirDeLaSesion } from "../../../componentes/estructura/Usuario";
import { cerrarSesion } from "../acciones";
import { confirmarRegistro, prepararRegistro, verificarCodigo, type EstadoCodigo, type Registro } from "./acciones";

const INICIAL: EstadoCodigo = { error: null };

/** "ABCDEFGHIJKL" -> "ABCD EFGH IJKL", para copiarla a mano sin perderse. */
function enGrupos(secreto: string): string {
  return secreto.replace(/(.{4})/g, "$1 ").trim();
}

function CampoCodigo({ error }: { readonly error: string | null }) {
  return (
    <Campo id="codigo" etiqueta="Código de 6 dígitos" ayuda="Cambia cada 30 segundos.">
      <Entrada
        id="codigo"
        name="codigo"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        maxLength={7}
        required
        aria-describedby="codigo-ayuda"
        aria-invalid={error !== null || undefined}
        className="text-center text-2xl tracking-[0.3em]"
      />
    </Campo>
  );
}

function Salir() {
  const [saliendo, iniciar] = useTransition();
  return (
    <Boton
      variante="fantasma"
      cargando={saliendo}
      onClick={() => iniciar(() => salirDeLaSesion(cerrarSesion, (ruta) => window.location.assign(ruta)))}
      icono={<LogOut aria-hidden="true" className="size-5" />}
      className="w-full"
    >
      Cerrar sesión
    </Boton>
  );
}

function Verificar({ siguiente }: { readonly siguiente: string }) {
  const [estado, accion, enviando] = useActionState(verificarCodigo, INICIAL);
  return (
    <form action={accion} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="siguiente" value={siguiente} />
      {estado.error !== null && <Aviso tono="error" role="alert" titulo={estado.error} />}
      <CampoCodigo error={estado.error} />
      <Boton type="submit" cargando={enviando} icono={<ShieldCheck aria-hidden="true" className="size-5" />} className="w-full">
        Verificar
      </Boton>
    </form>
  );
}

function Registrar({ siguiente }: { readonly siguiente: string }) {
  const [registro, setRegistro] = useState<Registro | null>(null);
  const [generando, iniciar] = useTransition();
  const [estado, accion, enviando] = useActionState(confirmarRegistro, INICIAL);

  if (registro === null || !registro.ok) {
    return (
      <div className="flex flex-col gap-5">
        {registro !== null && !registro.ok && <Aviso tono="error" role="alert" titulo={registro.mensaje} />}
        <Boton cargando={generando} onClick={() => iniciar(async () => setRegistro(await prepararRegistro()))} icono={<QrCode aria-hidden="true" className="size-5" />} className="w-full">
          Generar mi código QR
        </Boton>
      </div>
    );
  }

  return (
    <form action={accion} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="siguiente" value={siguiente} />
      <input type="hidden" name="factorId" value={registro.factorId} />
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-hielo">
        <li>En tu app de autenticación, agrega una cuenta y escanea este código.</li>
        <li>Escribe abajo el código de 6 dígitos que te muestre la app.</li>
      </ol>
      <div className="self-center rounded-xl bg-blanco p-3">
        <Image src={registro.qr} alt="Código QR para tu app de autenticación" width={200} height={200} unoptimized />
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-sm text-hielo">¿No puedes escanear? Escribe esta clave en la app:</p>
        <p className="flex items-center gap-2 font-mono text-lg break-all">
          <KeyRound aria-hidden="true" className="size-5 shrink-0" />
          {enGrupos(registro.secreto)}
        </p>
      </div>
      {estado.error !== null && <Aviso tono="error" role="alert" titulo={estado.error} />}
      <CampoCodigo error={estado.error} />
      <Boton type="submit" cargando={enviando} icono={<ShieldCheck aria-hidden="true" className="size-5" />} className="w-full">
        Activar y entrar
      </Boton>
    </form>
  );
}

/** Registrar (obligatorio, sin "más tarde") o verificar el segundo factor; siempre con la salida de cerrar sesión. */
export function FormularioSegundoFactor({ modo, siguiente }: { readonly modo: "registrar" | "verificar"; readonly siguiente: string }) {
  return (
    <div className="flex flex-col gap-4">
      {modo === "registrar" ? <Registrar siguiente={siguiente} /> : <Verificar siguiente={siguiente} />}
      <Salir />
    </div>
  );
}
