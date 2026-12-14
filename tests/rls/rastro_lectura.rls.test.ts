// Rebanada 4, tramo 4 (plan: C:\dev\informes\rebanada4_tramo4_plan.md §4.2,
// P2 del 14/12/2026): la SESIÓN de cada quien lee el rastro de la proyección
// (actualizado_por y actualizado_en de la versión y de sus filas), que usa
// «Último cambio», y RLS decide qué nombres ve:
// - el gerente y el director de la organización leen el nombre del gerente;
// - el ejecutivo no lee la fila de su gerente (sale «otra persona de la cadena
//   de mando» en la pantalla, decisión P2 del tramo 3).
// El administrador solo prepara y limpia; todas las aserciones usan clientes
// con llave publicable e inicio de sesión con segundo factor. Datos sintéticos.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Registro, comoAdmin, type UsuarioCreado } from "./admin";
import { iniciarSesionConFactor } from "./clientes";
import { semanaDelPlan } from "../../src/aplicacion/planSemanal/proyeccion";

const admin = comoAdmin();
const reg = new Registro(admin);
const SEMANA = semanaDelPlan(new Date()).lunes;

let gerente: UsuarioCreado;
let ejecutivo: UsuarioCreado;
let director: UsuarioCreado;
let versionId: string;
let filaId: string;

const como = (u: UsuarioCreado): Promise<SupabaseClient> => iniciarSesionConFactor(u.correo, u.contrasena, admin);

beforeEach(async () => {
  const org = await reg.crearOrganizacion("Rastro");
  const suc = await reg.crearSucursal(org, "Rastro");
  director = await reg.crearUsuario({ sucursalId: suc, rol: "DIRECTOR_REGIONAL" });
  gerente = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE" });
  ejecutivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  const prospecto = await reg.crearProspecto({ ejecutivoId: ejecutivo.id });

  // El ejecutivo crea su versión y su fila; el gerente edita la fila (queda como actualizado_por).
  const e = await como(ejecutivo);
  const v = await e.from("proyeccion_versiones").insert({ semana: SEMANA }).select("id").single();
  if (v.error) throw new Error(`No se pudo crear la versión: ${v.error.message}`);
  versionId = (v.data as { id: string }).id;
  const f = await e
    .from("proyeccion_filas")
    .insert({ version_id: versionId, prospecto_id: prospecto, fecha: SEMANA, cantidad: "2000", cierre: 30 })
    .select("id")
    .single();
  if (f.error) throw new Error(`No se pudo crear la fila: ${f.error.message}`);
  filaId = (f.data as { id: string }).id;
  const edicion = await (await como(gerente)).from("proyeccion_filas").update({ cierre: 50 }).eq("id", filaId).select("id");
  if (edicion.error || edicion.data?.length !== 1) throw new Error(`El gerente no pudo editar la fila: ${edicion.error?.message ?? "0 filas"}`);
});

afterEach(async () => {
  let errorProyecciones: string | null = null;
  try {
    if (reg.usuarios.length > 0) {
      const { error } = await admin.from("proyeccion_versiones").delete().in("ejecutivo_id", reg.usuarios);
      if (error) errorProyecciones = error.message;
    }
  } finally {
    await reg.limpiar();
  }
  if (errorProyecciones !== null) throw new Error(`No se pudieron borrar las proyecciones de prueba: ${errorProyecciones}`);
});

describe("rastro: la sesión lee quién hizo cada cambio", () => {
  it.each([
    ["el gerente", () => gerente],
    ["el ejecutivo", () => ejecutivo],
    ["el director", () => director],
  ])("%s lee actualizado_por y actualizado_en de la versión y de la fila, sin error", async (_quien, usuario) => {
    const c = await como(usuario());
    const version = await c.from("proyeccion_versiones").select("actualizado_por, actualizado_en").eq("id", versionId).single();
    expect(version.error).toBeNull();
    expect(version.data).toMatchObject({ actualizado_por: ejecutivo.id });
    expect(typeof (version.data as { actualizado_en: unknown }).actualizado_en).toBe("string");

    const fila = await c.from("proyeccion_filas").select("actualizado_por, actualizado_en").eq("id", filaId).single();
    expect(fila.error).toBeNull();
    expect(fila.data).toMatchObject({ actualizado_por: gerente.id });
    expect(typeof (fila.data as { actualizado_en: unknown }).actualizado_en).toBe("string");
  });

  it("el gerente y el director leen el nombre del gerente; el ejecutivo no (0 filas, sin error)", async () => {
    const leerNombre = async (u: UsuarioCreado) => {
      const r = await (await como(u)).from("usuarios").select("id, nombre").in("id", [gerente.id]);
      expect(r.error).toBeNull();
      return r.data ?? [];
    };
    expect(await leerNombre(gerente)).toHaveLength(1);
    expect(await leerNombre(director)).toHaveLength(1);
    expect(await leerNombre(ejecutivo)).toEqual([]);
  });
});
