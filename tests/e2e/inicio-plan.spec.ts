import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fechaDeTextoIso } from "../../src/aplicacion/fecha";
import { semanaActual, sumarDias } from "../../src/aplicacion/pipeline/semana";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";
import { correoUnico, crearPlanE2E, crearProspectoE2E, crearProyeccionE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Inicio: «Plan de hoy» y «Proyección de la semana» con datos reales
// (rebanada 5, T3; §12 de C:\dev\informes\rebanada5_plan.md). Los datos de la
// SEMANA ACTUAL los prepara la llave de servicio (la base solo deja crear la
// semana siguiente), y la pantalla los lee con la sesión del usuario. Solo en
// la base separada (55421). Todo sintético (@e2e.test).

const ETIQUETAS_WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ storageState: { cookies: [], origins: [] } });

// La fecha se calcula una sola vez: el servidor usa el mismo reloj (misma máquina).
const AHORA = new Date();
const HOY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(AHORA);
const SEMANA = semanaActual(AHORA);
const SIGUIENTE = semanaDelPlan(AHORA);
const ES_HABIL = HOY >= SEMANA.lunes && HOY <= SEMANA.viernes;
/** Un día hábil de la semana actual que no es hoy. */
const OTRO_DIA = HOY === SEMANA.lunes ? sumarDias(SEMANA.lunes, 1) : SEMANA.lunes;
const TEXTO_SEMANA = `Semana del ${fechaDeTextoIso(SEMANA.lunes)} al ${fechaDeTextoIso(SEMANA.viernes)}`;

const tarjetaPlan = (page: Page) => page.getByRole("region", { name: "Plan de hoy" });
const tarjetaProyeccion = (page: Page) => page.getByRole("region", { name: "Proyección de la semana" });

async function sinViolaciones(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(ETIQUETAS_WCAG).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** Plan y proyección ENVIADOS de la semana actual con datos propios (marca), para gerente/director y su equipo. */
async function datosPropios(usuarioId: string, marca: string, cantidad: string) {
  const p = await crearProspectoE2E({ ejecutivoId: usuarioId, nombre: `Inversionista Sintético ${marca}`, contacto: "5500000600", estatus: "INTERESADO" });
  await crearPlanE2E({
    ejecutivoId: usuarioId,
    lunes: SEMANA.lunes,
    estado: "enviada",
    bloques: [{ fecha: ES_HABIL ? HOY : SEMANA.lunes, hora: "10:00", donde: "CAMPO", que: marca === "EQUIPO" ? "LLAMADAS" : "CARTA INVITACION" }],
  });
  await crearProyeccionE2E({ ejecutivoId: usuarioId, lunes: SEMANA.lunes, estado: "enviada", filas: [{ prospectoId: p, fecha: SEMANA.lunes, cantidad, cierre: "50" }] });
}

test.describe("Inicio: plan de hoy y proyección de la semana", () => {
  test("ejecutivo: última versión enviada de la semana actual, solo los bloques de hoy y el desglose por inversionista; nada del borrador ni de la semana siguiente", async ({ page }) => {
    const u = await crearUsuarioE2E({ correo: correoUnico("inicio-plan"), nombre: "Ejecutiva E2E Inicio Plan", rol: "EJECUTIVO" });
    const alfa = await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Inversionista Sintético Alfa", contacto: "5500000601", estatus: "INTERESADO" });
    const beta = await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Inversionista Sintético Beta", contacto: "5500000602", estatus: "INTERESADO" });
    const viejo = await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Inversionista Sintético VIEJO", contacto: "5500000603", estatus: "INTERESADO" });
    const borrador = await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Inversionista Sintético BORRADOR", contacto: "5500000604", estatus: "INTERESADO" });
    const siguiente = await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Inversionista Sintético SIGUIENTE", contacto: "5500000605", estatus: "INTERESADO" });
    const dia = ES_HABIL ? HOY : SEMANA.lunes;

    // Plan: v1 enviada (vieja), v2 enviada (la que se ve), v3 borrador; y la semana siguiente enviada.
    await crearPlanE2E({ ejecutivoId: u.usuarioId, lunes: SEMANA.lunes, estado: "enviada", bloques: [{ fecha: dia, hora: "12:00", donde: "SUCURSAL", que: "LLAMADAS" }] });
    await crearPlanE2E({
      ejecutivoId: u.usuarioId,
      lunes: SEMANA.lunes,
      estado: "enviada",
      bloques: [
        { fecha: dia, hora: "11:00", donde: "CAMPO", que: "CARTA INVITACION" },
        { fecha: dia, hora: "09:00", donde: "SUCURSAL", que: "GESTION CARTERA" },
        { fecha: OTRO_DIA, hora: "16:00", donde: "COMIDA", que: "COMIDA" },
      ],
    });
    await crearPlanE2E({ ejecutivoId: u.usuarioId, lunes: SEMANA.lunes, estado: "borrador", bloques: [{ fecha: dia, hora: "13:00", donde: "COMIDA", que: "COMIDA" }] });
    await crearPlanE2E({ ejecutivoId: u.usuarioId, lunes: SIGUIENTE.lunes, estado: "enviada", bloques: [{ fecha: SIGUIENTE.lunes, hora: "15:00", donde: "COMIDA", que: "COMIDA" }] });

    // Proyección: v1 enviada (vieja), v2 enviada (la que se ve), v3 borrador; y la semana siguiente enviada.
    await crearProyeccionE2E({ ejecutivoId: u.usuarioId, lunes: SEMANA.lunes, estado: "enviada", filas: [{ prospectoId: viejo, fecha: SEMANA.lunes, cantidad: "5000", cierre: "50" }] });
    await crearProyeccionE2E({
      ejecutivoId: u.usuarioId,
      lunes: SEMANA.lunes,
      estado: "enviada",
      filas: [
        { prospectoId: beta, fecha: SEMANA.lunes, cantidad: "1000", cierre: "40" },
        { prospectoId: alfa, fecha: sumarDias(SEMANA.lunes, 1), cantidad: "2500.50", cierre: "70" },
        { prospectoId: beta, fecha: sumarDias(SEMANA.lunes, 2), cantidad: "500", cierre: "90" },
      ],
    });
    await crearProyeccionE2E({ ejecutivoId: u.usuarioId, lunes: SEMANA.lunes, estado: "borrador", filas: [{ prospectoId: borrador, fecha: SEMANA.lunes, cantidad: "9999", cierre: "50" }] });
    await crearProyeccionE2E({ ejecutivoId: u.usuarioId, lunes: SIGUIENTE.lunes, estado: "enviada", filas: [{ prospectoId: siguiente, fecha: SIGUIENTE.lunes, cantidad: "777777", cierre: "50" }] });

    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, u.correo, u.contrasena);
    await page.goto("/");

    const plan = tarjetaPlan(page);
    if (ES_HABIL) {
      // Solo hoy, en orden de hora: hora, «¿Dónde?» y «Qué» como los guarda la base.
      await expect(plan.getByRole("listitem")).toHaveText([/^\s*09:00\s*SUCURSAL\s*GESTION CARTERA\s*$/, /^\s*11:00\s*CAMPO\s*CARTA INVITACION\s*$/]);
    } else {
      await expect(plan).toContainText("No hay actividades planeadas para hoy.");
    }
    await expect(plan).not.toContainText("LLAMADAS"); // v1
    await expect(plan).not.toContainText("COMIDA"); // borrador, otro día y semana siguiente
    await expect(plan).not.toContainText("Próximamente");

    const proyeccion = tarjetaProyeccion(page);
    await expect(proyeccion).toContainText(TEXTO_SEMANA);
    await expect(proyeccion).toContainText("$4,000.50"); // total simple: 1000 + 2500.50 + 500
    await expect(proyeccion).toContainText("2 inversionistas");
    await expect(proyeccion.getByRole("listitem")).toHaveText([
      /^\s*Inversionista Sintético Alfa\s*\$2,500\.50\s*$/,
      /^\s*Inversionista Sintético Beta\s*\$1,500\.00\s*$/,
    ]);
    for (const ajeno of ["VIEJO", "BORRADOR", "SIGUIENTE", "$5,000", "$9,999", "$777,777", "%", "Próximamente"]) {
      await expect(proyeccion, ajeno).not.toContainText(ajeno);
    }
    await expect(proyeccion.getByRole("link")).toHaveCount(0);

    await sinViolaciones(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await sinViolaciones(page);
  });

  test("ejecutivo sin nada enviado esta semana: «No hay plan enviado» y «Sin datos», aunque tenga borrador y la semana siguiente enviada", async ({ page }) => {
    const u = await crearUsuarioE2E({ correo: correoUnico("inicio-plan-vacio"), nombre: "Ejecutivo E2E Inicio Sin Envío", rol: "EJECUTIVO" });
    const p = await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Inversionista Sintético SIGUIENTE", contacto: "5500000610", estatus: "INTERESADO" });
    await crearPlanE2E({ ejecutivoId: u.usuarioId, lunes: SEMANA.lunes, estado: "borrador", bloques: [{ fecha: SEMANA.lunes, hora: "09:00", donde: "SUCURSAL", que: "LLAMADAS" }] });
    await crearPlanE2E({ ejecutivoId: u.usuarioId, lunes: SIGUIENTE.lunes, estado: "enviada", bloques: [{ fecha: SIGUIENTE.lunes, hora: "09:00", donde: "CAMPO", que: "COMIDA" }] });
    await crearProyeccionE2E({ ejecutivoId: u.usuarioId, lunes: SIGUIENTE.lunes, estado: "enviada", filas: [{ prospectoId: p, fecha: SIGUIENTE.lunes, cantidad: "3000", cierre: "50" }] });

    await entrar(page, u.correo, u.contrasena);
    await page.goto("/");

    const plan = tarjetaPlan(page);
    await expect(plan).toContainText("No hay plan enviado para esta semana.");
    await expect(plan).not.toContainText("Próximamente");
    const proyeccion = tarjetaProyeccion(page);
    await expect(proyeccion).toContainText(TEXTO_SEMANA);
    await expect(proyeccion).toContainText("Sin datos: no hay una proyección enviada para esta semana.");
    await expect(proyeccion).not.toContainText("$");
    await expect(proyeccion).not.toContainText("Próximamente");
  });

  for (const rol of ["GERENTE", "DIRECTOR_REGIONAL"] as const) {
    // Decisión 2 (15/12/2026): sin plan propio, sin tarjetas personales; en su
    // lugar, la sección «Tu equipo esta semana» con los datos de su equipo.
    test(`${rol}: sin tarjetas personales; ve el plan y la proyección de su equipo en «Tu equipo esta semana»`, async ({ page }) => {
      const jefe = await crearUsuarioE2E({ correo: correoUnico(`inicio-plan-${rol.toLowerCase()}`), nombre: `Jefatura E2E Inicio ${rol}`, rol });
      const equipo = await crearUsuarioE2E({ correo: correoUnico("inicio-plan-equipo"), nombre: "Ejecutivo E2E Inicio Equipo", rol: "EJECUTIVO", jefeId: jefe.usuarioId, sinFactor: true });
      await datosPropios(jefe.usuarioId, "PROPIO", "1200");
      await datosPropios(equipo.usuarioId, "EQUIPO", "8800");

      await entrar(page, jefe.correo, jefe.contrasena);
      await page.goto("/");

      const resumen = page.getByRole("region", { name: "Resumen" });
      await expect(resumen.getByRole("region", { name: "Plan de hoy" })).toHaveCount(0);
      await expect(resumen.getByRole("region", { name: "Proyección de la semana" })).toHaveCount(0);
      const seccion = page.getByRole("region", { name: "Tu equipo esta semana" });
      await expect(seccion).toContainText("Ejecutivo E2E Inicio Equipo");
      await expect(seccion).toContainText("$8,800.00");
      if (ES_HABIL) await expect(seccion).toContainText("LLAMADAS");
      await expect(page.getByRole("main")).not.toContainText("Inversionista Sintético PROPIO");
      await expect(page.getByRole("main")).not.toContainText("$1,200");
    });
  }

  test("EXTERNO: no ve las tarjetas de plan ni proyección, aunque tenga datos, y sin aviso", async ({ page }) => {
    const gerente = await crearUsuarioE2E({ correo: correoUnico("inicio-plan-jefe-ext"), nombre: "Gerente E2E Inicio Jefe Externo", rol: "GERENTE", sinFactor: true });
    const ext = await crearUsuarioE2E({ correo: correoUnico("inicio-plan-externo"), nombre: "Externo E2E Inicio", rol: "EXTERNO", jefeId: gerente.usuarioId });
    await datosPropios(ext.usuarioId, "EXTERNO", "4400");

    await entrar(page, ext.correo, ext.contrasena);
    await page.goto("/");

    const resumen = page.getByRole("region", { name: "Resumen" });
    // Decisión 3 (15/12/2026): sin la tarjeta «Envío del viernes» (antes eran 7).
    await expect(resumen.getByRole("region")).toHaveCount(6);
    await expect(resumen.getByRole("region", { name: "Envío del viernes" })).toHaveCount(0);
    await expect(tarjetaPlan(page)).toHaveCount(0);
    await expect(tarjetaProyeccion(page)).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText("Inversionista Sintético EXTERNO");
    await expect(page.getByRole("main")).not.toContainText("$4,400");
    await expect(page.getByRole("main")).not.toContainText("No se pudo leer");
  });
});
