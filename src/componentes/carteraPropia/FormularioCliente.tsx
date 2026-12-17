"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { archivarCliente, crearClienteConInversion, editarCliente, type RespuestaCartera } from "../../app/(app)/clientes/acciones";
import { MAX_NOMBRE, MAX_NOTAS, TEXTOS_CLIENTES as T } from "../../aplicacion/carteraPropia/textos";
import { Aviso } from "../ui/Aviso";
import { AreaTexto, Campo, Entrada } from "../ui/Campo";
import { Boton } from "../ui/Boton";
import { AvisoRespuesta, CamposInversion, entradaInversion, INVERSION_VACIA, type ValoresInversion } from "./FormularioInversion";
import Link from "next/link";

interface ValoresCliente {
  readonly nombre: string;
  readonly telefono: string;
  readonly notas: string;
}

export type PropsFormularioCliente =
  | { readonly modo: "alta" }
  | {
      readonly modo: "edicion";
      /** El folio solo se muestra: no es un campo y no se envía. */
      readonly cliente: { readonly id: string; readonly folio: string } & ValoresCliente;
    };

/**
 * Alta de un cliente con su primera inversión (una sola acción, atómica) o
 * edición de nombre, teléfono y notas. No hay campo de folio ni de ejecutivo:
 * el folio lo pone la base y el dueño es quien da de alta (decisiones del
 * tramo 2). Sin campos bancarios ni de identidad.
 */
export function FormularioCliente(props: PropsFormularioCliente) {
  const router = useRouter();
  const inicial = props.modo === "edicion" ? props.cliente : { nombre: "", telefono: "", notas: "" };
  const [cliente, setCliente] = useState<ValoresCliente>({ nombre: inicial.nombre, telefono: inicial.telefono, notas: inicial.notas });
  const [inversion, setInversion] = useState<ValoresInversion>(INVERSION_VACIA);
  const [respuesta, setRespuesta] = useState<Extract<RespuestaCartera, { ok: false }> | null>(null);
  const [pendiente, iniciar] = useTransition();
  const errores = respuesta?.errores ?? {};
  const descrita = (campo: string) => (errores[campo] ? `cliente-${campo}-error` : undefined);
  const cambiar = (campo: keyof ValoresCliente) => (e: { target: { value: string } }) => setCliente((v) => ({ ...v, [campo]: e.target.value }));

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    iniciar(async () => {
      const r =
        props.modo === "edicion"
          ? await editarCliente(props.cliente.id, cliente)
          : await crearClienteConInversion({ cliente, inversion: entradaInversion(inversion) });
      if (r.ok) router.push(`/clientes/${r.id}`);
      else setRespuesta(r);
    });
  };

  return (
    <form onSubmit={enviar} noValidate className="vidrio flex flex-col gap-4 rounded-2xl p-5">
      <Aviso tono="info" titulo={T.avisoDatosSensibles} />
      <AvisoRespuesta respuesta={respuesta} />
      {props.modo === "edicion" && (
        <p className="text-hielo">
          {T.folio}: <span className="font-semibold tabular-nums">{props.cliente.folio}</span>
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo id="cliente-nombre" etiqueta={T.nombre} error={errores.nombre}>
          <Entrada
            id="cliente-nombre"
            name="nombre"
            autoComplete="off"
            maxLength={MAX_NOMBRE}
            value={cliente.nombre}
            onChange={cambiar("nombre")}
            aria-invalid={errores.nombre ? true : undefined}
            aria-describedby={descrita("nombre")}
          />
        </Campo>
        <Campo id="cliente-telefono" etiqueta={T.telefono} error={errores.telefono}>
          <Entrada
            id="cliente-telefono"
            name="telefono"
            inputMode="numeric"
            autoComplete="off"
            value={cliente.telefono}
            onChange={cambiar("telefono")}
            aria-invalid={errores.telefono ? true : undefined}
            aria-describedby={descrita("telefono")}
          />
        </Campo>
      </div>
      <Campo id="cliente-notas" etiqueta={T.notas} error={errores.notas}>
        <AreaTexto
          id="cliente-notas"
          name="notas"
          rows={3}
          maxLength={MAX_NOTAS}
          value={cliente.notas}
          onChange={cambiar("notas")}
          aria-invalid={errores.notas ? true : undefined}
          aria-describedby={descrita("notas")}
        />
      </Campo>
      {props.modo === "alta" && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-bold">{T.tituloNuevaInversion}</legend>
          <CamposInversion valores={inversion} cambiar={(c, v) => setInversion((x) => ({ ...x, [c]: v }))} errores={errores} />
        </fieldset>
      )}
      <div className="flex flex-wrap gap-3">
        <Boton type="submit" cargando={pendiente}>
          {T.guardar}
        </Boton>
        <Link
          href={props.modo === "edicion" ? `/clientes/${props.cliente.id}` : "/clientes"}
          className="inline-flex min-h-11 items-center px-3 text-hielo underline underline-offset-4"
        >
          {T.cancelar}
        </Link>
      </div>
    </form>
  );
}

/** «Archivar cliente»: solo lo pinta la ficha del dueño de un cliente activo. Pide confirmación. */
export function BotonArchivarCliente({ id }: { readonly id: string }) {
  const router = useRouter();
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <Boton
        variante="secundario"
        cargando={pendiente}
        onClick={() => {
          if (!window.confirm(T.confirmarArchivar)) return;
          iniciar(async () => {
            const r = await archivarCliente(id);
            if (r.ok) router.refresh();
            else setMensaje(r.mensaje);
          });
        }}
      >
        {T.archivar}
      </Boton>
      {mensaje !== null && (
        <p role="alert" className="text-sm font-semibold text-error-texto">
          {mensaje}
        </p>
      )}
    </div>
  );
}
