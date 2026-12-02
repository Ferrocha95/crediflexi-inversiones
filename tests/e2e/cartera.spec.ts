import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Cartera básica/visual (1/12/2026): prueba mínima con la sesión del usuario
// principal e2e. Lee el ejemplo SINTÉTICO del repositorio (seed/ejemplos/
// cartera-sintetica.xlsx). Las capturas solo corren con `npm run capturas`
// y se guardan FUERA del repositorio (CAPTURAS_DIR, por omisión C:\dev\informes).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DIR = process.env.CAPTURAS_DIR ?? path.join("C:", "dev", "informes", "capturas-cartera");

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test("la Cartera muestra el aviso de datos de ejemplo, los grupos por vencimiento y la tabla; sin violaciones de axe (1280 y 390)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/cartera");

  await expect(page.getByRole("heading", { level: 1, name: "Cartera" })).toBeVisible();
  await expect(page.getByText("Datos de ejemplo (sintéticos)")).toBeVisible();
  await expect(page.getByText("Cartera por vencer")).toBeVisible();
  for (const grupo of ["Vencidas", "0 a 30 días", "31 a 60 días", "61 a 90 días", "Más de 90 días"]) {
    await expect(page.getByRole("heading", { level: 2, name: new RegExp(`^${grupo}`) })).toBeVisible();
  }
  const tabla = page.getByRole("table", { name: "Inversiones: 0 a 30 días" });
  for (const col of ["Inversión", "Cliente", "Monto", "Vencimiento", "Días para vencer"]) {
    await expect(tabla.getByRole("columnheader", { name: col })).toBeVisible();
  }
  // Sin datos bancarios en pantalla.
  await expect(page.getByText(/CLABE/i)).toHaveCount(0);
  await sinViolaciones(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { level: 1, name: "Cartera" })).toBeVisible();
  await sinViolaciones(page);
});

test.describe("capturas de /cartera @capturas", () => {
  for (const ancho of [390, 1280]) {
    test(`cartera a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await page.goto("/cartera");
      await page.getByRole("heading", { level: 1, name: "Cartera" }).waitFor();
      await page.screenshot({ path: path.join(DIR, `cartera-${ancho}.png`), fullPage: true });
    });
  }
});
