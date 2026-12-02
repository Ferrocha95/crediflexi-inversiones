import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { correoUnico, crearUsuarioE2E, entrar, invitarPendienteE2E, type UsuarioE2E } from "./usuarios";

// Prueba de oro del sub-paso 3 de R6b: invitaciones pendientes en /cuentas +
// enlace «Nueva cuenta». Rojo primero: la sección, el distintivo y el enlace aún
// no existen. Diseño aprobado (informes/paso71-r6b-diseno.md §6 + decisiones):
//   - Encabezado de /cuentas con el botón «Nueva cuenta» → /cuentas/nueva.
//   - Sección «Invitaciones pendientes» (Correo · Nombre · Rol · Sucursal ·
//     Invitada el · Reenviar). Cancelar sale a su propio sub-paso (D12).
//   - En la tabla de cuentas, distintivo «Invitación pendiente» en esa fila.
// Accesibilidad (axe, WCAG 2.2 AA) a 390 y 1280 px.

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
const pendiente = { nombre: `Pendiente R6b ${sufijo}`, correo: correoUnico("pend.r6b") };

test.beforeAll(async () => {
  director = await crearUsuarioE2E({ correo: correoUnico("dir.pend"), nombre: `Dir Pend ${sufijo}`, rol: "DIRECTOR_REGIONAL" });
  await invitarPendienteE2E(pendiente.correo, { invitadoPor: director.usuarioId, nombre: pendiente.nombre, rol: "EJECUTIVO", jefeId: director.usuarioId });
});

// La fila de la SECCIÓN de pendientes se distingue por el correo (la tabla de
// cuentas no muestra correo); la fila de la TABLA, por el nombre.
const filaPendiente = (page: Page) => page.getByRole("row").filter({ hasText: pendiente.correo });
const filaTabla = (page: Page) =>
  page.getByRole("table", { name: "Cuentas visibles para ti" }).getByRole("row").filter({ hasText: pendiente.nombre });

test("un Director ve «Nueva cuenta», la sección de pendientes y el distintivo; sin violaciones de axe (1280 y 390)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, director.correo, director.contrasena);
  await page.goto("/cuentas");

  // Enlace «Nueva cuenta» en el encabezado.
  const nueva = page.getByRole("link", { name: "Nueva cuenta" });
  await expect(nueva).toBeVisible();
  await expect(nueva).toHaveAttribute("href", "/cuentas/nueva");

  // Sección de invitaciones pendientes, con la pendiente y su botón Reenviar.
  await expect(page.getByRole("heading", { name: "Invitaciones pendientes" })).toBeVisible();
  await expect(filaPendiente(page)).toContainText(pendiente.nombre);
  await expect(filaPendiente(page).getByRole("button", { name: "Reenviar" })).toBeVisible();

  // Distintivo «Invitación pendiente» en la fila de la tabla de cuentas.
  await expect(filaTabla(page).getByText("Invitación pendiente")).toBeVisible();

  await sinViolaciones(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "Invitaciones pendientes" })).toBeVisible();
  await sinViolaciones(page);
});

test("reenviar una invitación pendiente confirma sin error", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, director.correo, director.contrasena);
  await page.goto("/cuentas");

  await filaPendiente(page).getByRole("button", { name: "Reenviar" }).click();
  await expect(page.getByRole("status").filter({ hasText: /reenvi/i })).toBeVisible();
});
