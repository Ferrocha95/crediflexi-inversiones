import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { correoUnico, crearUsuarioE2E, desactivarUsuario, entrar, marcarSistemasE2E, SUCURSAL_E2E, type UsuarioE2E } from "./usuarios";

// Prueba de oro de la lista /cuentas (R6a). Rojo primero: la página todavía no
// existe. Diseño aprobado por Fernando el 30/11/2026
// (informes/paso71-r6a-lista-diseno.md):
//   Columnas: Nombre · Rol · Sucursal · Nivel · Estado (Activo/Inactivo) · chip
//             «Sistemas» cuando la bandera es true. Sin correo (vive en Auth).
//   Filtros:  Rol · Estado · búsqueda de texto sobre nombre y sucursal; en cliente.
//   La ven solo un Director Regional y quien tiene la bandera Sistemas; a los demás
//   la ruta los rechaza (no solo el menú).
// Accesibilidad (axe, WCAG 2.2 AA) a 390 y 1280 px, con un Director y con Sistemas.

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const sufijo = `${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
const N = {
  director: `Dir R6a ${sufijo}`,
  gerente: `Ger R6a ${sufijo}`,
  ejeActivo: `EjeAct R6a ${sufijo}`,
  ejeInactivo: `EjeIna R6a ${sufijo}`,
  sistemas: `Sis R6a ${sufijo}`,
};

let director: UsuarioE2E;
let sistemas: UsuarioE2E;
let ejeActivo: UsuarioE2E;

test.beforeAll(async () => {
  // Tope de ESTE hook (no de las pruebas): crea 5 usuarios con segundo factor y,
  // con la suite completa en paralelo, pasa de 60 s. Preexistente: falló igual
  // sobre 74286b0, antes de R6b sub-paso 3 (PENDIENTES_TECNICOS.md (ppppppp)).
  test.setTimeout(180_000);
  director = await crearUsuarioE2E({ correo: correoUnico("dir.r6a"), nombre: N.director, rol: "DIRECTOR_REGIONAL" });
  const gerente = await crearUsuarioE2E({ correo: correoUnico("ger.r6a"), nombre: N.gerente, rol: "GERENTE", jefeId: director.usuarioId });
  ejeActivo = await crearUsuarioE2E({ correo: correoUnico("eje.r6a"), nombre: N.ejeActivo, rol: "EJECUTIVO", jefeId: gerente.usuarioId });
  const ejeInactivo = await crearUsuarioE2E({ correo: correoUnico("ina.r6a"), nombre: N.ejeInactivo, rol: "EJECUTIVO", jefeId: gerente.usuarioId });
  await desactivarUsuario(ejeInactivo.usuarioId);
  // Un Ejecutivo con la bandera Sistemas: entra a /cuentas y, en la lista, lleva el chip.
  sistemas = await crearUsuarioE2E({ correo: correoUnico("sis.r6a"), nombre: N.sistemas, rol: "EJECUTIVO", jefeId: gerente.usuarioId });
  await marcarSistemasE2E(sistemas.usuarioId);
});

// Desde R6b (sub-paso 3), /cuentas tiene también la tabla de «Invitaciones
// pendientes», con columnas Nombre/Rol/Sucursal: todo se busca DENTRO de la tabla
// de cuentas, por su nombre accesible (caption), sin cambiar lo que se verifica.
const tablaCuentas = (page: Page) => page.getByRole("table", { name: "Cuentas visibles para ti" });
// Una fila de la lista por su nombre (la celda/el enlace que la identifica).
const fila = (page: Page, nombre: string) => tablaCuentas(page).getByRole("row").filter({ hasText: nombre });

test("un Director ve la lista con sus columnas y filtros; sin violaciones de axe (1280 y 390)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, director.correo, director.contrasena);
  await page.goto("/cuentas");

  // Encabezado y columnas.
  await expect(page.getByRole("heading", { level: 1, name: "Cuentas" })).toBeVisible();
  for (const col of ["Nombre", "Rol", "Sucursal", "Nivel", "Estado"]) {
    await expect(tablaCuentas(page).getByRole("columnheader", { name: col })).toBeVisible();
  }

  // Una fila con sus datos: nombre (enlace al detalle), rol legible, sucursal, estado.
  await expect(page.getByRole("link", { name: N.ejeActivo })).toBeVisible();
  await expect(fila(page, N.ejeActivo)).toContainText("Ejecutivo");
  await expect(fila(page, N.ejeActivo)).toContainText(SUCURSAL_E2E);
  await expect(fila(page, N.ejeActivo)).toContainText("Activo");
  await expect(fila(page, N.ejeInactivo)).toContainText("Inactivo");
  // El chip «Sistemas» aparece en la cuenta con la bandera, no en una normal.
  await expect(fila(page, N.sistemas).getByText("Sistemas")).toBeVisible();
  await expect(fila(page, N.ejeActivo).getByText("Sistemas")).toHaveCount(0);

  // Filtro por rol.
  await page.getByLabel("Rol").selectOption({ label: "Gerente" });
  await expect(fila(page, N.gerente)).toBeVisible();
  await expect(fila(page, N.ejeActivo)).toBeHidden();
  await page.getByLabel("Rol").selectOption({ label: "Todos" });

  // Filtro por estado.
  await page.getByLabel("Estado").selectOption({ label: "Inactivos" });
  await expect(fila(page, N.ejeInactivo)).toBeVisible();
  await expect(fila(page, N.ejeActivo)).toBeHidden();
  await page.getByLabel("Estado").selectOption({ label: "Todos" });

  // Búsqueda por nombre.
  const buscar = page.getByRole("searchbox", { name: "Buscar por nombre o sucursal" });
  await buscar.fill(N.ejeActivo);
  await expect(fila(page, N.ejeActivo)).toBeVisible();
  await expect(fila(page, N.gerente)).toBeHidden();
  // Búsqueda por sucursal (el otro campo que acepta el cuadro).
  await buscar.fill(SUCURSAL_E2E);
  await expect(fila(page, N.ejeActivo)).toBeVisible();
  // Sin coincidencias: estado vacío claro.
  await buscar.fill(`zzz-nada-${sufijo}`);
  await expect(page.getByText(/No hay cuentas que coincidan/i)).toBeVisible();
  await buscar.fill("");

  await sinViolaciones(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { level: 1, name: "Cuentas" })).toBeVisible();
  await sinViolaciones(page);
});

test("alguien con la bandera Sistemas también entra y ve la lista; sin violaciones de axe (390)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, sistemas.correo, sistemas.contrasena);
  await page.goto("/cuentas");
  await expect(page.getByRole("heading", { level: 1, name: "Cuentas" })).toBeVisible();
  await expect(page.getByRole("link", { name: N.ejeActivo })).toBeVisible();
  await sinViolaciones(page);
});

test("quien no es Director ni Sistemas no entra a /cuentas (guardia de ruta, no solo el menú)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await entrar(page, ejeActivo.correo, ejeActivo.contrasena);
  await page.goto("/cuentas");
  // La ruta lo rechaza y lo manda al inicio; no ve el encabezado ni la lista.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Cuentas" })).toHaveCount(0);
});
