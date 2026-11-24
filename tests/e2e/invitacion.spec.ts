import { expect, test } from "@playwright/test";
import { rutaInvitacion } from "./mailpit";
import { completarSegundoFactor, correoUnico, cuentaConfirmadaE2E, invitarE2E, reinvitarE2E } from "./usuarios";

// Alta por invitación de punta a punta (R5e): invitar -> leer el correo real en
// Mailpit -> abrir el enlace -> poner contraseña -> registrar el segundo factor
// (obligatorio) -> entrar a la app. Todo sintético (@e2e.test); la limpieza borra
// las cuentas al final.

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("aceptar la invitación", () => {
  test("del correo a la app: contraseña, segundo factor y adentro; el enlace no se gasta al cargar", async ({ page }) => {
    test.setTimeout(120_000);
    const correo = correoUnico("invitacion");
    const { authId } = await invitarE2E(correo);
    const ruta = await rutaInvitacion(correo);

    // Al cargar la página NO se verifica nada: la cuenta sigue sin confirmar.
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1, name: "Activa tu cuenta" })).toBeVisible();
    await expect(page.getByLabel("Contraseña", { exact: true })).toBeVisible();
    expect(await cuentaConfirmadaE2E(authId)).toBe(false);

    // Activar: pone la contraseña (y su confirmación) y manda al segundo factor.
    await page.getByLabel("Contraseña", { exact: true }).fill("Sintetica123Prueba");
    await page.getByLabel("Confirmar contraseña").fill("Sintetica123Prueba");
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page).toHaveURL(/\/acceso\/segundo-factor/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Activa tu segundo factor" })).toBeVisible();

    await completarSegundoFactor(page, correo);
    await expect(page).not.toHaveURL(/\/acceso/, { timeout: 20_000 });
    expect(await cuentaConfirmadaE2E(authId)).toBe(true);
  });

  test("un enlace inválido o ya usado muestra los dos caminos (entrar / pedir reenvío), no un error de servidor", async ({ page }) => {
    await page.goto("/acceso/invitacion?token_hash=pkce_0000000000000000000000000000000000000000&type=invite");
    await expect(page.getByRole("heading", { level: 1, name: "Activa tu cuenta" })).toBeVisible();
    await page.getByLabel("Contraseña", { exact: true }).fill("Sintetica123Prueba");
    await page.getByLabel("Confirmar contraseña").fill("Sintetica123Prueba");
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    // Estado terminal: los dos caminos, no el formulario.
    await expect(page.getByRole("alert").filter({ hasText: /venció o ya se usó/i })).toBeVisible();
    await expect(page.getByRole("link", { name: "Entrar" })).toHaveAttribute("href", "/acceso");
    await expect(page.getByText(/reenvíe la invitación/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Activar mi cuenta" })).toHaveCount(0);
    await expect(page).toHaveURL(/\/acceso\/invitacion/);
  });

  test("reenviar: el enlace nuevo activa y el viejo ya no sirve", async ({ page }) => {
    test.setTimeout(120_000);
    const correo = correoUnico("reinvitacion");
    await invitarE2E(correo);
    const rutaVieja = await rutaInvitacion(correo);

    // Reenviar (lo que dispara reenviarInvitacion): token nuevo, correo nuevo.
    await reinvitarE2E(correo);
    const rutaNueva = await rutaInvitacion(correo, { distintoDe: rutaVieja });
    expect(rutaNueva).not.toBe(rutaVieja);

    // El enlace viejo ya no activa: estado terminal.
    await page.goto(rutaVieja);
    await page.getByLabel("Contraseña", { exact: true }).fill("Sintetica123Prueba");
    await page.getByLabel("Confirmar contraseña").fill("Sintetica123Prueba");
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /venció o ya se usó/i })).toBeVisible();

    // El enlace nuevo sí activa y pasa al segundo factor.
    await page.goto(rutaNueva);
    await page.getByLabel("Contraseña", { exact: true }).fill("Sintetica123Prueba");
    await page.getByLabel("Confirmar contraseña").fill("Sintetica123Prueba");
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page).toHaveURL(/\/acceso\/segundo-factor/, { timeout: 20_000 });
  });
});
