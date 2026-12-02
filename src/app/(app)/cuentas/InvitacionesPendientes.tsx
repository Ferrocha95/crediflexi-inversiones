"use client";

import { Send } from "lucide-react";
import { useActionState } from "react";
import { fechaEnMexico } from "../../../aplicacion/fecha";
import { Boton } from "../../../componentes/ui/Boton";
import { EstadoVacio } from "../../../componentes/ui/EstadoVacio";
import { reenviar, type EstadoReenvio } from "./acciones";
import { rolLegible } from "./ListaCuentas";

/** Una invitación pendiente para la sección (lo que devuelve listarInvitacionesPendientes). */
interface InvitacionFila {
  readonly authId: string;
  readonly correo: string;
  readonly nombre: string | null;
  readonly rol: string | null;
  readonly sucursal: string | null;
  readonly invitadoEn: string | null;
}

const INICIAL: EstadoReenvio = { estado: "inicial" };

/**
 * Sección «Invitaciones pendientes» de /cuentas (R6b, sub-paso 3, D2+D3): una
 * fila por invitación sin aceptar, con su botón Reenviar. SIN Cancelar: va en su
 * propio sub-paso (D12; PENDIENTES_TECNICOS.md (ooooooo)).
 */
export function InvitacionesPendientes({ invitaciones }: { readonly invitaciones: readonly InvitacionFila[] }) {
  if (invitaciones.length === 0) {
    return (
      <EstadoVacio
        titulo="No hay invitaciones pendientes"
        descripcion="Cuando invites a alguien y aún no acepte, aparecerá aquí."
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Invitaciones enviadas que aún no se aceptan</caption>
        <thead>
          <tr className="border-b border-hielo/25 text-sm text-hielo">
            <th scope="col" className="py-2 pr-4 font-semibold">Correo</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Nombre</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Rol</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Sucursal</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Invitada el</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {invitaciones.map((i) => (
            <FilaInvitacion key={i.authId} invitacion={i} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilaInvitacion({ invitacion: i }: { readonly invitacion: InvitacionFila }) {
  const [estado, accion, enviando] = useActionState(reenviar, INICIAL);
  return (
    <tr className="border-b border-hielo/10 align-top">
      <td className="py-3 pr-4 font-semibold break-all">{i.correo}</td>
      <td className="py-3 pr-4 text-hielo">{i.nombre ?? "—"}</td>
      <td className="py-3 pr-4 text-hielo">{i.rol !== null ? rolLegible(i.rol) : "—"}</td>
      <td className="py-3 pr-4 text-hielo">{i.sucursal ?? "—"}</td>
      <td className="py-3 pr-4 text-hielo whitespace-nowrap">
        {i.invitadoEn !== null ? fechaEnMexico(new Date(i.invitadoEn)) : "—"}
      </td>
      <td className="py-3 pr-4">
        <form action={accion} className="flex flex-col items-start gap-2">
          <input type="hidden" name="authId" value={i.authId} />
          <Boton
            type="submit"
            variante="secundario"
            cargando={enviando}
            icono={<Send aria-hidden="true" className="size-5" />}
          >
            Reenviar<span className="sr-only"> la invitación a {i.correo}</span>
          </Boton>
          {/* Región viva siempre presente, para que el lector de pantalla anuncie el cambio. */}
          <p role="status" className="text-sm text-hielo">
            {estado.estado === "ok" ? `Invitación reenviada a ${i.correo}.` : ""}
          </p>
          {estado.estado === "error" && (
            <p role="alert" className="max-w-xs text-sm font-semibold text-error-texto">
              {estado.mensaje}
            </p>
          )}
        </form>
      </td>
    </tr>
  );
}
