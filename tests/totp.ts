import { createHmac } from "node:crypto";

// TOTP (RFC 6238, SHA-1, paso de 30 s) para las pruebas: calcula el código
// de 6 dígitos que daría una app de autenticación con la clave que entrega
// Supabase al registrar el factor (totp.secret, en base32). Solo con node:crypto,
// sin dependencias nuevas. Lo usan los ayudantes de tests/e2e y tests/rls con
// cuentas sintéticas; la clave nunca se imprime.

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 (RFC 4648) a bytes. Ignora espacios, guiones y "=" finales. */
export function base32Decodificar(texto: string): Uint8Array {
  const limpio = texto.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
  let bits = 0;
  let valor = 0;
  const salida: number[] = [];
  for (const c of limpio) {
    const i = ALFABETO.indexOf(c);
    if (i === -1) throw new Error(`La clave no es base32 válida (carácter "${c}").`);
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      salida.push((valor >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Uint8Array.from(salida);
}

/** Código TOTP del instante `ahoraMs` (por omisión, ahora). */
export function codigoTotp(secretoBase32: string, ahoraMs: number = Date.now(), digitos = 6): string {
  const contador = Math.floor(ahoraMs / 1000 / 30);
  const mensaje = Buffer.alloc(8);
  mensaje.writeBigUInt64BE(BigInt(contador));
  const hmac = createHmac("sha1", base32Decodificar(secretoBase32)).update(mensaje).digest();
  const desplazamiento = hmac[hmac.length - 1] & 0x0f;
  const numero = (hmac.readUInt32BE(desplazamiento) & 0x7fffffff) % 10 ** digitos;
  return String(numero).padStart(digitos, "0");
}
