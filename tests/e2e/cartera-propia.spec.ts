import { expect, test, type Page } from "@playwright/test";
import { TEXTOS_CLIENTES as T } from "../../src/aplicacion/carteraPropia/textos";
import { correoUnico, crearClienteCarteraE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Cartera propia (rebanada 7, tramo 6; C:\dev\informes\cartera_propia_tramo6_plan.md
// §2.4). Esta primera parte, E-6 a E-8, es la de los SUPERIORES: el gerente y el
// director leen la cartera de su cadena en solo lectura, y un ?ejecutivo= fuera
// de la cadena se rechaza. Los clientes los prepara la llave de servicio
// (crearClienteCarteraE2E) y la pantalla los lee con la sesión del usuario.
// Solo en la base separada (55421). Todo sintético (@e2e.test).

test.use({ storageState: { cookies: [], origins: [] } });

const VENCE = "2027-06-30";

/** Entra a /clientes, elige `ejecutivoId` en el selector «Ejecutivo» y abre su cartera. */
async function verCarteraDe(page: Page, ejecutivoId: string) {
  await page.goto("/clientes");
  await expect(page.getByText(T.eligeEjecutivo).first()).toBeVisible();
  await page.getByLabel(T.ejecutivo).selectOption(ejecutivoId);
  await page.getByRole("button", { name: T.verCartera }).click();
  await expect(page).toHaveURL(new RegExp(`/clientes\\?ejecutivo=${ejecutivoId}`));
}

/** La cartera y la ficha se ven en solo lectura: sin crear, editar, agregar ni archivar. */
async function soloLectura(page: Page, nombreCliente: string) {
  await expect(page.getByText(T.soloLectura)).toBeVisible();
  await expect(page.getByRole("link", { name: T.nuevoCliente })).toHaveCount(0);
  await page.getByRole("link", { name: nombreCliente }).click();
  await expect(page.getByRole("heading", { name: nombreCliente })).toBeVisible();
  await expect(page.getByText(T.soloLectura)).toBeVisible();
  await expect(page.getByRole("link", { name: T.editar })).toHaveCount(0);
  await expect(page.getByRole("link", { name: T.agregarInversion })).toHaveCount(0);
  await expect(page.getByRole("button", { name: T.archivar })).toHaveCount(0);
}

test.describe("cartera propia: el superior lee su cadena en solo lectura", () => {
  test("E-6: el GERENTE elige a su ejecutivo y ve su cartera y la ficha en solo lectura", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("cartera-gerente"), nombre: "Gerente E2E Cartera", rol: "GERENTE" });
    const ejecutivo = await crearUsuarioE2E({
      correo: correoUnico("cartera-ejecutivo"),
      nombre: "Ejecutiva E2E Cartera",
      rol: "EJECUTIVO",
      jefeId: gerente.usuarioId,
    });
    const nombre = "Cliente Sintético E2E Gerente";
    await crearClienteCarteraE2E({ ejecutivoId: ejecutivo.usuarioId, nombre, telefono: "5500000701", monto: "25000.00", fechaVencimiento: VENCE });

    await entrar(page, gerente.correo, gerente.contrasena);
    await verCarteraDe(page, ejecutivo.usuarioId);
    await expect(page.getByRole("link", { name: nombre })).toBeVisible();
    await soloLectura(page, nombre);
  });

  test("E-7: el DIRECTOR_REGIONAL ve la cartera de un ejecutivo de su cadena (por su gerente) en solo lectura", async ({ page }) => {
    const director = await crearUsuarioE2E({ correo: correoUnico("cartera-director"), nombre: "Directora E2E Cartera", rol: "DIRECTOR_REGIONAL" });
    const gerente = await crearUsuarioE2E({
      correo: correoUnico("cartera-gerente-d"),
      nombre: "Gerente E2E Cartera D",
      rol: "GERENTE",
      jefeId: director.usuarioId,
    });
    const ejecutivo = await crearUsuarioE2E({
      correo: correoUnico("cartera-ejecutivo-d"),
      nombre: "Ejecutivo E2E Cartera D",
      rol: "EJECUTIVO",
      jefeId: gerente.usuarioId,
    });
    const nombre = "Cliente Sintético E2E Director";
    await crearClienteCarteraE2E({ ejecutivoId: ejecutivo.usuarioId, nombre, telefono: "5500000702", monto: "30000.00", fechaVencimiento: VENCE });

    await entrar(page, director.correo, director.contrasena);
    await verCarteraDe(page, ejecutivo.usuarioId);
    await expect(page.getByRole("link", { name: nombre })).toBeVisible();
    await soloLectura(page, nombre);
  });

  test("E-8: un ?ejecutivo= fuera de la cadena se rechaza y no muestra ningún cliente", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("cartera-gerente-f"), nombre: "Gerente E2E Cartera F", rol: "GERENTE" });
    const fuera = await crearUsuarioE2E({ correo: correoUnico("cartera-fuera"), nombre: "Ejecutivo E2E Fuera", rol: "EJECUTIVO" });
    const nombre = "Cliente Sintético E2E Fuera";
    await crearClienteCarteraE2E({ ejecutivoId: fuera.usuarioId, nombre, telefono: "5500000703", monto: "1000.00", fechaVencimiento: VENCE });

    await entrar(page, gerente.correo, gerente.contrasena);
    await page.goto(`/clientes?ejecutivo=${fuera.usuarioId}`);
    await expect(page.getByText(T.sinPermisoEjecutivo)).toBeVisible();
    await expect(page.getByText(nombre)).toHaveCount(0);
  });
});
