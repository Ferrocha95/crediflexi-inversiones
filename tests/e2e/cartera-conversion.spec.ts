import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Decisión h (plan C:\dev\informes\cartera_propia_tramo7_plan.md §2 y §3.3):
// «Pasar a cliente» desde Pipeline.
// - EC-1: el ejecutivo pasa su prospecto a cliente con la primera inversión;
//   llega a la ficha con folio CAR- de 6 dígitos y «Viene del prospecto». En
//   Pipeline el prospecto sale de «Activos» y aparece en «Convertidos».
// - EC-2 (GUARDA declarada en el plan): el gerente no ve el botón. Pasa desde
//   la fase roja porque el botón todavía no existe.
// - EC-3: el diálogo pasa axe a 1280 y 390 px, y el foco entra y vuelve.
// Textos fijos de la decisión h: «Pasar a cliente», «Convertido», «Convertidos»,
// «Viene del prospecto». Solo en la base separada (55421). Todo sintético (@e2e.test).

test.use({ storageState: { cookies: [], origins: [] } });

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const VENCE = "2027-06-30";

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

async function ejecutivoConProspecto(prefijo: string, nombre: string) {
  const ejecutivo = await crearUsuarioE2E({ correo: correoUnico(prefijo), nombre: "Ejecutiva E2E Conversión", rol: "EJECUTIVO" });
  await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre, contacto: "5500000801", estatus: "INTERESADO", comentarios: "Llamar después de las 5" });
  return ejecutivo;
}

test.describe("decisión h: pasar un prospecto a cliente", () => {
  test("EC-1: el ejecutivo pasa su prospecto a cliente con la primera inversión y lo ve en la ficha y en «Convertidos»", async ({ page }) => {
    const nombre = "Prospecto Sintético E2E Conversión";
    const ejecutivo = await ejecutivoConProspecto("conversion", nombre);
    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.goto("/pipeline");

    await page.getByRole("button", { name: `Pasar a cliente ${nombre}` }).click();
    const dialogo = page.getByRole("dialog", { name: /Pasar a cliente/ });
    await expect(dialogo).toBeVisible();
    await expect(dialogo).toContainText(nombre);
    await expect(dialogo).toContainText("5500000801");
    await dialogo.getByLabel("Monto (MXN)").fill("25000.50");
    await dialogo.getByLabel("Fecha de vencimiento").fill(VENCE);
    await dialogo.getByRole("button", { name: /Pasar a cliente/ }).click();

    await expect(page).toHaveURL(/\/clientes\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
    await expect(page.getByText(/CAR-[0-9]{6}/)).toBeVisible();
    await expect(page.getByText("Viene del prospecto")).toBeVisible();
    await expect(page.getByText("Llamar después de las 5")).toBeVisible();

    await page.goto("/pipeline");
    await expect(page.getByRole("button", { name: `Pasar a cliente ${nombre}` })).toHaveCount(0);
    await expect(page.getByRole("cell", { name: nombre })).toHaveCount(0);
    await page.goto("/pipeline?convertidos=1");
    const fila = page.getByRole("row", { name: new RegExp(nombre) });
    await expect(fila).toContainText("Convertido");
    await expect(fila.getByRole("button", { name: new RegExp(`Editar|Archivar|Pasar a cliente`) })).toHaveCount(0);
  });

  test("EC-2 (guarda): el gerente ve el prospecto de su ejecutivo sin el botón «Pasar a cliente»", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("conversion-gerente"), nombre: "Gerente E2E Conversión", rol: "GERENTE" });
    const ejecutivo = await crearUsuarioE2E({
      correo: correoUnico("conversion-equipo"),
      nombre: "Ejecutivo E2E Conversión",
      rol: "EJECUTIVO",
      jefeId: gerente.usuarioId,
    });
    const nombre = "Prospecto Sintético E2E Equipo Conversión";
    await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre, contacto: "5500000802", estatus: "INTERESADO" });
    await entrar(page, gerente.correo, gerente.contrasena);
    await page.goto("/pipeline");
    await expect(page.getByRole("rowheader", { name: nombre })).toBeVisible();
    await expect(page.getByRole("button", { name: /Pasar a cliente/ })).toHaveCount(0);
  });

  for (const ancho of [1280, 390]) {
    test(`EC-3: el diálogo «Pasar a cliente» pasa axe a ${ancho} px; el foco entra y vuelve al botón`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      const nombre = `Prospecto Sintético E2E Axe ${ancho}`;
      const ejecutivo = await ejecutivoConProspecto(`conversion-axe-${ancho}`, nombre);
      await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
      await page.goto("/pipeline");
      const boton = page.getByRole("button", { name: `Pasar a cliente ${nombre}` });
      await boton.click();
      const dialogo = page.getByRole("dialog", { name: /Pasar a cliente/ });
      await expect(dialogo).toBeVisible();
      await expect(dialogo.locator(":focus")).toHaveCount(1);
      await sinViolaciones(page);
      await page.keyboard.press("Escape");
      await expect(dialogo).toHaveCount(0);
      await expect(boton).toBeFocused();
    });
  }
});
