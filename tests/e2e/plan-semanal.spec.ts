import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Plan semanal y proyección, básico/visual (1/12/2026): prueba mínima con la
// sesión del usuario principal e2e, sobre el ejemplo SINTÉTICO del repositorio
// (seed/ejemplos/plan-semanal-sintetico.xlsx). Capturas solo con `npm run capturas`,
// FUERA del repositorio (CAPTURAS_DIR, por omisión C:\dev\informes).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DIR = process.env.CAPTURAS_DIR ?? path.join("C:", "dev", "informes", "capturas-plan-semanal");

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test("el Plan semanal muestra el aviso de ejemplo, la meta mensual, lo captado del mes, el avance con su fórmula, la proyección y el plan; sin violaciones de axe (1280 y 390)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/plan-semanal");

  await expect(page.getByRole("heading", { level: 1, name: "Plan semanal y proyección" })).toBeVisible();
  await expect(page.getByText("Datos de ejemplo (sintéticos)")).toBeVisible();
  // La meta es MENSUAL (Félix, 2/12/2026): no hay meta semanal en ningún lado.
  await expect(page.getByText("Meta mensual de captación")).toBeVisible();
  await expect(page.getByText("Captado en el mes")).toBeVisible();
  await expect(page.getByText("$1,000,000.00").first()).toBeVisible();
  await expect(page.getByText(/Fórmula: captado del mes ÷ meta mensual × 100 = \$650,000\.00 ÷ \$1,000,000\.00 × 100 = 65\.00%/)).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Avance hacia la meta mensual" })).toHaveAttribute("aria-valuenow", "65");
  await expect(page.getByText(/meta semanal/i)).toHaveCount(0);
  for (const titulo of ["Avance del mes", "Captado por día", "Proyección semanal", "Plan de lunes a viernes"]) {
    await expect(page.getByRole("heading", { level: 2, name: titulo })).toBeVisible();
  }
  await expect(page.getByText(/CLABE/i)).toHaveCount(0);
  await sinViolaciones(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { level: 1, name: "Plan semanal y proyección" })).toBeVisible();
  await sinViolaciones(page);
});

test.describe("capturas de /plan-semanal @capturas", () => {
  for (const ancho of [390, 1280]) {
    test(`plan semanal a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await page.goto("/plan-semanal");
      await page.getByRole("heading", { level: 1, name: "Plan semanal y proyección" }).waitFor();
      await page.screenshot({ path: path.join(DIR, `plan-semanal-${ancho}.png`), fullPage: true });
    });
  }
});
