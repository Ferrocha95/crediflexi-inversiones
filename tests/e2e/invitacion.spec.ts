import { expect, test } from "@playwright/test";
import { rutaInvitacion } from "./mailpit";
import { completarSegundoFactor, correoUnico, cuentaConfirmadaE2E, invitarE2E } from "./usuarios";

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

  test("un enlace inválido o ya usado da un mensaje claro, no un error de servidor", async ({ page }) => {
    await page.goto("/acceso/invitacion?token_hash=pkce_0000000000000000000000000000000000000000&type=invite");
    await expect(page.getByRole("heading", { level: 1, name: "Activa tu cuenta" })).toBeVisible();
    await page.getByLabel("Contraseña", { exact: true }).fill("Sintetica123Prueba");
    await page.getByLabel("Confirmar contraseña").fill("Sintetica123Prueba");
    await page.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /venció o ya se usó/i })).toBeVisible();
    await expect(page).toHaveURL(/\/acceso\/invitacion/);
  });
});
