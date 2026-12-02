import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { correoUnico, crearUsuarioE2E, entrar, type UsuarioE2E } from "./usuarios";

// Parámetros, vista preliminar de solo lectura (1/12/2026): prueba mínima con un
// Director (quien administra). Capturas solo con `npm run capturas`, FUERA del
// repositorio (CAPTURAS_DIR, por omisión C:\dev\informes).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DIR = process.env.CAPTURAS_DIR ?? path.join("C:", "dev", "informes", "capturas-parametros");

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let director: UsuarioE2E;

test.beforeAll(async () => {
  director = await crearUsuarioE2E({ correo: correoUnico("dir.param"), nombre: `Dir Param ${Date.now()}`, rol: "DIRECTOR_REGIONAL" });
});

test("un Director ve los parámetros en solo lectura, con el aviso de vista preliminar; sin violaciones de axe (1280 y 390)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, director.correo, director.contrasena);
  await page.goto("/parametros");

  await expect(page.getByRole("heading", { level: 1, name: "Parámetros" })).toBeVisible();
  await expect(page.getByText("Vista preliminar: solo lectura, edición aún no conectada")).toBeVisible();
  for (const titulo of ["Tasas de interés", "Plazos y montos", "Metas y comisiones", "Pipeline y cartera"]) {
    await expect(page.getByRole("heading", { level: 2, name: titulo })).toBeVisible();
  }
  await expect(page.getByRole("table", { name: /Tasas En pesos/ })).toBeVisible();
  // Solo lectura: ni campos ni botones de guardar.
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Guardar/i })).toHaveCount(0);
  await sinViolaciones(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { level: 1, name: "Parámetros" })).toBeVisible();
  await sinViolaciones(page);
});

test.describe("capturas de /parametros @capturas", () => {
  for (const ancho of [390, 1280]) {
    test(`parametros a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await entrar(page, director.correo, director.contrasena);
      await page.goto("/parametros");
      await page.getByRole("heading", { level: 1, name: "Parámetros" }).waitFor();
      await page.screenshot({ path: path.join(DIR, `parametros-${ancho}.png`), fullPage: true });
    });
  }
});
