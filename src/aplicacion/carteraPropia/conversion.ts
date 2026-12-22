import { puedeTenerCartera } from "./acceso";
import { validarInversion, type EntradaInversion, type InversionValida, type Validacion } from "./modelo";
import { MENSAJES_INVERSION } from "./textos";

/**
 * Pasar un prospecto a cliente (decisión h; plan
 * C:\dev\informes\cartera_propia_tramo7_plan.md §2.1). Puras.
 *
 * - Se copian el nombre y el contacto (como teléfono). No se copian
 *   comentarios, estatus ni seguimiento.
 * - Se pide la primera inversión (P-3), con las mismas reglas que en
 *   /clientes (validarInversion): el monto viaja como texto y se lee con
 *   Decimal, nunca como number.
 * - Solo el dueño, si puede tener cartera (EJECUTIVO o EXTERNO, decisión e),
 *   con el prospecto activo y sin convertir. La base repite todo esto.
 */

export interface ProspectoParaConversion {
  readonly nombre: string;
  readonly contacto: string;
}

export interface DatosConversion {
  readonly cliente: { readonly nombre: string; readonly telefono: string };
  readonly inversion: InversionValida;
}

type CampoInversion = "monto" | "fechaVencimiento" | "fechaDeposito";

/**
 * Lo recibido viene de un formulario o de una acción del servidor (unknown):
 * se revisa su forma antes de validarlo. Un monto que no es texto (por ejemplo
 * un number) se rechaza.
 */
function leerEntrada(inversion: unknown): Validacion<EntradaInversion, CampoInversion> {
  const e = (typeof inversion === "object" && inversion !== null ? inversion : {}) as Record<string, unknown>;
  const deposito = e.fechaDeposito ?? null;
  const errores: Partial<Record<CampoInversion, string>> = {};
  if (typeof e.monto !== "string") errores.monto = MENSAJES_INVERSION.monto;
  if (typeof e.fechaVencimiento !== "string") errores.fechaVencimiento = MENSAJES_INVERSION.fechaVencimiento;
  if (deposito !== null && typeof deposito !== "string") errores.fechaDeposito = MENSAJES_INVERSION.fechaDeposito;
  if (typeof e.monto !== "string" || typeof e.fechaVencimiento !== "string" || (deposito !== null && typeof deposito !== "string")) {
    return { ok: false, errores };
  }
  return { ok: true, valor: { monto: e.monto, fechaVencimiento: e.fechaVencimiento, fechaDeposito: deposito } };
}

export function datosDeConversion(prospecto: ProspectoParaConversion, inversion: unknown): Validacion<DatosConversion, CampoInversion> {
  const entrada = leerEntrada(inversion);
  if (!entrada.ok) return entrada;
  const v = validarInversion(entrada.valor);
  if (!v.ok) return v;
  return { ok: true, valor: { cliente: { nombre: prospecto.nombre, telefono: prospecto.contacto }, inversion: v.valor } };
}

/**
 * Solo la primera inversión, sin el prospecto (decisión h, V-4): la acción
 * pasarACliente la revisa antes de tocar la base. El nombre y el contacto los
 * copia la función de la base.
 */
export function validarInversionDeConversion(inversion: unknown): Validacion<InversionValida, CampoInversion> {
  const entrada = leerEntrada(inversion);
  if (!entrada.ok) return entrada;
  return validarInversion(entrada.valor);
}

export interface ProspectoConvertible {
  readonly ejecutivoId: string;
  readonly archivadoEn: string | null;
  readonly convertidoEn?: string | null;
}

export function puedePasarACliente(
  usuario: { readonly id: string; readonly rol: string; readonly sistemas?: boolean },
  prospecto: ProspectoConvertible,
): boolean {
  return (
    puedeTenerCartera(usuario) &&
    usuario.id === prospecto.ejecutivoId &&
    prospecto.archivadoEn === null &&
    (prospecto.convertidoEn ?? null) === null
  );
}
