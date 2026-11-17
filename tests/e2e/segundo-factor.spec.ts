import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { codigoTotp } from "../totp";
import { correoUnico, crearUsuarioE2E, entrar } from "./usuarios";

// Pantalla del segundo factor (/acceso/segundo-factor): registrar el TOTP con
// el QR y la clave, y verificar el código en el siguiente inicio de sesión. El
// código se calcula con la clave que muestra la pantalla (tests/totp.ts), como
// lo haría una app de autenticación. Todo sintético (@e2e.test).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ storageState: { cookies: [], origins: [] } });

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

test.describe("segundo factor", () => {
  test("registrar con la clave, entrar, y en el siguiente inicio verificar el código", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const u = await crearUsuarioE2E({ correo: correoUnico("mfa"), nombre: "Ejecutiva E2E Segundo Factor", rol: "EJECUTIVO" });
    await entrar(page, u.correo, u.contrasena);

    // Registro: obligatorio, sin "más tarde"; muestra el correo, no el nombre.
    await page.goto("/acceso/segundo-factor");
    await expect(page.getByRole("heading", { level: 1, name: "Activa tu segundo factor" })).toBeVisible();
    await expect(page.getByText(`Cuenta: ${u.correo}`)).toBeVisible();
    await expect(page.getByText("Ejecutiva E2E Segundo Factor")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /más tarde|omitir|después/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
    await sinViolaciones(page);

    await page.getByRole("button", { name: "Generar mi código QR" }).click();
    await expect(page.getByRole("img", { name: "Código QR para tu app de autenticación" })).toBeVisible();
    const clave = ((await page.getByText(/^[A-Z2-7]{4}( [A-Z2-7]{1,4})+$/).textContent()) ?? "").replace(/\s/g, "");
    expect(clave.length).toBeGreaterThanOrEqual(16);
    await sinViolaciones(page);

    // Un código mal escrito no avanza y dice qué escribir.
    await page.getByLabel("Código de 6 dígitos").fill("12a456");
    await page.getByRole("button", { name: "Activar y entrar" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Escribe los 6 dígitos" })).toBeVisible();

    await page.getByLabel("Código de 6 dígitos").fill(codigoTotp(clave));
    await page.getByRole("button", { name: "Activar y entrar" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/, { timeout: 20_000 });

    // Ya en aal2, la pantalla del segundo factor manda al destino.
    await page.goto("/acceso/segundo-factor?siguiente=/pipeline");
    await expect(page).toHaveURL(/\/pipeline$/);

    // Siguiente inicio de sesión: ahora pide el código, no el registro.
    await page.context().clearCookies();
    await entrar(page, u.correo, u.contrasena);
    await page.goto("/acceso/segundo-factor");
    await expect(page.getByRole("heading", { level: 1, name: "Escribe tu código" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Generar mi código QR" })).toHaveCount(0);

    await page.getByLabel("Código de 6 dígitos").fill("000000" === codigoTotp(clave) ? "111111" : "000000");
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "El código no es correcto" })).toBeVisible();
    await sinViolaciones(page);

    await page.getByLabel("Código de 6 dígitos").fill(codigoTotp(clave));
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/, { timeout: 20_000 });
  });

  test("sin sesión, la pantalla manda a /acceso con el destino", async ({ page }) => {
    await page.goto("/acceso/segundo-factor?siguiente=/pipeline");
    await expect(page).toHaveURL(/\/acceso\?siguiente=%2Fpipeline$/);
  });

  test("cerrar sesión desde la pantalla del segundo factor", async ({ page }) => {
    const u = await crearUsuarioE2E({ correo: correoUnico("mfa-salir"), nombre: "Ejecutivo E2E Sale", rol: "EJECUTIVO" });
    await entrar(page, u.correo, u.contrasena);
    await page.goto("/acceso/segundo-factor");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/acceso$/);
    await page.goto("/acceso/segundo-factor");
    await expect(page).toHaveURL(/\/acceso$/);
  });
});
