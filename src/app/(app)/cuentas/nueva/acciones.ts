"use server";

import { headers } from "next/headers";
import { puedeAdministrarCuentas } from "../../../../componentes/estructura/navegacion";
import { darDeAltaCuenta } from "../../../../servidor/cuentas/alta";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../../../../servidor/guardiaHost";
import { usuarioActual } from "../../../../servidor/sesion";

/**
 * Acción del alta por invitación /cuentas/nueva (R6b). Repite por su cuenta el
 * guardia de host y el usuario activo (el layout no basta; cada punto de entrada
 * se revisa, B2) y reutiliza puedeAdministrarCuentas —la misma función que
 * gobierna el menú, la lista y la página—, no una copia. Después delega en
 * darDeAltaCuenta (R5d), que vuelve a validar y autorizar contra la base.
 *
 * El nivel de comisión no se pide en el alta (D6: va en el detalle, R6c): se da
 * de alta con nivel nulo. En el caso bueno devuelve el desglose para la pantalla
 * (a quién se invitó, con qué rol y sucursal); en el malo, el mensaje en español
 * del RPC, tal cual.
 */

const MENSAJE_SIN_PERMISO_ALTA =
  "Solo un Director Regional o alguien con la bandera Sistemas puede dar de alta cuentas.";

export interface DesgloseAlta {
  readonly nombre: string;
  readonly correo: string;
  readonly rolLegible: string;
  readonly sucursal: string;
}

export type EstadoAlta =
  | { readonly estado: "inicial" }
  | { readonly estado: "error"; readonly mensaje: string }
  | { readonly estado: "ok"; readonly desglose: DesgloseAlta };

const ROL_LEGIBLE: Record<string, string> = {
  EJECUTIVO: "Ejecutivo",
  GERENTE: "Gerente",
  EXTERNO: "Externo",
};

function texto(datos: FormData, campo: string): string {
  const valor = datos.get(campo);
  return typeof valor === "string" ? valor.trim() : "";
}

export async function darDeAlta(_previo: EstadoAlta, datos: FormData): Promise<EstadoAlta> {
  if (!hostAutorizado((await headers()).get("host"))) return { estado: "error", mensaje: MENSAJE_HOST_NO_AUTORIZADO };

  const yo = await usuarioActual();
  if (!yo || !puedeAdministrarCuentas(yo)) return { estado: "error", mensaje: MENSAJE_SIN_PERMISO_ALTA };

  const nombre = texto(datos, "nombre");
  const correo = texto(datos, "correo");
  const rol = texto(datos, "rol");
  const sucursalId = texto(datos, "sucursalId");
  const sucursalNombre = texto(datos, "sucursalNombre");
  const jefeId = texto(datos, "jefeId");

  const resultado = await darDeAltaCuenta({
    nombre,
    correo,
    rol,
    sucursalId,
    jefeId: jefeId === "" ? null : jefeId,
  });

  if (!resultado.ok) return { estado: "error", mensaje: resultado.mensaje };

  return {
    estado: "ok",
    desglose: { nombre, correo, rolLegible: ROL_LEGIBLE[rol] ?? rol, sucursal: sucursalNombre },
  };
}
