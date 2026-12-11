import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Inicio con datos reales (Sprint 2b, etapa E): pipeline por estatus,
// seguimientos de hoy y envío del viernes. Cada prueba crea su propio usuario
// (@e2e.test) con prospectos sintéticos.

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ storageState: { cookies: [], origins: [] } });

/** Hoy en la Ciudad de México, AAAA-MM-DD. */
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

test.describe("Inicio con datos", () => {
  test("ejecutivo: conteos, seguimientos de hoy y envío con avisos, con enlace al envío", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const u = await crearUsuarioE2E({ correo: correoUnico("inicio"), nombre: "Ejecutiva E2E Inicio", rol: "EJECUTIVO" });
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Inicio Hoy", contacto: "5500000501", estatus: "INTERESADO", seguimiento: hoy(), comentarios: "Llamar por la tarde." });
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Inicio Viejo", contacto: "5500000502", estatus: "INTERMITENTE", seguimiento: "2025-01-15" });
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Inicio No", contacto: "5500000503", estatus: "NO_INTERESADO" });
    await entrar(page, u.correo, u.contrasena);
    await page.goto("/");

    const pipeline = page.getByRole("region", { name: "Pipeline por estatus" });
    await expect(pipeline.getByRole("listitem")).toHaveText([/INTERESADO\s*1/, /INTERMITENTE\s*1/, /NO INTERESADO\s*1/]);

    const seguimientos = page.getByRole("region", { name: "Seguimientos de hoy" });
    // 1 de hoy y 1 vencido (el de 2025, INTERMITENTE); el NO INTERESADO sin fecha no cuenta.
    await expect(seguimientos.getByRole("heading")).toHaveText("Seguimientos de hoy (1) · 1 vencido");
    await expect(seguimientos).toContainText("Prospecto Sintético Inicio Hoy");
    await expect(seguimientos).toContainText("Llamar por la tarde.");
    await expect(seguimientos).not.toContainText("Prospecto Sintético Inicio Viejo");

    const envio = page.getByRole("region", { name: "Envío del viernes" });
    await expect(envio).toContainText(/^.*Viernes \d{1,2} de [a-z]+ de \d{4}/);
    await expect(envio).toContainText(/PIPELINE_[A-Z]+\.xlsx\s*Con avisos/);
    await expect(envio).toContainText(/PLAN Y PROYECCION SEMANAL DEL .*\.xlsx\s*Pendiente/);

    const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);

    await envio.getByRole("link", { name: "Revisar y descargar" }).click();
    await expect(page).toHaveURL(/\/pipeline\/envio$/);
  });

  test("ejecutivo sin avisos: el pipeline del envío dice Listo", async ({ page }) => {
    const u = await crearUsuarioE2E({ correo: correoUnico("inicio-listo"), nombre: "Ejecutivo E2E Inicio Listo", rol: "EJECUTIVO" });
    await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Inicio Limpio", contacto: "5500000504", estatus: "INTERESADO" });
    await entrar(page, u.correo, u.contrasena);
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Envío del viernes" })).toContainText(/PIPELINE_[A-Z]+\.xlsx\s*Listo/);
    const seguimientos = page.getByRole("region", { name: "Seguimientos de hoy" });
    await expect(seguimientos.getByRole("heading")).toHaveText("Seguimientos de hoy (0)");
    await expect(seguimientos).toContainText("No hay seguimientos para hoy.");
  });
});
