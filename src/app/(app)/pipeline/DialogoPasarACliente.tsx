"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { TEXTOS_CLIENTES } from "../../../aplicacion/carteraPropia/textos";
import { errorEsSesionExpirada } from "../../../componentes/acceso/sesionExpirada";
import { MENSAJE_SESION_EXPIRADA } from "../../../componentes/acceso/textos";
import { Aviso } from "../../../componentes/ui/Aviso";
import { Boton } from "../../../componentes/ui/Boton";
import { Campo, Entrada } from "../../../componentes/ui/Campo";
import { Dialogo } from "../../../componentes/ui/Dialogo";
import { pasarACliente, type RespuestaConversion } from "./acciones";
import { TEXTOS } from "./textosPantalla";

/** La primera inversión, en texto tal como se escribe: el monto nunca pasa por number. */
interface ValoresPrimeraInversion {
  readonly monto: string;
  readonly fechaVencimiento: string;
  readonly fechaDeposito: string;
}

type CampoInversion = keyof ValoresPrimeraInversion;
type FalloConversion = Extract<RespuestaConversion, { ok: false }>;

const VACIA: ValoresPrimeraInversion = { monto: "", fechaVencimiento: "", fechaDeposito: "" };

/**
 * «Pasar a cliente» (decisión h, V-6; P-3): muestra en solo lectura el nombre y
 * el teléfono del prospecto, que se copian al cliente, y pide la primera
 * inversión. El nombre y el teléfono no son campos del formulario.
 * Al confirmar llama a pasarACliente con el monto como texto (la acción lo
 * valida con decimal.js). Si sale bien, va a la ficha del cliente nuevo
 * (P-V6-5); si falla, muestra el mensaje y los errores por campo, y conserva
 * lo escrito. La sesión expirada se trata como en Pipeline.llamar.
 */
export function DialogoPasarACliente({
  abierto,
  prospecto,
  alCerrar,
}: {
  readonly abierto: boolean;
  readonly prospecto: { readonly id: string; readonly nombre: string; readonly contacto: string };
  readonly alCerrar: () => void;
}) {
  const base = useId();
  const router = useRouter();
  const [valores, setValores] = useState<ValoresPrimeraInversion>(VACIA);
  const [fallo, setFallo] = useState<FalloConversion | null>(null);
  const [enviando, iniciar] = useTransition();

  const cambiar = (campo: CampoInversion, valor: string) => {
    setValores((v) => ({ ...v, [campo]: valor }));
    // El error de un campo se quita en cuanto se corrige; el mensaje general se queda hasta el siguiente envío.
    setFallo((f) => (f === null ? f : { ...f, errores: { ...f.errores, [campo]: undefined } }));
  };

  const errorDe = (c: CampoInversion) => fallo?.errores[c];
  const describe = (c: CampoInversion, ayuda: boolean) =>
    [ayuda && `${base}-${c}-ayuda`, errorDe(c) !== undefined && `${base}-${c}-error`].filter(Boolean).join(" ") || undefined;

  function enviar(e: FormEvent) {
    e.preventDefault();
    setFallo(null);
    iniciar(async () => {
      let r: RespuestaConversion;
      try {
        r = await pasarACliente(prospecto.id, {
          monto: valores.monto.trim(),
          fechaVencimiento: valores.fechaVencimiento,
          fechaDeposito: valores.fechaDeposito === "" ? null : valores.fechaDeposito,
        });
      } catch (error) {
        r = { ok: false, mensaje: errorEsSesionExpirada(error) ? MENSAJE_SESION_EXPIRADA : TEXTOS.importarFalla, errores: {} };
      }
      if (r.ok) {
        router.push(`/clientes/${r.id}`);
        return;
      }
      setFallo(r);
    });
  }

  const idForm = `${base}-form`;
  return (
    <Dialogo
      abierto={abierto}
      alCerrar={alCerrar}
      titulo={TEXTOS.dialogoPasarACliente}
      etiquetaCerrar={TEXTOS.cerrar}
      acciones={
        <>
          <Boton variante="secundario" onClick={alCerrar}>
            {TEXTOS.cancelar}
          </Boton>
          <Boton type="submit" form={idForm} cargando={enviando}>
            {TEXTOS.confirmarPasarACliente}
          </Boton>
        </>
      }
    >
      <form id={idForm} onSubmit={enviar} noValidate className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
        {fallo !== null && (
          <Aviso role="alert" tono="error" titulo={TEXTOS.notificacionError}>
            {fallo.mensaje}
          </Aviso>
        )}

        <p>{TEXTOS.explicacionPasarACliente}</p>

        <section aria-labelledby={`${base}-datos`} className="flex flex-col gap-2">
          <h3 id={`${base}-datos`} className="font-bold text-blanco">
            {TEXTOS.datosDelProspecto}
          </h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="font-semibold">{TEXTOS_CLIENTES.nombre}</dt>
            <dd className="text-blanco">{prospecto.nombre}</dd>
            <dt className="font-semibold">{TEXTOS_CLIENTES.telefono}</dt>
            <dd className="text-blanco">{prospecto.contacto}</dd>
          </dl>
        </section>

        <Campo id={`${base}-monto`} etiqueta={TEXTOS_CLIENTES.monto} error={errorDe("monto")}>
          <Entrada
            id={`${base}-monto`}
            name="monto"
            inputMode="decimal"
            autoComplete="off"
            autoFocus
            required
            value={valores.monto}
            onChange={(e) => cambiar("monto", e.target.value)}
            aria-invalid={errorDe("monto") !== undefined}
            aria-describedby={describe("monto", false)}
          />
        </Campo>

        <Campo id={`${base}-fechaVencimiento`} etiqueta={TEXTOS_CLIENTES.fechaVencimiento} error={errorDe("fechaVencimiento")}>
          <Entrada
            id={`${base}-fechaVencimiento`}
            name="fechaVencimiento"
            type="date"
            required
            value={valores.fechaVencimiento}
            onChange={(e) => cambiar("fechaVencimiento", e.target.value)}
            aria-invalid={errorDe("fechaVencimiento") !== undefined}
            aria-describedby={describe("fechaVencimiento", false)}
            className="[color-scheme:dark]"
          />
        </Campo>

        <Campo
          id={`${base}-fechaDeposito`}
          etiqueta={TEXTOS_CLIENTES.fechaDeposito}
          ayuda={TEXTOS_CLIENTES.ayudaFechaDeposito}
          error={errorDe("fechaDeposito")}
        >
          <Entrada
            id={`${base}-fechaDeposito`}
            name="fechaDeposito"
            type="date"
            value={valores.fechaDeposito}
            onChange={(e) => cambiar("fechaDeposito", e.target.value)}
            aria-invalid={errorDe("fechaDeposito") !== undefined}
            aria-describedby={describe("fechaDeposito", true)}
            className="[color-scheme:dark]"
          />
        </Campo>
      </form>
    </Dialogo>
  );
}
