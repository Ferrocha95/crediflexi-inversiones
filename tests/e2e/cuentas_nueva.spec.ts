import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { correoUnico, crearUsuarioE2E, entrar, idUsuarioE2E, SUCURSAL_E2E, type UsuarioE2E } from "./usuarios";

// Prueba de oro del alta por invitación /cuentas/nueva (R6b, sub-paso 2). Rojo
// primero: la página todavía no existe. Diseño aprobado por Fernando el
// 30/11/2026 (informes/paso71-r6b-diseno.md §5 + decisiones):
//   Formulario sobre darDeAltaCuenta: Nombre · Correo · Rol (Ejecutivo/Gerente/
//   Externo) · Sucursal (de sucursales_para_alta) · Jefe/Patrocinador (candidatos
//   filtrados por organización y rol; el patrocinador aparece y se exige SOLO para
//   Externo, N4). Sin nivel (va en R6c). Tras el alta: se queda con el desglose y
//   un «Dar de alta otra». La ven solo Director y Sistemas; a los demás la ruta
//   los rechaza. Accesibilidad (axe, WCAG 2.2 AA) a 390 y 1280 px.
//
// El camino feliz es un alta de EXTERNO: no exige el dominio interno (que el
// setup e2e no configura) y ejercita el selector de patrocinador, la conducta
// distintiva del formulario. El correo es @e2e.test, así que el teardown lo
// limpia. Mailpit y la aparición como pendiente se cubren en el sub-paso 4.

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const sufijo = `${Date.now()}.${Math.floor(Math.random() * 1e6)}`;

let director: UsuarioE2E;
let noAdmin: UsuarioE2E;
const patrocinadorNombre = `Patrocinador R6b ${sufijo}`;
const nuevo = { nombre: `Externa R6b ${sufijo}`, correo: correoUnico("ext.r6b") };

test.beforeAll(async () => {
  director = await crearUsuarioE2E({ correo: correoUnico("dir.r6b"), nombre: `Dir R6b ${sufijo}`, rol: "DIRECTOR_REGIONAL" });
  // Un interno activo de la misma organización: candidato válido a patrocinador de un externo.
  await crearUsuarioE2E({ correo: correoUnico("pat.r6b"), nombre: patrocinadorNombre, rol: "EJECUTIVO", jefeId: director.usuarioId });
  // Un ejecutivo sin bandera: no administra, la ruta debe rechazarlo.
  noAdmin = await crearUsuarioE2E({ correo: correoUnico("eje.r6b"), nombre: `Eje R6b ${sufijo}`, rol: "EJECUTIVO", jefeId: director.usuarioId });
});

test("un Director da de alta a un externo por invitación y ve el desglose; axe a 1280 y 390", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, director.correo, director.contrasena);
  await page.goto("/cuentas/nueva");

  await expect(page.getByRole("heading", { level: 1, name: "Nueva cuenta" })).toBeVisible();

  await page.getByLabel("Nombre").fill(nuevo.nombre);
  await page.getByLabel("Correo").fill(nuevo.correo);

  // El patrocinador aparece SOLO cuando el rol es Externo (N4).
  await page.getByLabel("Rol").selectOption({ label: "Ejecutivo" });
  await expect(page.getByLabel("Patrocinador")).toHaveCount(0);
  await page.getByLabel("Rol").selectOption({ label: "Externo" });
  await expect(page.getByLabel("Patrocinador")).toBeVisible();

  await page.getByLabel("Sucursal").selectOption({ label: SUCURSAL_E2E });
  await page.getByLabel("Patrocinador").selectOption({ label: patrocinadorNombre });

  await sinViolaciones(page);

  await page.getByRole("button", { name: "Dar de alta" }).click();

  // Desglose del resultado: a quién se invitó, con qué rol y sucursal, y que el correo salió.
  const desglose = page.getByRole("status");
  await expect(desglose).toContainText(nuevo.nombre);
  await expect(desglose).toContainText(nuevo.correo);
  await expect(desglose).toContainText("Externo");
  await expect(desglose).toContainText(SUCURSAL_E2E);
  await expect(desglose).toContainText(/Se envió la invitación/i);
  // D8: se queda en la página con «Dar de alta otra».
  await expect(page.getByRole("button", { name: "Dar de alta otra" })).toBeVisible();

  // El alta realmente ocurrió: la cuenta quedó registrada (invitar + registrar_cuenta).
  await expect.poll(async () => await idUsuarioE2E(nuevo.correo), { timeout: 15_000 }).not.toBeNull();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("status")).toContainText(nuevo.nombre);
  await sinViolaciones(page);
});

test("quien no es Director ni Sistemas no entra a /cuentas/nueva (guardia de ruta)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, noAdmin.correo, noAdmin.contrasena);
  await page.goto("/cuentas/nueva");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Nueva cuenta" })).toHaveCount(0);
});
