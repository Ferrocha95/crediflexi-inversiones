import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { codigoTotp } from "../totp";
import { correoUnico, crearUsuarioE2E, entrar } from "./usuarios";

// Segundo factor (TOTP), obligatorio para los tres roles: con correo y
// contraseña la sesión queda en aal1 y la app manda a /acceso/segundo-factor;
// registrarlo es obligatorio en ese momento, sin "más tarde" (la otra salida es
// cerrar sesión). El código se calcula con la clave que muestra la pantalla
// (tests/totp.ts), como lo haría una app de autenticación. Todo sintético.

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ storageState: { cookies: [], origins: [] } });

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** Solo correo y contraseña: la app debe dejar la sesión en /acceso/segundo-factor. */
async function soloContrasena(page: Page, correo: string, contrasena: string, ruta = "/acceso"): Promise<void> {
  await page.goto(ruta);
  await page.getByLabel("Correo").fill(correo);
  await page.getByLabel("Contraseña").fill(contrasena);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/acceso\/segundo-factor/, { timeout: 20_000 });
}

test.describe("segundo factor", () => {
  test("primer inicio sin factor: registro obligatorio; después, el código en cada inicio", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const u = await crearUsuarioE2E({ correo: correoUnico("mfa"), nombre: "Ejecutiva E2E Segundo Factor", rol: "EJECUTIVO", sinFactor: true });
    await soloContrasena(page, u.correo, u.contrasena, "/acceso?siguiente=%2Fpipeline");
    await expect(page).toHaveURL(/\/acceso\/segundo-factor\?siguiente=%2Fpipeline$/);

    // No se puede posponer: cualquier ruta de la app regresa aquí.
    for (const ruta of ["/", "/cotizador", "/pipeline/envio"]) {
      await page.goto(ruta);
      await expect(page, ruta).toHaveURL(/\/acceso\/segundo-factor/);
    }
    // Una petición que no es navegación (el PDF) recibe 401, no datos.
    expect((await page.request.post("/cotizador/pdf", { data: {} })).status()).toBe(401);

    // Registro: muestra el correo, no el nombre; sin "más tarde"; con Cerrar sesión.
    await page.goto("/acceso/segundo-factor?siguiente=%2Fpipeline");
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
    await expect(page).toHaveURL(/\/pipeline$/, { timeout: 20_000 });

    // Ya en aal2, la pantalla del segundo factor manda al destino.
    await page.goto("/acceso/segundo-factor?siguiente=/cotizador");
    await expect(page).toHaveURL(/\/cotizador$/);

    // Siguiente inicio de sesión: pide el código, no el registro.
    await page.context().clearCookies();
    await soloContrasena(page, u.correo, u.contrasena);
    await expect(page.getByRole("heading", { level: 1, name: "Escribe tu código" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Generar mi código QR" })).toHaveCount(0);

    await page.getByLabel("Código de 6 dígitos").fill(codigoTotp(clave) === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "El código no es correcto" })).toBeVisible();
    await sinViolaciones(page);

    // El código del registro pudo ser el mismo de este paso de 30 s: si Auth lo rechaza, se espera al siguiente.
    for (let intento = 0; intento < 2; intento++) {
      await page.getByLabel("Código de 6 dígitos").fill(codigoTotp(clave));
      await page.getByRole("button", { name: "Verificar" }).click();
      const dentro = await page
        .waitForURL((url) => url.pathname === "/", { timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      if (dentro) break;
      await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
    }
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  });

  test("con un factor ya registrado, entrar() escribe el código y llega al destino", async ({ page }) => {
    const u = await crearUsuarioE2E({ correo: correoUnico("mfa-con-factor"), nombre: "Ejecutivo E2E Con Factor", rol: "EJECUTIVO" });
    expect(u.secreto).not.toBeNull();
    await entrar(page, u.correo, u.contrasena, "/acceso?siguiente=%2Fcotizador");
    await expect(page).toHaveURL(/\/cotizador$/);
  });

  test("sin sesión, la pantalla manda a /acceso con el destino", async ({ page }) => {
    await page.goto("/acceso/segundo-factor?siguiente=/pipeline");
    await expect(page).toHaveURL(/\/acceso\?siguiente=%2Fpipeline$/);
  });

  test("cerrar sesión desde la pantalla del segundo factor", async ({ page }) => {
    const u = await crearUsuarioE2E({ correo: correoUnico("mfa-salir"), nombre: "Ejecutivo E2E Sale", rol: "EJECUTIVO", sinFactor: true });
    await soloContrasena(page, u.correo, u.contrasena);
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/acceso$/);
    await page.goto("/acceso/segundo-factor");
    await expect(page).toHaveURL(/\/acceso$/);
  });
});
