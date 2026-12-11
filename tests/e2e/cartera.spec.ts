import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { correoUnico, crearUsuarioE2E, entrar, type UsuarioE2E } from "./usuarios";

// Cartera con datos de la plataforma (commit 6, decisión del 10/12/2026): solo
// la ven el Director Regional y el Gerente (la bandera Sistemas no cuenta). En pruebas la fuente es
// SINTÉTICA (nunca se conecta a la plataforma). Las capturas solo corren con
// `npm run capturas` y se guardan FUERA del repositorio (CAPTURAS_DIR, por
// omisión C:\dev\informes).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DIR = process.env.CAPTURAS_DIR ?? path.join("C:", "dev", "informes", "capturas-cartera");

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test.describe("sin permiso: la usuaria principal (EJECUTIVO)", () => {
  for (const ruta of ["/cartera", "/cartera/eventos"]) {
    test(`${ruta} responde «Sin permiso» y no muestra datos`, async ({ page }) => {
      await page.goto(ruta);
      await expect(page.getByRole("alert").filter({ hasText: "Sin permiso" })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      await expect(page.getByText(/Datos de la plataforma al/)).toHaveCount(0);
      await expect(page.getByText(/Inversionista Sintético/)).toHaveCount(0);
    });
  }
});

test.describe("Director y Gerente ven la cartera de la plataforma", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.describe.configure({ mode: "serial" });

  let director: UsuarioE2E;

  test.beforeAll(async () => {
    director = await crearUsuarioE2E({ correo: correoUnico("dir.cartera"), nombre: `Dir Cartera ${Date.now()}`, rol: "DIRECTOR_REGIONAL" });
  });

  test("aviso del corte, datos sintéticos, por vencer y vencidas aparte, montos con su etiqueta; sin violaciones de axe (1280 y 390)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, director.correo, director.contrasena);
    await page.goto("/cartera");

    await expect(page.getByRole("heading", { level: 1, name: "Cartera" })).toBeVisible();
    await expect(page.getByText(/^Datos de la plataforma al \d{2}\/\d{2}\/\d{4}\.$/)).toBeVisible();
    await expect(page.getByText(/Datos sintéticos de desarrollo/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Por vencer" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Vencidas" })).toBeVisible();

    const tabla = page.getByRole("table", { name: "Inversiones por vencer" });
    for (const col of ["Clave", "Inversionista", "Monto de apertura", "Saldo al corte", "Vencimiento", "Días para vencer"]) {
      await expect(tabla.getByRole("columnheader", { name: col })).toBeVisible();
    }
    await expect(page.getByRole("table", { name: "Inversiones vencidas" })).toBeVisible();
    await expect(page.getByText(/CLABE/i)).toHaveCount(0);
    await sinViolaciones(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("heading", { level: 1, name: "Cartera" })).toBeVisible();
    await sinViolaciones(page);
  });

  test("aperturas y vencimientos del periodo, con el aviso del corte; sin violaciones de axe", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, director.correo, director.contrasena);
    await page.goto("/cartera");
    await page.getByRole("link", { name: "Ver aperturas y vencimientos" }).click();
    await expect(page).toHaveURL(/\/cartera\/eventos$/);

    await expect(page.getByRole("heading", { level: 1, name: "Aperturas y vencimientos" })).toBeVisible();
    await expect(page.getByText(/^Datos de la plataforma al \d{2}\/\d{2}\/\d{4}\.$/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Aperturas" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Vencimientos" })).toBeVisible();
    const tabla = page.getByRole("table", { name: "Vencimientos del periodo" });
    for (const col of ["Monto del evento", "Monto de apertura"]) {
      await expect(tabla.getByRole("columnheader", { name: col })).toBeVisible();
    }
    await sinViolaciones(page);
  });

  test("un Gerente también ve la cartera y los eventos de la plataforma", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("ger.cartera"), nombre: `Ger Cartera ${Date.now()}`, rol: "GERENTE" });
    await entrar(page, gerente.correo, gerente.contrasena);
    for (const [ruta, titulo] of [["/cartera", "Cartera"], ["/cartera/eventos", "Aperturas y vencimientos"]] as const) {
      await page.goto(ruta);
      await expect(page.getByRole("heading", { level: 1, name: titulo })).toBeVisible();
      await expect(page.getByText(/^Datos de la plataforma al \d{2}\/\d{2}\/\d{4}\.$/)).toBeVisible();
      await expect(page.getByText(/Datos sintéticos de desarrollo/)).toBeVisible();
      await expect(page.getByText("Sin permiso")).toHaveCount(0);
    }
    await expect(page.getByRole("navigation", { name: "Navegación principal" }).first().getByRole("link", { name: "Cartera" })).toHaveAttribute("href", "/cartera");
  });

  test.describe("capturas de /cartera @capturas", () => {
    for (const ancho of [390, 1280]) {
      test(`cartera a ${ancho} px`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
        await entrar(page, director.correo, director.contrasena);
        await page.goto("/cartera");
        await page.getByRole("heading", { level: 1, name: "Cartera" }).waitFor();
        await page.screenshot({ path: path.join(DIR, `cartera-${ancho}.png`), fullPage: true });
      });
    }
  });
});
