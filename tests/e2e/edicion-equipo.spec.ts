import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { fechaDeTextoIso } from "../../src/aplicacion/fecha";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar, type UsuarioE2E } from "./usuarios";

// Rebanada 4, tramo 4 (plan: C:\dev\informes\rebanada4_tramo4_plan.md, P1 del
// 14/12/2026): una sola prueba de 7 pasos. El gerente edita la proyección de su
// ejecutivo con el aviso de la semana, y cada quien ve «Último cambio» según lo
// que la base le deja leer con su propia sesión:
// - el gerente que editó, «tú»;
// - el ejecutivo, «otra persona de la cadena de mando» (RLS no le deja leer la
//   fila de su gerente; decisión P2 del tramo 3);
// - el director de la organización, el nombre del gerente.
// Cada persona entra con contraseña y segundo factor en su propio contexto. Las
// contraseñas y claves TOTP solo viven en la memoria de este proceso. El
// administrador solo crea y borra los datos (limpieza del proyecto "limpieza");
// ninguna lectura que se comprueba aquí pasa por él. Datos sintéticos.

/** «Último cambio: {quién}, el DD/MM/AAAA a las HH:MM.»; la hora depende del reloj. */
const ultimoCambio = (quien: string) =>
  new RegExp(`^Último cambio: ${quien.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, el \\d{2}/\\d{2}/\\d{4} a las \\d{2}:\\d{2}\\.$`);

async function abrirComo(browser: Browser, usuario: UsuarioE2E): Promise<{ pagina: Page; cerrar: () => Promise<void> }> {
  const contexto = await browser.newContext();
  const pagina = await contexto.newPage();
  await pagina.setViewportSize({ width: 1280, height: 900 });
  await entrar(pagina, usuario.correo, usuario.contrasena);
  return { pagina, cerrar: () => contexto.close() };
}

const proyeccionDe = (pagina: Page): Locator => pagina.locator("section#proyeccion");
const planDe = (pagina: Page): Locator => pagina.locator("section#plan");

test.describe("edición del equipo", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("el gerente edita la proyección de su ejecutivo con el aviso de la semana; cada quien ve el último cambio según lo que la base le deja leer", async ({
    browser,
  }) => {
    // Seis inicios de sesión con segundo factor; cada uno puede esperar un paso de 30 s del TOTP.
    test.setTimeout(240_000);
    const marca = Date.now();

    // Paso 0: datos. Gerente G con dos ejecutivos (E con prospecto; E2 sin versión),
    // otro gerente G2 con su ejecutivo O, y el director D de la misma organización.
    const nombreG = `Ger Equipo ${marca}`;
    const nombreE = `Ej Equipo ${marca}`;
    const nombreE2 = `Ej Equipo Sin Version ${marca}`;
    const nombreO = `Ej Otro Equipo ${marca}`;
    const g = await crearUsuarioE2E({ correo: correoUnico("ger.equipo"), nombre: nombreG, rol: "GERENTE" });
    const e = await crearUsuarioE2E({ correo: correoUnico("ej.equipo"), nombre: nombreE, rol: "EJECUTIVO", jefeId: g.usuarioId });
    const e2 = await crearUsuarioE2E({ correo: correoUnico("ej.equipo2"), nombre: nombreE2, rol: "EJECUTIVO", jefeId: g.usuarioId, sinFactor: true });
    const g2 = await crearUsuarioE2E({ correo: correoUnico("ger.otro"), nombre: `Ger Otro ${marca}`, rol: "GERENTE", sinFactor: true });
    const o = await crearUsuarioE2E({ correo: correoUnico("ej.otro"), nombre: nombreO, rol: "EJECUTIVO", jefeId: g2.usuarioId, sinFactor: true });
    const d = await crearUsuarioE2E({ correo: correoUnico("dir.equipo"), nombre: `Dir Equipo ${marca}`, rol: "DIRECTOR_REGIONAL" });
    const prospecto = `Prospecto Sintético Equipo ${marca}`;
    await crearProspectoE2E({ ejecutivoId: e.usuarioId, nombre: prospecto, contacto: "5512340003", estatus: "INTERESADO" });
    const semana = semanaDelPlan(new Date());
    const del = `para la semana del ${fechaDeTextoIso(semana.lunes)} al ${fechaDeTextoIso(semana.viernes)}`;

    // Paso 1: el ejecutivo agrega su fila (30%).
    {
      const { pagina, cerrar } = await abrirComo(browser, e);
      await pagina.goto("/plan-semanal#proyeccion");
      const seccion = proyeccionDe(pagina);
      await seccion.getByLabel("Inversionista").selectOption({ label: prospecto });
      await seccion.getByLabel("Fecha").fill(semana.lunes);
      await seccion.getByLabel("Cantidad").fill("2000");
      await seccion.getByLabel("% de cierre").selectOption({ label: "30%" });
      await seccion.getByRole("button", { name: "Agregar a la proyección" }).click();
      await expect(seccion.getByText("$2,000.00 × 30% = $600.00")).toBeVisible();
      await expect(seccion.getByText(ultimoCambio("tú"))).toBeVisible();
      await cerrar();
    }

    // Pasos 2 a 5: el gerente.
    {
      const { pagina, cerrar } = await abrirComo(browser, g);
      await pagina.goto("/plan-semanal#proyeccion");
      const seccion = proyeccionDe(pagina);

      // Paso 2: el selector lista a su equipo, también a quien no tiene versión (defecto 2), y no a O.
      const opciones = (await seccion.getByLabel("Ejecutivo").locator("option").allTextContents()).map((t) => t.trim());
      expect(opciones[0], "primera opción del selector").toBe("Mi proyección");
      expect(opciones, "el ejecutivo con versión").toContain(nombreE);
      expect(opciones, "el ejecutivo sin versión (defecto 2)").toContain(nombreE2);
      expect(opciones, "un ejecutivo de otro gerente").not.toContain(nombreO);
      expect(opciones.some((t) => t.startsWith(nombreO)), "ni de solo lectura").toBe(false);

      // Paso 3: elige a E y ve el aviso con la semana del plan, en las dos secciones.
      await seccion.getByLabel("Ejecutivo").selectOption({ value: e.usuarioId });
      await expect(
        seccion.getByText(`Estás editando la proyección de ${nombreE} ${del}. Solo ${nombreE} la envía el viernes.`, { exact: true }),
      ).toBeVisible();
      await expect(
        planDe(pagina).getByText(`Estás editando el plan de ${nombreE} ${del}. Solo ${nombreE} lo envía el viernes.`, { exact: true }),
      ).toBeVisible();
      await expect(seccion.getByText("$2,000.00 × 30% = $600.00")).toBeVisible();

      // Paso 4: edita el % de cierre de la fila y guarda.
      await seccion.getByRole("button", { name: `Editar la fila de ${prospecto}`, exact: true }).click();
      await seccion.getByLabel("% de cierre").selectOption({ label: "50%" });
      await seccion.getByRole("button", { name: "Guardar cambios", exact: true }).click();
      await expect(seccion.getByText("$2,000.00 × 50% = $1,000.00")).toBeVisible();
      await expect(seccion.getByText("$2,000.00 × 30% = $600.00")).toHaveCount(0);

      // Paso 5: el último cambio es suyo.
      await expect(seccion.getByText(ultimoCambio("tú"))).toBeVisible();
      await cerrar();
    }

    // Paso 6: el ejecutivo ve el cambio del gerente, sin el aviso y no como propio.
    {
      const { pagina, cerrar } = await abrirComo(browser, e);
      await pagina.goto("/plan-semanal#proyeccion");
      const seccion = proyeccionDe(pagina);
      await expect(seccion.getByText("$2,000.00 × 50% = $1,000.00")).toBeVisible();
      await expect(pagina.getByText(/^Estás editando/)).toHaveCount(0);
      await expect(seccion.getByText(ultimoCambio("otra persona de la cadena de mando"))).toBeVisible();
      await expect(seccion.getByText(ultimoCambio("tú"))).toHaveCount(0);
      await expect(seccion.getByText(nombreG)).toHaveCount(0);
      // El borrador sigue siendo suyo: puede seguir agregando filas.
      await expect(seccion.getByRole("button", { name: "Agregar a la proyección" })).toBeVisible();
      await cerrar();
    }

    // Paso 7: el director elige a E y ve el nombre del gerente en «Último cambio».
    {
      const { pagina, cerrar } = await abrirComo(browser, d);
      await pagina.goto("/plan-semanal#proyeccion");
      const seccion = proyeccionDe(pagina);
      await seccion.getByLabel("Ejecutivo").selectOption({ value: e.usuarioId });
      await expect(
        seccion.getByText(`Estás editando la proyección de ${nombreE} ${del}. Solo ${nombreE} la envía el viernes.`, { exact: true }),
      ).toBeVisible();
      await expect(seccion.getByText("$2,000.00 × 50% = $1,000.00")).toBeVisible();
      await expect(seccion.getByText(ultimoCambio(nombreG))).toBeVisible();
      await cerrar();
    }
  });
});
