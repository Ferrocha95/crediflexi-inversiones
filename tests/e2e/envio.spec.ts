import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { readFileSync } from "node:fs";
import { MENSAJES_ENVIO_PLAN } from "../../src/aplicacion/envio/planYProyeccion";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar, type UsuarioE2E } from "./usuarios";

// Envío del viernes (/pipeline/envio) en el navegador. Cada prueba crea su
// propio usuario (@e2e.test) y sus prospectos sintéticos. Una fecha de
// seguimiento de 2025 siempre es "de otro año" (la app corre de 2026 en
// adelante), así que el aviso no depende del día en que corra la prueba.

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ storageState: { cookies: [], origins: [] } });

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

async function entrarComo(page: Page, nombre: string, rol = "EJECUTIVO"): Promise<UsuarioE2E> {
  const u = await crearUsuarioE2E({ correo: correoUnico("envio"), nombre, rol });
  await entrar(page, u.correo, u.contrasena);
  return u;
}

test.describe("Envío del viernes", () => {
  test("ejecutivo con avisos: llega desde el pipeline, ve la revisión y descarga su Excel", async ({ page }) => {
    // Sesión, axe y descarga: con la suite completa en paralelo pasó de 30 s (llegó a la descarga en 24 s). Ver (zzz).
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const u = await entrarComo(page, "Ejecutiva E2E Envío");
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Envío Viejo", contacto: "5500000701", estatus: "INTERESADO", seguimiento: "2025-01-15" });
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Envío Limpio", contacto: "5500000702", estatus: "INTERMITENTE" });

    await page.goto("/pipeline");
    await page.getByRole("link", { name: "Envío del viernes" }).click();
    await expect(page).toHaveURL(/\/pipeline\/envio$/);
    await expect(page.getByRole("heading", { level: 1, name: "Envío del viernes" })).toBeVisible();
    await expect(page.getByText(/^Viernes \d{1,2} de [a-z]+ de \d{4}$/)).toBeVisible();

    const archivos = page.getByRole("region", { name: "Archivos" });
    await expect(archivos).toContainText(/PIPELINE_[A-Z]+\.xlsx/);
    await expect(archivos).toContainText("Con avisos");
    await expect(archivos).toContainText("1 prospecto por revisar");
    await expect(archivos).toContainText("Plan y proyección semanal");
    await expect(archivos).toContainText(/PLAN Y PROYECCION SEMANAL DEL \d{2} (DE [A-Z]+ )?AL \d{2} DE [A-Z]+ DEL \d{4}\.xlsx/);
    await expect(archivos).toContainText(MENSAJES_ENVIO_PLAN.planSinCapturar);

    const revision = page.getByRole("region", { name: "Revisión antes de enviar" });
    await expect(revision).toContainText("1 prospecto tiene avisos, de 2 activos.");
    await expect(revision).toContainText("Prospecto Sintético Envío Viejo");
    await expect(revision).toContainText("La fecha de seguimiento (15/01/2025) es de otro año.");
    await expect(revision).not.toContainText("Prospecto Sintético Envío Limpio");
    await sinViolaciones(page);

    const descarga = page.waitForEvent("download");
    await archivos.getByRole("button", { name: "Descargar", exact: true }).click();
    const archivo = await descarga;
    expect(archivo.suggestedFilename()).toMatch(/^PIPELINE_[A-Z]+\.xlsx$/);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(readFileSync(await archivo.path()) as unknown as ArrayBuffer);
    expect(libro.getWorksheet("PROSPECTOS SUCURSAL")!.getCell("C2").value).toBe("EJECUTIVA E2E ENVÍO");
  });

  test("ejecutivo sin avisos: el pipeline queda Listo", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const u = await entrarComo(page, "Ejecutivo E2E Envío Listo");
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Envío Sin Fecha", contacto: "5500000703", estatus: "INTERESADO" });
    await page.goto("/pipeline/envio");
    await expect(page.getByRole("region", { name: "Archivos" })).toContainText("Listo");
    await expect(page.getByRole("region", { name: "Revisión antes de enviar" })).toContainText("Sin avisos en el prospecto activo.");
  });

  test("un superior elige a un ejecutivo de su equipo antes de revisar y descargar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const gerente = await entrarComo(page, "Gerente E2E Envío", "GERENTE");
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("equipo-envio"), nombre: "Ejecutivo E2E Equipo Envío", rol: "EJECUTIVO", jefeId: gerente.usuarioId });
    await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre: "Prospecto Sintético Envío Equipo", contacto: "5500000704", estatus: "INTERESADO", seguimiento: "2025-03-01" });

    await page.goto("/pipeline/envio");
    const revision = page.getByRole("region", { name: "Revisión antes de enviar" });
    await expect(revision).toContainText("Elige un ejecutivo para revisar su pipeline.");
    // Ningún texto se sale a 390 px (la insignia larga de "Pendiente" se salía de la tarjeta).
    const archivos = page.getByRole("region", { name: "Archivos" });
    const anchoTarjeta = await archivos.evaluate((e) => ({ visible: e.clientWidth, contenido: e.scrollWidth }));
    expect(anchoTarjeta.contenido, "sin desbordar la tarjeta de archivos").toBeLessThanOrEqual(anchoTarjeta.visible);
    await expect(page.getByRole("button", { name: "Descargar" })).toBeDisabled();

    await page.getByLabel("Ejecutivo", { exact: true }).selectOption({ label: "Ejecutivo E2E Equipo Envío" });
    await expect(page).toHaveURL(/ejecutivo=/);
    await expect(revision).toContainText("Prospecto Sintético Envío Equipo");
    await sinViolaciones(page);

    const descarga = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar", exact: true }).click();
    expect((await descarga).suggestedFilename()).toMatch(/^PIPELINE_[A-Z]+\.xlsx$/);
  });

  test("un ejecutivo que pide a otro en la URL ve el error y no la revisión ajena", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrarComo(page, "Ejecutiva E2E Envío Ajeno");
    await page.goto("/pipeline/envio?ejecutivo=00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("alert").filter({ hasText: "No se pudo preparar el envío" })).toContainText("Solo puedes descargar tu propio pipeline.");
  });
});
