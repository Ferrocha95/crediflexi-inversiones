import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { correoUnico, crearElementoBibliotecaE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Biblioteca, versiones y vigencias (C:\dev\informes\biblioteca_versiones_plan.md
// §3.3, EB-1 a EB-3). Decisiones de Fernando del 21/12/2026: el Director y el
// Gerente suben versiones y la anterior queda en el historial (1); quien ve el
// documento descarga sus versiones (2); las alertas van solo en Inicio, para
// cada usuario y de lo que puede ver (3 y 4); el EXTERNO no ve los documentos
// internos (12b). Solo en la base separada (55421). Todo sintético (@e2e.test).

test.use({ storageState: { cookies: [], origins: [] } });

const PDF_V2 = Buffer.from("%PDF-1.4\n% Version 2 sintetica E2E\n%%EOF\n", "utf8");

/** Hoy en la Ciudad de México más `dias`, en AAAA-MM-DD. */
function enDias(dias: number): string {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  const f = new Date(`${hoy}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dias);
  return f.toISOString().slice(0, 10);
}
const comoFecha = (iso: string) => iso.split("-").reverse().join("/");

test.describe("biblioteca: versiones y vigencias", () => {
  test("EB-1: el GERENTE sube la versión 2 de un PDF, ve «v2» y descarga la versión 1 original", async ({ page }) => {
    test.setTimeout(90_000);
    const gerente = await crearUsuarioE2E({ correo: correoUnico("biblio-version-g"), nombre: "Gerente E2E Versiones", rol: "GERENTE" });
    const nombre = `Manual Sintético Versiones ${Date.now()}`;
    await crearElementoBibliotecaE2E({ subidoPor: gerente.usuarioId, categoria: "CAPACITACION", nombre });

    await entrar(page, gerente.correo, gerente.contrasena);
    await page.goto("/biblioteca");
    const tarjeta = page.getByRole("article").filter({ has: page.getByRole("heading", { name: nombre }) });
    await tarjeta.getByRole("button", { name: `Nueva versión de ${nombre}` }).click();
    const dialogo = page.getByRole("dialog", { name: "Nueva versión" });
    await dialogo.getByLabel("Archivo", { exact: true }).setInputFiles({ name: "manual-v2.pdf", mimeType: "application/pdf", buffer: PDF_V2 });
    await dialogo.getByLabel("Conservar la fecha de vencimiento").check();
    await dialogo.getByLabel("Confirmo que el archivo no contiene datos personales de clientes ni datos bancarios").check();
    await dialogo.getByRole("button", { name: "Subir versión" }).click();
    await expect(tarjeta).toContainText("v2");

    await tarjeta.getByRole("button", { name: `Versiones de ${nombre}` }).click();
    const historial = page.getByRole("dialog", { name: `Versiones de ${nombre}` });
    await expect(historial.getByRole("listitem")).toHaveCount(2);
    const descarga = page.waitForEvent("download");
    await historial.getByRole("link", { name: "Descargar versión 1" }).click();
    const bytes = await readFile(await (await descarga).path());
    expect(bytes.toString("utf8")).toContain("Documento sintético E2E");
  });

  test("EB-2: el EJECUTIVO ve la insignia de vigencia, no ve «Nueva versión» y descarga una versión antigua de un documento que puede ver", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("biblio-vig-g"), nombre: "Gerente E2E Vigencia", rol: "GERENTE", sinFactor: true });
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("biblio-vig-e"), nombre: "Ejecutivo E2E Vigencia", rol: "EJECUTIVO", jefeId: gerente.usuarioId });
    const nombre = `Manual Sintético Vigencia ${Date.now()}`;
    const vence = enDias(10);
    await crearElementoBibliotecaE2E({ subidoPor: gerente.usuarioId, categoria: "CAPACITACION", nombre, extra: { fecha_vencimiento: vence } });

    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.goto("/biblioteca");
    const tarjeta = page.getByRole("article").filter({ has: page.getByRole("heading", { name: nombre }) });
    await expect(tarjeta).toContainText("Por vencer");
    await expect(tarjeta).toContainText(comoFecha(vence));
    await expect(tarjeta.getByRole("button", { name: `Nueva versión de ${nombre}` })).toHaveCount(0);
    await tarjeta.getByRole("button", { name: `Versiones de ${nombre}` }).click();
    await expect(page.getByRole("dialog", { name: `Versiones de ${nombre}` }).getByRole("link", { name: "Descargar versión 1" })).toBeVisible();
  });

  test("EB-3: en Inicio, «Documentos por vencer» muestra el que vence en 10 días y no el de 40; el EXTERNO no ve un interno", async ({ browser }) => {
    test.setTimeout(90_000);
    const gerente = await crearUsuarioE2E({ correo: correoUnico("biblio-inicio-g"), nombre: "Gerente E2E Documentos", rol: "GERENTE" });
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("biblio-inicio-e"), nombre: "Ejecutivo E2E Documentos", rol: "EJECUTIVO", jefeId: gerente.usuarioId, sinFactor: true });
    const externo = await crearUsuarioE2E({ correo: correoUnico("biblio-inicio-x"), nombre: "Externo E2E Documentos", rol: "EXTERNO", jefeId: ejecutivo.usuarioId });
    const pronto = `Documento Sintético Pronto ${Date.now()}`;
    const lejos = `Documento Sintético Lejos ${Date.now()}`;
    const publico = `Documento Sintético Público ${Date.now()}`;
    await crearElementoBibliotecaE2E({ subidoPor: gerente.usuarioId, categoria: "EMPRESA", nombre: pronto, extra: { fecha_vencimiento: enDias(10) } });
    await crearElementoBibliotecaE2E({ subidoPor: gerente.usuarioId, categoria: "EMPRESA", nombre: lejos, extra: { fecha_vencimiento: enDias(40) } });
    await crearElementoBibliotecaE2E({ subidoPor: gerente.usuarioId, categoria: "EMPRESA", nombre: publico, extra: { fecha_vencimiento: enDias(12), visibilidad: "PUBLICO" } });

    const contextoGerente = await browser.newContext();
    const paginaGerente = await contextoGerente.newPage();
    await entrar(paginaGerente, gerente.correo, gerente.contrasena);
    await paginaGerente.goto("/");
    const tarjeta = paginaGerente.getByRole("region", { name: /^Documentos por vencer/ });
    await expect(tarjeta).not.toContainText("Próximamente");
    await expect(tarjeta).toContainText(pronto);
    await expect(tarjeta).toContainText(comoFecha(enDias(10)));
    await expect(tarjeta).not.toContainText(lejos);
    await contextoGerente.close();

    const contextoExterno = await browser.newContext();
    const paginaExterno = await contextoExterno.newPage();
    await entrar(paginaExterno, externo.correo, externo.contrasena);
    await paginaExterno.goto("/");
    const delExterno = paginaExterno.getByRole("region", { name: /^Documentos por vencer/ });
    await expect(delExterno).toContainText(publico);
    await expect(delExterno).not.toContainText(pronto);
    await contextoExterno.close();
  });
});
