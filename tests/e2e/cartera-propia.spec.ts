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

/**
 * Entra a /clientes, elige `ejecutivoId` en el selector «Ejecutivo», abre su
 * cartera y espera a que cargue con `nombreCliente`. El aviso de elegir se busca
 * en el párrafo: el mismo texto es también la opción deshabilitada del select,
 * que para Playwright siempre está oculta.
 */
async function verCarteraDe(page: Page, ejecutivoId: string, nombreCliente: string) {
  await page.goto("/clientes");
  await expect(page.locator("p", { hasText: T.eligeEjecutivo })).toBeVisible();
  await page.getByLabel(T.ejecutivo).selectOption(ejecutivoId);
  await page.getByRole("button", { name: T.verCartera }).click();
  await expect(page).toHaveURL(new RegExp(`/clientes\\?ejecutivo=${ejecutivoId}`));
  await expect(page.getByRole("link", { name: nombreCliente })).toBeVisible();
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
    await verCarteraDe(page, ejecutivo.usuarioId, nombre);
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
    await verCarteraDe(page, ejecutivo.usuarioId, nombre);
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
    // Positiva: el rechazo se ve como aviso de error (role="alert"), no solo la falta de clientes.
    await expect(page.getByRole("alert").filter({ hasText: T.sinPermisoEjecutivo })).toBeVisible();
    await expect(page.getByText(T.soloLectura)).toHaveCount(0);
    await expect(page.getByText(nombre)).toHaveCount(0);
  });
});

// Tramo 5b, E-11 (C:\dev\informes\cartera_propia_tramo5b_plan.md §3): la tarjeta
// de vencimientos de Inicio. El ejecutivo ve los suyos dentro del primer corte
// del parámetro (30 días con la semilla), con nombre, monto, fecha y enlace a la
// ficha, y no los de otro ejecutivo; el gerente ve los de su cadena con el nombre
// del ejecutivo. Las fechas son relativas a hoy en la Ciudad de México. Escrita
// el 21/12/2026, sin correr: solo en la base separada (55421).

/** Hoy en la Ciudad de México más `dias`, en AAAA-MM-DD. */
function enDias(dias: number): string {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  const f = new Date(`${hoy}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dias);
  return f.toISOString().slice(0, 10);
}

/** AAAA-MM-DD a DD/MM/AAAA, como lo muestra la tarjeta. */
const comoFecha = (iso: string) => iso.split("-").reverse().join("/");

const tarjetaVencimientos = (page: Page) => page.getByRole("region", { name: /^Vencimientos/ });

test.describe("cartera propia: vencimientos en Inicio (E-11)", () => {
  test("E-11a: el EJECUTIVO ve su cliente que vence en 10 días, con monto, fecha y enlace a la ficha; no el de 40 días ni el de otro ejecutivo", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("venc-gerente-a"), nombre: "Gerente E2E Vencimientos A", rol: "GERENTE", sinFactor: true });
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("venc-ejecutivo"), nombre: "Ejecutiva E2E Vencimientos", rol: "EJECUTIVO", jefeId: gerente.usuarioId });
    const otro = await crearUsuarioE2E({ correo: correoUnico("venc-otro"), nombre: "Ejecutivo E2E Vencimientos Otro", rol: "EJECUTIVO", jefeId: gerente.usuarioId, sinFactor: true });
    const vence = enDias(10);
    const cercano = await crearClienteCarteraE2E({ ejecutivoId: ejecutivo.usuarioId, nombre: "Cliente Sintético Vence Pronto", telefono: "5500000711", monto: "25000.00", fechaVencimiento: vence });
    await crearClienteCarteraE2E({ ejecutivoId: ejecutivo.usuarioId, nombre: "Cliente Sintético Vence Lejos", telefono: "5500000712", monto: "40000.00", fechaVencimiento: enDias(40) });
    await crearClienteCarteraE2E({ ejecutivoId: otro.usuarioId, nombre: "Cliente Sintético De Otro", telefono: "5500000713", monto: "15000.00", fechaVencimiento: vence });

    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.goto("/");

    const tarjeta = tarjetaVencimientos(page);
    await expect(tarjeta.getByRole("heading")).toHaveText(/^Vencimientos de los próximos \d+ días$/);
    await expect(tarjeta).not.toContainText("Próximamente");
    await expect(tarjeta).toContainText("Cliente Sintético Vence Pronto");
    await expect(tarjeta).toContainText("$25,000.00");
    await expect(tarjeta).toContainText(comoFecha(vence));
    await expect(tarjeta).not.toContainText("Cliente Sintético Vence Lejos");
    await expect(tarjeta).not.toContainText("Cliente Sintético De Otro");
    // El ejecutivo ve sus propios clientes: sin nombre de ejecutivo en la fila.
    await expect(tarjeta).not.toContainText("Ejecutiva E2E Vencimientos");

    await tarjeta.getByRole("link", { name: "Cliente Sintético Vence Pronto" }).click();
    await expect(page).toHaveURL(new RegExp(`/clientes/${cercano}$`));
    await expect(page.getByRole("heading", { name: "Cliente Sintético Vence Pronto" })).toBeVisible();
  });

  test("E-11b: el GERENTE ve los vencimientos de su cadena con el nombre del ejecutivo, y no los de un ejecutivo de otro gerente", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("venc-gerente-b"), nombre: "Gerente E2E Vencimientos B", rol: "GERENTE" });
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("venc-cadena"), nombre: "Ejecutivo E2E Vencimientos Cadena", rol: "EJECUTIVO", jefeId: gerente.usuarioId, sinFactor: true });
    const otroGerente = await crearUsuarioE2E({ correo: correoUnico("venc-gerente-c"), nombre: "Gerente E2E Vencimientos C", rol: "GERENTE", sinFactor: true });
    const fuera = await crearUsuarioE2E({ correo: correoUnico("venc-fuera"), nombre: "Ejecutivo E2E Vencimientos Fuera", rol: "EJECUTIVO", jefeId: otroGerente.usuarioId, sinFactor: true });
    const vence = enDias(10);
    await crearClienteCarteraE2E({ ejecutivoId: ejecutivo.usuarioId, nombre: "Cliente Sintético De La Cadena", telefono: "5500000721", monto: "30000.00", fechaVencimiento: vence });
    await crearClienteCarteraE2E({ ejecutivoId: fuera.usuarioId, nombre: "Cliente Sintético Fuera De Cadena", telefono: "5500000722", monto: "12000.00", fechaVencimiento: vence });

    await entrar(page, gerente.correo, gerente.contrasena);
    await page.goto("/");

    const tarjeta = tarjetaVencimientos(page);
    await expect(tarjeta).not.toContainText("Próximamente");
    await expect(tarjeta).toContainText("Cliente Sintético De La Cadena");
    await expect(tarjeta).toContainText("Ejecutivo E2E Vencimientos Cadena");
    await expect(tarjeta).toContainText("$30,000.00");
    await expect(tarjeta).toContainText(comoFecha(vence));
    await expect(tarjeta).not.toContainText("Cliente Sintético Fuera De Cadena");
    await expect(tarjeta).not.toContainText("Ejecutivo E2E Vencimientos Fuera");
  });
});
