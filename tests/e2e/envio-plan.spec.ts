import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { MENSAJES_ENVIO_PLAN, nombreArchivoPlanYProyeccion } from "../../src/aplicacion/envio/planYProyeccion";
import { sumarDias } from "../../src/aplicacion/pipeline/semana";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Rebanada 3, «Exportar plan y proyección y habilitarlo en el Envío del viernes»
// (plan C:\dev\informes\rebanada3_plan_envio.md). El ejecutivo dueño capta su
// plan y su proyección de la semana del plan, los envía desde el Envío del
// viernes con confirmación (un solo botón) y descarga el Excel. Un plan sin
// bloques no se puede enviar. Cada prueba crea su propio usuario (@e2e.test) y
// sus prospectos sintéticos.

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

/** Celda del plan con ¿DÓNDE? y QUÉ de las listas de la semilla. */
async function llenarBloque(page: Page, celda: string, donde: string, que: string) {
  const seccion = page.locator("section#plan");
  await seccion.getByRole("combobox", { name: `${celda}, ¿dónde?`, exact: true }).selectOption(donde);
  await seccion.getByRole("combobox", { name: `${celda}, qué`, exact: true }).selectOption(que);
  await expect(seccion.getByText(`${celda}: guardado.`)).toBeVisible();
}

/** Fila de la proyección: inversionista del pipeline, fecha de la semana del plan, % de 10 en 10. */
async function agregarFila(page: Page, inversionista: string, fecha: string, cantidad: string, cierre: string) {
  const seccion = page.locator("section#proyeccion");
  await seccion.getByLabel("Inversionista").selectOption({ label: inversionista });
  await seccion.getByLabel("Fecha").fill(fecha);
  await seccion.getByLabel("Cantidad").fill(cantidad);
  await seccion.getByLabel("% de cierre").selectOption({ label: cierre });
  await seccion.getByRole("button", { name: "Agregar a la proyección" }).click();
  await expect(seccion.getByRole("cell", { name: inversionista, exact: true })).toBeVisible();
}

/** El renglón «Plan y proyección semanal» dentro de la tarjeta «Archivos». */
function renglonPlan(page: Page): Locator {
  return page
    .getByRole("region", { name: "Archivos" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: "Plan y proyección semanal", exact: true }) });
}

test.describe("envío del plan y la proyección", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("el ejecutivo capta plan y proyección, los envía con confirmación, la tarjeta pasa a Listo y descarga el Excel", async ({ page }) => {
    // Sesión, captura, envío, axe y descarga.
    test.setTimeout(90_000);
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("ej.envplan"), nombre: `Ej Envio Plan ${Date.now()}`, rol: "EJECUTIVO" });
    const inversionista = `Prospecto Sintético Envío Plan ${Date.now()}`;
    await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre: inversionista, contacto: "5512340101", estatus: "INTERESADO" });
    const semana = semanaDelPlan(new Date());
    const archivo = nombreArchivoPlanYProyeccion(semana);

    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.setViewportSize({ width: 1280, height: 900 });

    // a. Un bloque del plan con ¿DÓNDE? y QUÉ de la semilla.
    await page.goto("/plan-semanal#plan");
    await llenarBloque(page, "Lunes 9:00", "SUCURSAL", "LLAMADAS");

    // b. Una fila de proyección.
    await page.goto("/plan-semanal#proyeccion");
    await agregarFila(page, inversionista, sumarDias(semana.lunes, 1), "25000", "40%");

    // c. En el Envío del viernes: nombre del archivo y Pendiente / falta enviar.
    await page.goto("/pipeline/envio");
    const renglon = renglonPlan(page);
    await expect(renglon).toContainText(archivo);
    await expect(renglon).toContainText("Pendiente");
    await expect(renglon).toContainText("Plan: versión 1, borrador, 1 bloque.");
    await expect(renglon).toContainText("Proyección: versión 1, borrador, 1 fila.");
    await expect(renglon.getByRole("button", { name: "Descargar plan y proyección", exact: true })).toBeDisabled();
    await sinViolaciones(page);

    // d. Enviar con confirmación: la tarjeta pasa a Listo.
    await renglon.getByRole("button", { name: "Enviar plan y proyección", exact: true }).click();
    const confirmacion = renglon.getByRole("alertdialog");
    await expect(confirmacion).toContainText("Una versión enviada ya no se puede cambiar");
    await confirmacion.getByRole("button", { name: "Sí, enviar", exact: true }).click();
    await expect(renglon).toContainText("Listo");
    await expect(renglon).not.toContainText("Pendiente");
    await expect(renglon).toContainText("Plan: versión 1, enviada, 1 bloque.");
    await expect(renglon).toContainText("Proyección: versión 1, enviada, 1 fila.");
    await expect(renglon.getByRole("button", { name: "Enviar plan y proyección", exact: true })).toHaveCount(0);

    // e. El botón de descarga queda activo y /plan-semanal/excel responde con el archivo.
    const descargar = renglon.getByRole("button", { name: "Descargar plan y proyección", exact: true });
    await expect(descargar).toBeEnabled();
    const descarga = page.waitForEvent("download");
    await descargar.click();
    expect((await descarga).suggestedFilename()).toBe(archivo);

    const r = await page.request.get("/plan-semanal/excel");
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toBe(XLSX);
    expect(r.headers()["content-disposition"]).toBe(`attachment; filename="${archivo}"`);
    expect((await r.body()).subarray(0, 2).toString()).toBe("PK");
    await sinViolaciones(page);
  });

  test("un plan sin bloques no aparece como enviable y la descarga responde que falta enviar", async ({ page }) => {
    test.setTimeout(90_000);
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("ej.envvacio"), nombre: `Ej Envio Vacio ${Date.now()}`, rol: "EJECUTIVO" });
    const inversionista = `Prospecto Sintético Plan Vacío ${Date.now()}`;
    await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre: inversionista, contacto: "5512340102", estatus: "INTERMITENTE" });
    const semana = semanaDelPlan(new Date());

    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.setViewportSize({ width: 1280, height: 900 });

    // La versión del plan existe, pero sin bloques: se llena una celda y se libera.
    await page.goto("/plan-semanal#plan");
    await llenarBloque(page, "Lunes 9:00", "CAMPO", "CARTA INVITACION");
    const seccion = page.locator("section#plan");
    await seccion.getByRole("combobox", { name: "Lunes 9:00, ¿dónde?", exact: true }).selectOption("");
    await seccion.getByRole("combobox", { name: "Lunes 9:00, qué", exact: true }).selectOption("");
    await expect(seccion.getByText("Lunes 9:00: bloque libre.")).toBeVisible();

    // La proyección sí tiene una fila: lo único que falta es el bloque.
    await page.goto("/plan-semanal#proyeccion");
    await agregarFila(page, inversionista, semana.lunes, "1000", "10%");

    await page.goto("/pipeline/envio");
    const renglon = renglonPlan(page);
    await expect(renglon).toContainText("Plan: versión 1, borrador, 0 bloques.");
    await expect(renglon).toContainText(MENSAJES_ENVIO_PLAN.planVacio);
    const enviar = renglon.getByRole("button", { name: "Enviar plan y proyección", exact: true });
    // No se muestra; si algún día se muestra, debe quedar deshabilitado.
    if ((await enviar.count()) > 0) await expect(enviar).toBeDisabled();
    else await expect(enviar).toHaveCount(0);
    await expect(renglon.getByRole("button", { name: "Descargar plan y proyección", exact: true })).toBeDisabled();

    const r = await page.request.get("/plan-semanal/excel");
    expect(r.status()).toBe(409);
    expect(((await r.json()) as { error: string }).error).toBe(MENSAJES_ENVIO_PLAN.faltaEnviar);
  });
});
