import type { DatoSensible } from "../pipeline/datosSensibles";

/**
 * Textos de pantalla de la cartera propia (Clientes). Viven aquí y no en
 * seed/ (decisión de Fernando del 16/12/2026). Cada mensaje dice qué falló y
 * qué hacer (regla 9 de CLAUDE.md).
 */

export const MAX_NOMBRE = 150;
export const MAX_NOTAS = 1000;

export const MENSAJES_CLIENTE = {
  nombreVacio: "Escribe el nombre del cliente.",
  nombreLargo: `El nombre del cliente puede tener hasta ${MAX_NOMBRE} caracteres. Acórtalo y guarda de nuevo.`,
  telefono: "El teléfono debe tener 10 dígitos, sin espacios, guiones ni letras. Corrígelo y guarda de nuevo.",
  notasLargas: `Las notas pueden tener hasta ${MAX_NOTAS} caracteres. Acórtalas y guarda de nuevo.`,
  datoSensibleJunto:
    "El nombre y las notas, juntos, parecen incluir un dato bancario o de identidad (CLABE, RFC o CURP). Esta app no los guarda: quítalo y guarda de nuevo.",
} as const;

export const MENSAJES_INVERSION = {
  monto: "Escribe el monto en pesos (MXN), mayor que 0, sin comas y con hasta 2 decimales. Por ejemplo: 100000.50.",
  fechaVencimiento: "La fecha de vencimiento no es válida. Escríbela como AAAA-MM-DD y con un día que exista.",
  fechaDeposito: "La fecha del depósito no es válida. Escríbela como AAAA-MM-DD y con un día que exista, o déjala vacía si aún no entra.",
} as const;

const NOMBRE_DATO: Record<DatoSensible, { readonly articulo: string; readonly pronombre: string }> = {
  CLABE: { articulo: "una CLABE", pronombre: "quítala" },
  CURP: { articulo: "una CURP", pronombre: "quítala" },
  RFC: { articulo: "un RFC", pronombre: "quítalo" },
};

/** Mensaje cuando el nombre o las notas parecen traer un dato sensible. */
export function mensajeDatoSensible(campo: "nombre" | "notas", tipo: DatoSensible): string {
  const { articulo, pronombre } = NOMBRE_DATO[tipo];
  const sujeto = campo === "nombre" ? "El nombre parece" : "Las notas parecen";
  return `${sujeto} incluir ${articulo}. Esta app no guarda datos bancarios ni de identidad: ${pronombre} y guarda de nuevo.`;
}
