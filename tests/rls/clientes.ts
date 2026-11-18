import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { inject } from "vitest";
import { codigoTotp } from "../totp";
import { OPCIONES_CLIENTE } from "./entorno";
import { correoDe, type ClaveUsuario } from "./fixtures";

function clienteSinSesion(): SupabaseClient {
  const { url, llavePublicable } = inject("rls");
  return createClient(url, llavePublicable, OPCIONES_CLIENTE);
}

// Cliente sin sesión: consulta como el rol anon.
export function comoAnonimo(): SupabaseClient {
  return clienteSinSesion();
}

// Inicia sesión con correo y contraseña y devuelve un cliente que consulta con
// los permisos de esa persona (rol authenticated, sujeto a RLS).
export async function iniciarSesion(
  correo: string,
  contrasena: string,
): Promise<SupabaseClient> {
  const cliente = clienteSinSesion();
  const { error } = await cliente.auth.signInWithPassword({ email: correo, password: contrasena });
  if (error) {
    throw new Error(
      `No se pudo iniciar sesión como ${correo}: ${error.message}. ` +
        "Revisa que la cuenta de prueba se haya creado.",
    );
  }
  return cliente;
}

// Claves TOTP de las cuentas de prueba registradas en este proceso (solo en
// memoria, nunca se imprimen).
const secretos = new Map<string, string>();

/**
 * Como iniciarSesion, pero completa el segundo factor: la sesión queda en aal2,
 * como la de una persona que ya escribió su código (las cuentas de prueba
 * también llevan MFA, sin excepción por dominio). Si la cuenta ya tiene un
 * factor verificado cuya clave no se conoce en este proceso, `admin` (el
 * cliente de tests/rls/admin.ts, que pasa quien llama: este módulo no carga la
 * llave de servicio) lo borra y se registra uno nuevo: es el mismo
 * procedimiento previsto para un factor perdido.
 */
export async function iniciarSesionConFactor(correo: string, contrasena: string, admin: SupabaseClient): Promise<SupabaseClient> {
  const cliente = await iniciarSesion(correo, contrasena);
  const lista = await cliente.auth.mfa.listFactors();
  if (lista.error) throw new Error(`No se pudieron leer los factores de ${correo}: ${lista.error.message}`);
  let factorId = lista.data.totp[0]?.id;
  let secreto = secretos.get(correo);
  if (factorId === undefined || secreto === undefined) {
    const { data: usuario } = await cliente.auth.getUser();
    for (const f of lista.data.all) {
      const borrado = await admin.auth.admin.mfa.deleteFactor({ userId: usuario.user!.id, id: f.id });
      if (borrado.error) throw new Error(`No se pudo borrar un factor anterior de ${correo}: ${borrado.error.message}`);
    }
    const alta = await cliente.auth.mfa.enroll({ factorType: "totp", friendlyName: "App de autenticación" });
    if (alta.error) throw new Error(`No se pudo registrar el segundo factor de ${correo}: ${alta.error.message}`);
    factorId = alta.data.id;
    secreto = alta.data.totp.secret;
    secretos.set(correo, secreto);
  }
  await verificarFactor(cliente, correo, factorId, secreto);
  return cliente;
}

// Escribe el código TOTP del factor dado: la sesión del cliente sube a aal2.
async function verificarFactor(cliente: SupabaseClient, correo: string, factorId: string, secreto: string): Promise<void> {
  const verificacion = await cliente.auth.mfa.challengeAndVerify({ factorId, code: codigoTotp(secreto) });
  if (verificacion.error) throw new Error(`No se pudo verificar el segundo factor de ${correo}: ${verificacion.error.message}`);
}

// Inicia sesión como el usuario sintético base indicado (E1, G1, D1, ...) y
// completa el segundo factor que le registró setup-global.ts: la sesión queda
// en aal2, como exige la base desde la migración mfa_aal2.
export async function comoUsuario(clave: ClaveUsuario): Promise<SupabaseClient> {
  const { contrasena, factores } = inject("rls");
  const correo = correoDe(clave);
  const cliente = await iniciarSesion(correo, contrasena);
  await verificarFactor(cliente, correo, factores[clave].id, factores[clave].secreto);
  return cliente;
}

// Como comoUsuario, pero sin el segundo factor: sesión aal1 (solo contraseña).
// Para comprobar que la base no deja leer ni escribir sin aal2.
export async function comoUsuarioSinFactor(clave: ClaveUsuario): Promise<SupabaseClient> {
  return iniciarSesion(correoDe(clave), inject("rls").contrasena);
}
