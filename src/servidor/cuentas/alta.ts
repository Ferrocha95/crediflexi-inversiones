import "server-only";
import { headers } from "next/headers";
import { hostAutorizado, MENSAJE_HOST_NO_AUTORIZADO } from "../guardiaHost";
import { usuarioActual } from "../sesion";
import { invitar } from "../supabase/invitaciones";
import { crearClienteServidor } from "../supabase/servidor";
import { organizacionDeSucursal, registrarCuenta, validarAlta } from "./consultas";

/**
 * Orquestación del alta (R5d). Junta las piezas de R5a–R5c con la sesión de
 * quien administra:
 *   1. validar_alta_cuenta (prueba en seco): permiso, alcance, dominio, reglas.
 *      Si falla, no se invita: no se manda ningún correo.
 *   2. Se arma el amarre (invitado_por = yo.id, la organización de la sucursal
 *      y la sucursal) y se invita (R5c), que escribe app_metadata.alta.
 *   3. registrar_cuenta escribe la fila; su amarre (R5a) exige que coincidan.
 *   4. Si registrar_cuenta falla, se deshace la invitación recién creada.
 * No dispara el enlace al segundo factor ni la plantilla del correo: eso es R5e.
 */

export const MENSAJE_SIN_SESION =
  "Tu sesión no está activa. Entra de nuevo con tu segundo factor y vuelve a intentar.";

export interface AltaEntrada {
  readonly correo: string;
  readonly nombre: string;
  readonly rol: string;
  readonly sucursalId: string;
  readonly jefeId?: string | null;
  readonly nivel?: string | null;
  readonly solicitudId?: string | null;
}

export type AltaResultado = { readonly ok: true; readonly usuarioId: string } | { readonly ok: false; readonly mensaje: string };

export async function darDeAltaCuenta(entrada: AltaEntrada): Promise<AltaResultado> {
  if (!hostAutorizado((await headers()).get("host"))) return { ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO };

  const yo = await usuarioActual();
  if (!yo) return { ok: false, mensaje: MENSAJE_SIN_SESION };

  const cliente = await crearClienteServidor();
  const jefeId = entrada.jefeId ?? null;
  const solicitudId = entrada.solicitudId ?? null;

  const validacion = await validarAlta(cliente, { correo: entrada.correo, rol: entrada.rol, sucursalId: entrada.sucursalId, jefeId, solicitudId });
  if (!validacion.ok) return validacion;

  const organizacion = await organizacionDeSucursal(cliente, entrada.sucursalId);
  if (!organizacion.ok) return organizacion;

  const invitacion = await invitar(entrada.correo, {
    invitado_por: yo.id,
    organizacion_id: organizacion.organizacionId,
    sucursal_id: entrada.sucursalId,
  });
  if (!invitacion.ok) return { ok: false, mensaje: invitacion.mensaje };

  const registro = await registrarCuenta(cliente, {
    authId: invitacion.authId,
    nombre: entrada.nombre,
    rol: entrada.rol,
    sucursalId: entrada.sucursalId,
    jefeId,
    nivel: entrada.nivel ?? null,
    solicitudId,
  });
  if (!registro.ok) {
    await invitacion.deshacer();
    return { ok: false, mensaje: registro.mensaje };
  }

  return { ok: true, usuarioId: registro.usuarioId };
}
