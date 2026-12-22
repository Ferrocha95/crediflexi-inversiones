// Integración de la importación: confirmarImportacion real contra Supabase
// local, con usuarios reales que inician sesión. Como en pipeline.rls.test.ts,
// solo se simulan el Host, la revalidación de Next y la fábrica del cliente
// (que devuelve el cliente con la sesión del usuario de la prueba).
//
// Datos sintéticos; todo lo creado se borra al final de cada prueba.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "127.0.0.1:3000" }),
  cookies: async () => {
    throw new Error("En esta prueba el cliente de Supabase no lee cookies.");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const actual = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock("../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => {
    if (actual.cliente === null) throw new Error("La prueba no inició sesión.");
    return actual.cliente;
  },
}));

import { confirmarImportacion } from "../../src/app/(app)/pipeline/acciones";
import { Registro, comoAdmin, type UsuarioCreado } from "./admin";
import { iniciarSesionConFactor } from "./clientes";

const admin = comoAdmin();
const reg = new Registro(admin);

let gerente: UsuarioCreado;
let ejecutivo: UsuarioCreado;

async function como(u: UsuarioCreado): Promise<SupabaseClient> {
  // Las acciones de la app exigen el segundo factor (aal2) desde el Sprint 2b, E13.
  const c = await iniciarSesionConFactor(u.correo, u.contrasena, admin);
  actual.cliente = c;
  return c;
}

const fila = (n: number, cambios: Record<string, string> = {}) => ({
  fila: n,
  datos: {
    nombre: `Prospecto Sintético Importado ${n}`,
    contacto: `55000004${String(n).padStart(2, "0")}`,
    comentarios: "",
    estatus: "INTERESADO",
    seguimiento: "2026-10-20",
    ...cambios,
  },
});

/** Prospectos del usuario según el administrador; los anota para borrarlos. */
async function prospectosDe(u: UsuarioCreado): Promise<{ id: string; nombre: string; ejecutivo_id: string }[]> {
  const { data, error } = await admin.from("prospectos").select("id, nombre, ejecutivo_id").eq("ejecutivo_id", u.id).order("nombre");
  if (error) throw new Error(error.message);
  reg.anotar("prospectos", data);
  return data;
}

beforeEach(async () => {
  const org = await reg.crearOrganizacion("Importar");
  const suc = await reg.crearSucursal(org, "Importar");
  gerente = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE" });
  ejecutivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
});

afterEach(async () => {
  actual.cliente = null;
  await prospectosDe(gerente);
  await prospectosDe(ejecutivo);
  await reg.limpiar();
});

describe("confirmarImportacion contra Supabase local", () => {
  it("inserta todas las filas a nombre de quien importa", async () => {
    await como(ejecutivo);
    expect(await confirmarImportacion([fila(4), fila(5)])).toEqual({ ok: true, insertadas: 2 });
    const filas = await prospectosDe(ejecutivo);
    expect(filas.map((f) => f.nombre)).toEqual(["Prospecto Sintético Importado 4", "Prospecto Sintético Importado 5"]);
  });

  it("es atómica: una fila inválida deja 0 insertadas e indica cuál", async () => {
    await como(ejecutivo);
    const r = await confirmarImportacion([fila(4), fila(5, { comentarios: "CLABE 002180701234567891" }), fila(6)]);
    expect(r).toMatchObject({ ok: false, filas: [5] });
    expect(await prospectosDe(ejecutivo)).toEqual([]);
  });

  it("la base también es atómica: un insert de arreglo con una fila que viola una restricción no deja ninguna", async () => {
    const cliente = await como(ejecutivo);
    const { error } = await cliente.from("prospectos").insert([fila(4).datos, { ...fila(5).datos, contacto: "12345" }, fila(6).datos]);
    expect(error?.code).toBe("23514");
    expect(await prospectosDe(ejecutivo)).toEqual([]);
  });

  it("un superior no importa a nombre de otro: un ejecutivo_id en la fila se rechaza y lo que importa queda a su nombre", async () => {
    await como(gerente);
    const ajena = { fila: 4, datos: { ...fila(4).datos, ejecutivo_id: ejecutivo.id } };
    const r = await confirmarImportacion([ajena]);
    expect(r.ok).toBe(false);
    expect(await prospectosDe(ejecutivo)).toEqual([]);

    expect(await confirmarImportacion([fila(7)])).toEqual({ ok: true, insertadas: 1 });
    expect((await prospectosDe(gerente)).map((f) => f.ejecutivo_id)).toEqual([gerente.id]);
    expect(await prospectosDe(ejecutivo)).toEqual([]);
  });

  it("un usuario desactivado a media sesión no importa nada", async () => {
    await como(ejecutivo);
    await admin.from("usuarios").update({ activo: false }).eq("id", ejecutivo.id);
    expect((await confirmarImportacion([fila(4)])).ok).toBe(false);
    expect(await prospectosDe(ejecutivo)).toEqual([]);
  });
});

// Decisión h, V-3b (plan C:\dev\informes\cartera_propia_tramo7_v3b_plan.md,
// decisiones a, b y c del 22/12/2026): con un prospecto convertido de verdad
// (pasar_prospecto_a_cliente), confirmarImportacion no inserta una fila con su
// teléfono ni ninguna otra del lote, e indica la fila sin datos del cliente.
// El cliente creado por la conversión se borra aquí mismo (prospectos antes
// que clientes: prospectos.cliente_id es «on delete restrict»), antes de la
// limpieza común de este archivo.
describe("confirmarImportacion: teléfono de un prospecto que ya es cliente (V-3b)", () => {
  async function borrarConversion(u: UsuarioCreado): Promise<void> {
    const prospectos = await admin.from("prospectos").delete().eq("ejecutivo_id", u.id);
    if (prospectos.error) throw new Error(`No se pudieron borrar los prospectos de prueba: ${prospectos.error.message}`);
    const clientes = await admin.from("cartera_clientes").select("id").eq("ejecutivo_id", u.id);
    if (clientes.error) throw new Error(`No se pudieron leer los clientes de prueba: ${clientes.error.message}`);
    const ids = clientes.data.map((c) => c.id as string);
    if (ids.length === 0) return;
    for (const [tabla, columna] of [
      ["cartera_historial_ejecutivo", "cliente_id"],
      ["cartera_inversiones", "cliente_id"],
      ["cartera_clientes", "id"],
    ] as const) {
      const { error } = await admin.from(tabla).delete().in(columna, ids);
      if (error) throw new Error(`No se pudo borrar ${tabla} de prueba: ${error.message}`);
    }
  }

  it("no inserta ninguna fila del lote e indica cuál coincide, sin datos del cliente", async () => {
    try {
      const sesion = await como(ejecutivo);
      const convertido = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, contacto: "5500000499" });
      const conversion = await sesion.rpc("pasar_prospecto_a_cliente", {
        p_prospecto: convertido,
        p_monto: "1000.00",
        p_fecha_vencimiento: "2027-06-30",
        p_fecha_deposito: null,
      });
      if (conversion.error) throw new Error(`Preparación: no se pudo convertir el prospecto de prueba: ${conversion.error.message}`);

      const r = await confirmarImportacion([fila(4), fila(5, { contacto: "5500000499" })]);
      expect(r).toEqual({
        ok: false,
        mensaje: "No se importó ningún prospecto: la fila 5 coincide con un prospecto que ya es cliente; no se puede importar de nuevo.",
        filas: [5],
      });
      expect((await prospectosDe(ejecutivo)).map((p) => p.id)).toEqual([convertido]);
    } finally {
      await borrarConversion(ejecutivo);
    }
  });
});
