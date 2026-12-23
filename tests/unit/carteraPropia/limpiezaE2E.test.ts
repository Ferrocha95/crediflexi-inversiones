import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Rebanada 7, tramo 6 (C:\dev\informes\cartera_propia_tramo6_plan.md §2.2,
 * L-1 a L-3): la e2e de cartera propia da de alta clientes de usuarios @e2e.test.
 * cartera_clientes.ejecutivo_id es «on delete restrict», así que la limpieza
 * debe borrar el historial, las inversiones y los clientes ANTES que los
 * usuarios; si no, limpieza.teardown.ts no puede borrarlos y quedan restos en
 * la base separada. Se lee el texto de tests/e2e/usuarios.ts: no se importa
 * (ese módulo abre el cliente de Supabase) ni se toca ninguna base.
 */

const USUARIOS = readFileSync(path.join(process.cwd(), "tests/e2e/usuarios.ts"), "utf8").replace(/\r\n/g, "\n");

/** Cuerpo de la función exportada `nombre`: desde su declaración hasta la siguiente declaración de nivel superior. */
function cuerpo(nombre: string): string {
  const inicio = USUARIOS.indexOf(`export async function ${nombre}(`);
  expect(inicio, `usuarios.ts declara ${nombre}`).toBeGreaterThanOrEqual(0);
  const resto = USUARIOS.slice(inicio + 1);
  const fin = resto.search(/\n(export |\/\*\*|function |const |let )/);
  return fin === -1 ? resto : resto.slice(0, fin);
}

describe("limpieza de la e2e: los datos de cartera propia se borran antes que los usuarios", () => {
  it("L-1: borrarTodoE2E borra historial e inversiones, luego clientes, y todo antes de borrar los usuarios", () => {
    const c = cuerpo("borrarTodoE2E");
    const historial = c.indexOf('from("cartera_historial_ejecutivo").delete()');
    const inversiones = c.indexOf('from("cartera_inversiones").delete()');
    const clientes = c.indexOf('from("cartera_clientes").delete()');
    const usuarios = c.indexOf('from("usuarios").delete()');
    expect(historial, "borra cartera_historial_ejecutivo").toBeGreaterThanOrEqual(0);
    expect(inversiones, "borra cartera_inversiones").toBeGreaterThanOrEqual(0);
    expect(clientes, "borra cartera_clientes").toBeGreaterThanOrEqual(0);
    expect(usuarios, "borra usuarios").toBeGreaterThanOrEqual(0);
    expect(historial, "el historial va antes que los clientes").toBeLessThan(clientes);
    expect(inversiones, "las inversiones van antes que los clientes").toBeLessThan(clientes);
    expect(clientes, "los clientes van antes que los usuarios").toBeLessThan(usuarios);
  });

  // Decisión h, V-6: prospectos.cliente_id es «on delete restrict» hacia el cliente
  // (20261221130000_cartera_conversion_folio.sql:172). Un prospecto convertido impide
  // borrar su cliente: la corrida e2e A del 23/12/2026 dejó restos en la base separada.
  it("L-4: borrarTodoE2E borra los prospectos antes que los clientes de cartera", () => {
    const c = cuerpo("borrarTodoE2E");
    const prospectos = c.indexOf('from("prospectos").delete()');
    const clientes = c.indexOf('from("cartera_clientes").delete()');
    expect(prospectos, "borra prospectos").toBeGreaterThanOrEqual(0);
    expect(clientes, "borra cartera_clientes").toBeGreaterThanOrEqual(0);
    expect(prospectos, "los prospectos van antes que los clientes").toBeLessThan(clientes);
  });

  it("L-2: contarRestosE2E cuenta también los clientes de cartera que quedan", () => {
    const c = cuerpo("contarRestosE2E");
    expect(c).toContain('from("cartera_clientes")');
    expect(c).toMatch(/clientesCartera:/);
  });

  it("L-3: existe el ayudante crearClienteCarteraE2E (cliente con su inversión, con la llave de servicio)", () => {
    expect(USUARIOS).toMatch(/export async function crearClienteCarteraE2E\(/);
    const c = cuerpo("crearClienteCarteraE2E");
    expect(c).toContain('from("cartera_clientes")');
    expect(c).toContain('from("cartera_inversiones")');
  });
});
