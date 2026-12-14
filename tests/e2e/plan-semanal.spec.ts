import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fechaDeTextoIso } from "../../src/aplicacion/fecha";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";
import { sumarDias } from "../../src/aplicacion/pipeline/semana";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Plan semanal y proyección, básico/visual (1/12/2026): prueba mínima con la
// sesión del usuario principal e2e, sobre el ejemplo SINTÉTICO del repositorio
// (seed/ejemplos/plan-semanal-sintetico.xlsx). Capturas solo con `npm run capturas`,
// FUERA del repositorio (CAPTURAS_DIR, por omisión C:\dev\informes).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const DIR = process.env.CAPTURAS_DIR ?? path.join("C:", "dev", "informes", "capturas-plan-semanal");

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  const resumen = r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
  expect(resumen, "violaciones de axe").toEqual([]);
}

test("el Plan semanal muestra el aviso de ejemplo, la meta mensual, lo captado del mes, el avance con su fórmula, la proyección y el plan; sin violaciones de axe (1280 y 390)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/plan-semanal");

  await expect(page.getByRole("heading", { level: 1, name: "Plan semanal y proyección" })).toBeVisible();
  await expect(page.getByText("Datos de ejemplo (sintéticos)")).toBeVisible();
  // La meta es MENSUAL (Félix, 2/12/2026): no hay meta semanal en ningún lado.
  await expect(page.getByText("Meta mensual de captación")).toBeVisible();
  await expect(page.getByText("Captado en el mes")).toBeVisible();
  await expect(page.getByText("$1,000,000.00").first()).toBeVisible();
  await expect(page.getByText(/Fórmula: captado del mes ÷ meta mensual × 100 = \$650,000\.00 ÷ \$1,000,000\.00 × 100 = 65\.00%/)).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Avance hacia la meta mensual" })).toHaveAttribute("aria-valuenow", "65");
  await expect(page.getByText(/meta semanal/i)).toHaveCount(0);
  for (const titulo of ["Avance del mes", "Captado por día", "Proyección semanal", "Plan de lunes a viernes"]) {
    await expect(page.getByRole("heading", { level: 2, name: titulo })).toBeVisible();
  }
  await expect(page.getByText(/CLABE/i)).toHaveCount(0);
  await sinViolaciones(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { level: 1, name: "Plan semanal y proyección" })).toBeVisible();
  await sinViolaciones(page);
});

// Rebanada 1, «Proyección guardada»: el ejecutivo dueño captura la proyección de la
// semana del plan (la siguiente, la del viernes) eligiendo un prospecto de su
// pipeline; su gerente la ve sin poder editarla. Datos sintéticos.
test.describe("proyección guardada", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("el ejecutivo agrega, edita y borra filas; ve el total simple, el ponderado y el desglose; sin violaciones de axe (1280 y 390)", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("ger.proy"), nombre: `Ger Proyeccion ${Date.now()}`, rol: "GERENTE" });
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("ej.proy"), nombre: `Ej Proyeccion ${Date.now()}`, rol: "EJECUTIVO", jefeId: gerente.usuarioId });
    const nombre = `Prospecto Sintético Proyección ${Date.now()}`;
    await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre, contacto: "5512340001", estatus: "NO_INTERESADO" });
    const semana = semanaDelPlan(new Date());

    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/plan-semanal#proyeccion");
    const seccion = page.locator("section#proyeccion");
    await expect(seccion.getByRole("heading", { level: 2, name: "Proyección semanal" })).toBeVisible();

    // El inversionista solo se elige de los prospectos del pipeline (no hay campo de texto libre).
    await expect(seccion.getByRole("textbox", { name: /Inversionista/ })).toHaveCount(0);
    await seccion.getByLabel("Inversionista").selectOption({ label: nombre });
    await seccion.getByLabel("Fecha").fill(semana.lunes);
    await seccion.getByLabel("Cantidad").fill("10000.05");
    const opciones = await seccion.getByLabel("% de cierre").locator("option").allTextContents();
    expect(opciones.filter((o) => /%$/.test(o.trim()))).toEqual(["0%", "10%", "20%", "30%", "40%", "50%", "60%", "70%", "80%", "90%", "100%"]);
    await seccion.getByLabel("% de cierre").selectOption({ label: "50%" });
    await seccion.getByRole("button", { name: "Agregar a la proyección" }).click();

    await expect(seccion.getByRole("cell", { name: nombre, exact: true })).toBeVisible();
    await expect(seccion.getByText("$10,000.05 × 50% = $5,000.03")).toBeVisible();
    await expect(seccion.getByText("Total simple")).toBeVisible();
    await expect(seccion.getByText("Total ponderado")).toBeVisible();
    await sinViolaciones(page);

    // Una fecha fuera de la semana del plan se rechaza con un mensaje claro.
    await seccion.getByLabel("Inversionista").selectOption({ label: nombre });
    await seccion.getByLabel("Fecha").fill(sumarDias(semana.viernes, 1));
    await seccion.getByLabel("Cantidad").fill("1");
    await seccion.getByLabel("% de cierre").selectOption({ label: "0%" });
    await seccion.getByRole("button", { name: "Agregar a la proyección" }).click();
    await expect(seccion.getByRole("alert")).toContainText(/semana del plan/);

    // Editar el % de la fila.
    await seccion.getByRole("button", { name: `Editar la fila de ${nombre}` }).click();
    await seccion.getByLabel("% de cierre").selectOption({ label: "100%" });
    await seccion.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(seccion.getByText("$10,000.05 × 100% = $10,000.05")).toBeVisible();

    // Borrar la fila.
    await seccion.getByRole("button", { name: `Borrar la fila de ${nombre}` }).click();
    await expect(seccion.getByText("Todavía no hay filas en la proyección de esta semana.")).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await sinViolaciones(page);
  });

  test("el gerente ve y edita la proyección de su ejecutivo, con el aviso de que la está editando", async ({ page, browser }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("ger.proy2"), nombre: `Ger Proyeccion ${Date.now()}`, rol: "GERENTE" });
    const nombreEjecutivo = `Ej Proyeccion ${Date.now()}`;
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("ej.proy2"), nombre: nombreEjecutivo, rol: "EJECUTIVO", jefeId: gerente.usuarioId });
    const nombre = `Prospecto Sintético Equipo ${Date.now()}`;
    await crearProspectoE2E({ ejecutivoId: ejecutivo.usuarioId, nombre, contacto: "5512340002", estatus: "INTERESADO" });
    const semana = semanaDelPlan(new Date());

    const contexto = await browser.newContext();
    const paginaEjecutivo = await contexto.newPage();
    await entrar(paginaEjecutivo, ejecutivo.correo, ejecutivo.contrasena);
    await paginaEjecutivo.goto("/plan-semanal#proyeccion");
    const suya = paginaEjecutivo.locator("section#proyeccion");
    await suya.getByLabel("Inversionista").selectOption({ label: nombre });
    await suya.getByLabel("Fecha").fill(semana.lunes);
    await suya.getByLabel("Cantidad").fill("2000");
    await suya.getByLabel("% de cierre").selectOption({ label: "30%" });
    await suya.getByRole("button", { name: "Agregar a la proyección" }).click();
    await expect(suya.getByRole("cell", { name: nombre, exact: true })).toBeVisible();
    await contexto.close();

    await entrar(page, gerente.correo, gerente.contrasena);
    await page.goto("/plan-semanal#proyeccion");
    const seccion = page.locator("section#proyeccion");
    await seccion.getByLabel("Ejecutivo").selectOption({ value: ejecutivo.usuarioId });
    await expect(seccion.getByRole("cell", { name: nombre, exact: true })).toBeVisible();
    await expect(seccion.getByText("$2,000.00 × 30% = $600.00")).toBeVisible();
    await expect(
      seccion.getByText(
        `Estás editando la proyección de ${nombreEjecutivo} para la semana del ${fechaDeTextoIso(semana.lunes)} al ${fechaDeTextoIso(semana.viernes)}. Solo ${nombreEjecutivo} la envía el viernes.`,
        { exact: true },
      ),
    ).toBeVisible();

    await seccion.getByRole("button", { name: `Editar la fila de ${nombre}`, exact: true }).click();
    await seccion.getByLabel("% de cierre").selectOption({ label: "50%" });
    await seccion.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(seccion.getByText("$2,000.00 × 50% = $1,000.00")).toBeVisible();
  });
});

test.describe("capturas de /plan-semanal @capturas", () => {
  for (const ancho of [390, 1280]) {
    test(`plan semanal a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await page.goto("/plan-semanal");
      await page.getByRole("heading", { level: 1, name: "Plan semanal y proyección" }).waitFor();
      await page.screenshot({ path: path.join(DIR, `plan-semanal-${ancho}.png`), fullPage: true });
    });
  }
});

// Rebanada 2, «Plan semanal guardado»: el ejecutivo dueño llena la rejilla de la
// semana del plan (lunes a viernes × horas de la semilla) con ¿DÓNDE? y QUÉ de
// las listas cerradas; cada celda se guarda sola, una celda vacía se libera y
// una celda con un solo valor avisa y no guarda. Datos sintéticos.
test.describe("plan semanal guardado", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("el ejecutivo llena una celda, la libera, y una celda con solo ¿dónde? avisa sin guardar", async ({ page }) => {
    const ejecutivo = await crearUsuarioE2E({ correo: correoUnico("ej.plan"), nombre: `Ej Plan ${Date.now()}`, rol: "EJECUTIVO" });

    await entrar(page, ejecutivo.correo, ejecutivo.contrasena);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/plan-semanal#plan");
    const seccion = page.locator("section#plan");
    await expect(seccion.getByRole("heading", { level: 2, name: "Plan de lunes a viernes" })).toBeVisible();

    const donde = (celda: string) => seccion.getByRole("combobox", { name: `${celda}, ¿dónde?`, exact: true });
    const que = (celda: string) => seccion.getByRole("combobox", { name: `${celda}, qué`, exact: true });

    // Las opciones salen de la semilla: listas cerradas, más la opción libre.
    expect((await donde("Lunes 9:00").locator("option").allTextContents()).map((o) => o.trim())).toEqual(["¿Dónde? (libre)", "SUCURSAL", "CAMPO", "COMIDA"]);
    expect((await que("Lunes 9:00").locator("option").allTextContents()).map((o) => o.trim())).toEqual([
      "Qué (libre)",
      "GESTION CARTERA",
      "CARTA INVITACION",
      "COMIDA",
      "LLAMADAS",
    ]);

    // b y c. Llenar una celda: se guarda al tener los dos valores y sigue ahí al recargar.
    await donde("Lunes 9:00").selectOption("SUCURSAL");
    await expect(seccion.getByText("Lunes 9:00: falta qué para guardar el bloque.")).toBeVisible();
    await que("Lunes 9:00").selectOption("LLAMADAS");
    await expect(seccion.getByText("Lunes 9:00: guardado.")).toBeVisible();
    await page.reload();
    await expect(seccion.getByText(/^Versión 1 · borrador/)).toBeVisible();
    await expect(donde("Lunes 9:00")).toHaveValue("SUCURSAL");
    await expect(que("Lunes 9:00")).toHaveValue("LLAMADAS");

    // d. Dejar la misma celda vacía: el bloque se borra.
    await donde("Lunes 9:00").selectOption("");
    await expect(seccion.getByText("Lunes 9:00: falta ¿dónde? para guardar el bloque.")).toBeVisible();
    await que("Lunes 9:00").selectOption("");
    await expect(seccion.getByText("Lunes 9:00: bloque libre.")).toBeVisible();
    await page.reload();
    await expect(seccion.getByText(/^Versión 1 · borrador/)).toBeVisible();
    await expect(donde("Lunes 9:00")).toHaveValue("");
    await expect(que("Lunes 9:00")).toHaveValue("");

    // e. Solo ¿dónde?: avisa y no guarda.
    await donde("Martes 10:00").selectOption("CAMPO");
    await expect(seccion.getByText("Martes 10:00: falta qué para guardar el bloque.")).toBeVisible();
    await page.reload();
    await expect(donde("Martes 10:00")).toHaveValue("");
    await expect(que("Martes 10:00")).toHaveValue("");
    await expect(donde("Lunes 9:00")).toHaveValue("");
  });
});
