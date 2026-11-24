"use client";

import { LogIn, UserCheck } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { RUTA_ACCESO } from "../../../aplicacion/acceso/rutas";
import { Aviso } from "../../../componentes/ui/Aviso";
import { Boton } from "../../../componentes/ui/Boton";
import { Campo, Entrada } from "../../../componentes/ui/Campo";
import { activarCuenta, type EstadoInvitacion } from "./acciones";

const INICIAL: EstadoInvitacion = { error: null };

/**
 * Enlace inválido, vencido o ya usado: reintentar no ayuda. Se muestran los dos
 * caminos: entrar (si la persona ya activó su cuenta y solo volvió a abrir el
 * enlace) o pedir que le reenvíen la invitación (el reenvío lo hace quien
 * administra; no hay botón público, para no filtrar correos ni abrir spam).
 */
function EnlaceNoSirve({ mensaje }: { readonly mensaje: string }) {
  return (
    <div className="flex flex-col gap-5">
      <Aviso tono="error" role="alert" titulo={mensaje} />
      <div className="flex flex-col gap-2">
        <p className="text-hielo">¿Ya activaste tu cuenta antes? Entra con tu correo y tu contraseña.</p>
        <Link
          href={RUTA_ACCESO}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-hielo px-5 font-bold text-marino transition-colors duration-150 hover:bg-blanco"
        >
          <LogIn aria-hidden="true" className="size-5" />
          Entrar
        </Link>
      </div>
      <p className="text-hielo">
        ¿No la has activado? Pídele a tu gerente (o a quien administra el sistema) que te reenvíe la invitación.
      </p>
    </div>
  );
}

/**
 * Contraseña y su confirmación para activar la cuenta invitada. El token_hash y el
 * type van ocultos: la acción los verifica solo al enviar, no al cargar. El error
 * de la acción se anuncia en cuanto aparece. Si el enlace no sirve (terminal), se
 * muestran los dos caminos en vez del formulario.
 */
export function FormularioInvitacion({ tokenHash, tipo }: { readonly tokenHash: string; readonly tipo: string }) {
  const [estado, accion, enviando] = useActionState(activarCuenta, INICIAL);
  const error = estado.error;

  if (estado.terminal === true && error !== null) return <EnlaceNoSirve mensaje={error} />;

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
