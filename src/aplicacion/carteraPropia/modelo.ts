import { Decimal, RE_MONTO } from "../../domain/comun/decimal";
import { pareceDatoSensible } from "../pipeline/datosSensibles";
import { esFechaReal } from "../pipeline/normalizar";
import { MAX_NOMBRE, MAX_NOTAS, MENSAJES_CLIENTE, MENSAJES_INVERSION, mensajeDatoSensible } from "./textos";

/**
 * Validación de un cliente y de una inversión de la cartera propia, antes de
 * mandarlos a la base (que repite las mismas reglas con check). Puras.
 *
 * Solo datos básicos (plan §2): nombre, teléfono y notas del cliente; monto,
 * vencimiento y depósito de la inversión. El folio lo asigna la base y el
 * ejecutivo lo pone la base: no se reciben aquí. Moneda: solo MXN (decisión g).
 * La guardia de CLABE, CURP y RFC es la de prospectos (pareceDatoSensible).
 */

export type Validacion<T, C extends string> =
  | { readonly ok: true; readonly valor: T }
  | { readonly ok: false; readonly errores: Partial<Record<C, string>> };

export interface EntradaCliente {
  readonly nombre: string;
  readonly telefono: string;
  readonly notas: string;
}

export interface ClienteValido {
  readonly nombre: string;
  readonly telefono: string;
  readonly notas: string;
}

const RE_TELEFONO = /^[0-9]{10}$/;

export function validarCliente(entrada: EntradaCliente): Validacion<ClienteValido, "nombre" | "telefono" | "notas"> {
  const errores: Partial<Record<"nombre" | "telefono" | "notas", string>> = {};
  const nombre = entrada.nombre.trim();

  if (nombre === "") errores.nombre = MENSAJES_CLIENTE.nombreVacio;
  else if (nombre.length > MAX_NOMBRE) errores.nombre = MENSAJES_CLIENTE.nombreLargo;
  if (!RE_TELEFONO.test(entrada.telefono)) errores.telefono = MENSAJES_CLIENTE.telefono;
  if (entrada.notas.length > MAX_NOTAS) errores.notas = MENSAJES_CLIENTE.notasLargas;

  // Como la base revisa nombre || ' ' || notas, también se revisan juntos.
  const enNombre = pareceDatoSensible(nombre);
  const enNotas = pareceDatoSensible(entrada.notas);
  if (enNombre !== null) errores.nombre = mensajeDatoSensible("nombre", enNombre);
  if (enNotas !== null) errores.notas = mensajeDatoSensible("notas", enNotas);
  if (enNombre === null && enNotas === null && pareceDatoSensible(`${nombre} ${entrada.notas}`) !== null) {
    errores.notas = MENSAJES_CLIENTE.datoSensibleJunto;
  }

  if (Object.keys(errores).length > 0) return { ok: false, errores };
  return { ok: true, valor: { nombre, telefono: entrada.telefono, notas: entrada.notas } };
}

export interface EntradaInversion {
  /** Pesos MXN como texto: sin comas, hasta 2 decimales. */
  readonly monto: string;
  /** AAAA-MM-DD */
  readonly fechaVencimiento: string;
  /** AAAA-MM-DD, o null si el depósito aún no entra. */
  readonly fechaDeposito: string | null;
}

export interface InversionValida {
  readonly monto: Decimal;
  readonly fechaVencimiento: string;
  readonly fechaDeposito: string | null;
}

const RE_FECHA = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/** true si el texto es AAAA-MM-DD y la fecha existe en el calendario. */
function esFechaIso(texto: string): boolean {
  const m = RE_FECHA.exec(texto);
  return m !== null && esFechaReal(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function validarInversion(
  entrada: EntradaInversion,
): Validacion<InversionValida, "monto" | "fechaVencimiento" | "fechaDeposito"> {
  const errores: Partial<Record<"monto" | "fechaVencimiento" | "fechaDeposito", string>> = {};
  const texto = entrada.monto.trim();
  const monto = RE_MONTO.test(texto) ? new Decimal(texto) : null;

  if (monto === null || !monto.greaterThan(0)) errores.monto = MENSAJES_INVERSION.monto;
  if (!esFechaIso(entrada.fechaVencimiento)) errores.fechaVencimiento = MENSAJES_INVERSION.fechaVencimiento;
  if (entrada.fechaDeposito !== null && !esFechaIso(entrada.fechaDeposito)) errores.fechaDeposito = MENSAJES_INVERSION.fechaDeposito;

  if (monto === null || Object.keys(errores).length > 0) return { ok: false, errores };
  return { ok: true, valor: { monto, fechaVencimiento: entrada.fechaVencimiento, fechaDeposito: entrada.fechaDeposito } };
}

/** Decisión a: una inversión cuenta como captada cuando entra el depósito. */
export function estaCaptada(inversion: { readonly fechaDeposito: string | null }): boolean {
  return inversion.fechaDeposito !== null;
}
