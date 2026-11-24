// Imprime el código del segundo factor (TOTP) de la demo local, sin app de
// autenticador. Úsalo cuando el sistema te pida el segundo factor:
//
//   npm run codigo:dev                 código de director@prueba.local
//   npm run codigo:dev -- gerente      código de otra clave (si está sembrada)
//
// El secreto es el que siembra el seed (DEMO_TOTP), así que el código coincide
// con el factor verificado de esa cuenta. Solo sirve en Supabase LOCAL, donde el
// secreto se guarda en texto plano; en producción cada persona usa su propio
// factor. No cambia ninguna regla de seguridad: solo calcula el mismo código que
// daría una app de autenticador.

import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { DEMO_TOTP } from "./generar-seed-dev.mjs";

const ALFABETO_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Decodifica un secreto base32 (RFC 4648, sin relleno) a bytes. */
export function base32ABytes(base32) {
  let bits = "";
  for (const caracter of base32.replace(/=+$/u, "").toUpperCase()) {
    const valor = ALFABETO_BASE32.indexOf(caracter);
    if (valor === -1) throw new Error(`Carácter base32 inválido: ${caracter}`);
    bits += valor.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** Código TOTP de 6 dígitos (RFC 6238: SHA1, paso de 30 s) para el instante dado. */
export function totp(secretoBase32, epochSegundos = Math.floor(Date.now() / 1000), paso = 30) {
  const contador = Math.floor(epochSegundos / paso);
  const mensaje = Buffer.alloc(8);
  mensaje.writeUInt32BE(Math.floor(contador / 2 ** 32), 0);
  mensaje.writeUInt32BE(contador >>> 0, 4);
  const hmac = crypto.createHmac("sha1", base32ABytes(secretoBase32)).update(mensaje).digest();
  const desplazamiento = hmac[hmac.length - 1] & 0x0f;
  const binario = hmac.readUInt32BE(desplazamiento) & 0x7fffffff;
  return (binario % 1_000_000).toString().padStart(6, "0");
}

function principal() {
  const clave = process.argv[2] ?? "director";
  const secreto = DEMO_TOTP[clave];
  if (!secreto) {
    const disponibles = Object.keys(DEMO_TOTP).join(", ");
    process.stderr.write(`No hay factor sembrado para "${clave}". Disponibles: ${disponibles}.\n`);
    process.exitCode = 1;
    return;
  }
  const ahora = Math.floor(Date.now() / 1000);
  const restan = 30 - (ahora % 30);
  const codigo = totp(secreto, ahora);
  process.stdout.write(
    `Código de ${clave}@prueba.local: ${codigo}\n` +
      `Válido ~${restan} s más. Si ya casi expira, vuelve a correr el comando.\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
