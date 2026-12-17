"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { archivarInversion, crearInversion, type RespuestaCartera } from "../../app/(app)/clientes/acciones";
import { TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { Aviso } from "../ui/Aviso";
import { Boton } from "../ui/Boton";
import { Campo, Entrada } from "../ui/Campo";
import Link from "next/link";

/** Valores de la inversión en texto, tal como se escriben. */
export interface ValoresInversion {
  readonly monto: string;
  readonly fechaVencimiento: string;
  readonly fechaDeposito: string;
}

export const INVERSION_VACIA: ValoresInversion = { monto: "", fechaVencimiento: "", fechaDeposito: "" };

/** Lo que se manda a la acción: el monto como texto, nunca como number; sin depósito, null. */
export const entradaInversion = (v: ValoresInversion) => ({
  monto: v.monto.trim(),
  fechaVencimiento: v.fechaVencimiento,
  fechaDeposito: v.fechaDeposito === "" ? null : v.fechaDeposito,
});

type Errores = Partial<Record<string, string>>;

/** Errores de la respuesta, anunciados (role=alert). */
export function AvisoRespuesta({ respuesta }: { readonly respuesta: Extract<RespuestaCartera, { ok: false }> | null }) {
  if (respuesta === null) return null;
  const mensajes = Object.values(respuesta.errores).filter((m): m is string => m !== undefined);
  return (
    <Aviso role="alert" tono="error" titulo={respuesta.mensaje}>
      {mensajes.length > 0 ? (
        <ul className="list-disc pl-5">
          {mensajes.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : undefined}
    </Aviso>
  );
}

/** Monto (MXN), vencimiento y depósito. Sin campos de cliente ni de ejecutivo. */
export function CamposInversion({
  valores,
  cambiar,
  errores,
}: {
  readonly valores: ValoresInversion;
  readonly cambiar: (campo: keyof ValoresInversion, valor: string) => void;
  readonly errores: Errores;
}) {
  const descrita = (campo: string) => (errores[campo] ? `inversion-${campo}-error` : undefined);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Campo id="inversion-monto" etiqueta={T.monto} error={errores.monto}>
        <Entrada
          id="inversion-monto"
          name="monto"
          inputMode="decimal"
          autoComplete="off"
          value={valores.monto}
          onChange={(e) => cambiar("monto", e.target.value)}
          aria-invalid={errores.monto ? true : undefined}
          aria-describedby={descrita("monto")}
        />
      </Campo>
      <Campo id="inversion-fechaVencimiento" etiqueta={T.fechaVencimiento} error={errores.fechaVencimiento}>
        <Entrada
          id="inversion-fechaVencimiento"
          name="fechaVencimiento"
          type="date"
          value={valores.fechaVencimiento}
          onChange={(e) => cambiar("fechaVencimiento", e.target.value)}
          aria-invalid={errores.fechaVencimiento ? true : undefined}
          aria-describedby={descrita("fechaVencimiento")}
        />
      </Campo>
      <Campo id="inversion-fechaDeposito" etiqueta={T.fechaDeposito} ayuda={T.ayudaFechaDeposito} error={errores.fechaDeposito}>
        <Entrada
          id="inversion-fechaDeposito"
          name="fechaDeposito"
          type="date"
          value={valores.fechaDeposito}
          onChange={(e) => cambiar("fechaDeposito", e.target.value)}
          aria-invalid={errores.fechaDeposito ? true : undefined}
          aria-describedby={[descrita("fechaDeposito"), "inversion-fechaDeposito-ayuda"].filter(Boolean).join(" ")}
        />
      </Campo>
    </div>
  );
}

/** Agregar una inversión a un cliente propio y activo. El cliente va como argumento, no como campo. */
export function FormularioInversion({ clienteId }: { readonly clienteId: string }) {
  const router = useRouter();
  const [valores, setValores] = useState<ValoresInversion>(INVERSION_VACIA);
  const [respuesta, setRespuesta] = useState<Extract<RespuestaCartera, { ok: false }> | null>(null);
  const [pendiente, iniciar] = useTransition();

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    iniciar(async () => {
      const r = await crearInversion(clienteId, entradaInversion(valores));
      if (r.ok) router.push(`/clientes/${clienteId}`);
      else setRespuesta(r);
    });
  };

  return (
    <form onSubmit={enviar} noValidate className="vidrio flex flex-col gap-4 rounded-2xl p-5">
      <AvisoRespuesta respuesta={respuesta} />
      <CamposInversion valores={valores} cambiar={(c, v) => setValores((x) => ({ ...x, [c]: v }))} errores={respuesta?.errores ?? {}} />
      <div className="flex flex-wrap gap-3">
        <Boton type="submit" cargando={pendiente}>
          {T.guardar}
        </Boton>
        <Link href={`/clientes/${clienteId}`} className="inline-flex min-h-11 items-center px-3 text-hielo underline underline-offset-4">
          {T.cancelar}
        </Link>
      </div>
    </form>
  );
}

/** «Archivar inversión»: solo lo pinta la ficha del dueño. Pide confirmación. */
export function BotonArchivarInversion({ id }: { readonly id: string }) {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <Boton
        variante="fantasma"
        cargando={pendiente}
        onClick={() => {
          if (!window.confirm(`${T.archivarInversion}?`)) return;
          iniciar(async () => {
            const r = await archivarInversion(id);
            if (r.ok) router.refresh();
            else setMensaje(r.mensaje);
          });
        }}
      >
        {T.archivarInversion}
      </Boton>
      {mensaje !== null && (
        <p role="alert" className="text-sm font-semibold text-error-texto">
          {mensaje}
        </p>
      )}
    </div>
  );
}
