"use client";

import { UserCheck } from "lucide-react";
import { useActionState } from "react";
import { Aviso } from "../../../componentes/ui/Aviso";
import { Boton } from "../../../componentes/ui/Boton";
import { Campo, Entrada } from "../../../componentes/ui/Campo";
import { activarCuenta, type EstadoInvitacion } from "./acciones";

const INICIAL: EstadoInvitacion = { error: null };

/**
 * Contraseña y su confirmación para activar la cuenta invitada. El token_hash y el
 * type van ocultos: la acción los verifica solo al enviar, no al cargar. El error
 * de la acción se anuncia en cuanto aparece.
 */
export function FormularioInvitacion({ tokenHash, tipo }: { readonly tokenHash: string; readonly tipo: string }) {
  const [estado, accion, enviando] = useActionState(activarCuenta, INICIAL);
  const error = estado.error;

  return (
    <form action={accion} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={tipo} />
      {error !== null && <Aviso tono="error" role="alert" titulo={error} />}
      <Campo id="contrasena" etiqueta="Contraseña" ayuda="Al menos 12 caracteres, con una minúscula, una mayúscula y un número.">
        <Entrada
          id="contrasena"
          name="contrasena"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={320}
          aria-describedby="contrasena-ayuda"
          aria-invalid={error !== null || undefined}
        />
      </Campo>
      <Campo id="confirmacion" etiqueta="Confirmar contraseña">
        <Entrada
          id="confirmacion"
          name="confirmacion"
          type="password"
          autoComplete="new-password"
          required
          maxLength={320}
          aria-invalid={error !== null || undefined}
        />
      </Campo>
      <Boton type="submit" cargando={enviando} icono={<UserCheck aria-hidden="true" className="size-5" />} className="mt-1 w-full">
        Activar mi cuenta
      </Boton>
    </form>
  );
}
