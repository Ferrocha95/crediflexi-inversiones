// Decisión h, tramo V-3: los prospectos convertidos salen de los activos, de
// los archivados, del conteo de archivados y de la proyección, y se leen solo
// con la opción «convertidos» (plan C:\dev\informes\cartera_propia_tramo7_v3_plan.md,
// §8 y §8.1; decisiones de Fernando del 22/12/2026). Pruebas primero: se
// escriben antes del código de V-3 y deben fallar porque listarProspectos,
// contarArchivados y listarProspectosElegibles todavía filtran solo por
// archivado_en.
//
// Contrato que se prueba:
// - listarProspectos(cliente, { archivados?, convertidos? }): por omisión
//   excluye los convertidos (decisión 1).
// - Un convertido no aparece en activos ni en archivados, aunque esté
//   archivado; contarArchivados cuenta solo los archivados sin convertir
//   (decisión 2).
// - Con convertidos y archivados a la vez, manda convertidos (decisión 3).
// - listarProspectosElegibles no ofrece convertidos (P-2).
// Datos sintéticos (@rls.test); todo se borra con el administrador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contarArchivados, listarProspectos } from "../../src/servidor/pipeline/consultas";
import { listarProspectosElegibles } from "../../src/servidor/planSemanal/proyeccion";
import { Registro, comoAdmin, type UsuarioCreado } from "./admin";
import { iniciarSesionConFactor } from "./clientes";

const admin = comoAdmin();
const reg = new Registro(admin);

/** Códigos de «la tabla o la columna no existe»: solo los tolera la limpieza. */
const NO_EXISTE = new Set(["PGRST205", "42P01", "42703", "PGRST204"]);

const VENCE = "2027-06-30";
const MONTO = "1000.00";

// Un EJECUTIVO con cuatro prospectos:
//   A  activo (sin archivar ni convertir)
//   R  archivado, sin convertir
//   C  convertido con pasar_prospecto_a_cliente
//   CR convertido y después archivado por su dueño
let ejecutivo: UsuarioCreado;
let sesion: SupabaseClient;
let A: string;
let R: string;
let C: string;
let CR: string;

async function convertir(prospectoId: string): Promise<void> {
  const { error } = await sesion.rpc("pasar_prospecto_a_cliente", {
    p_prospecto: prospectoId,
    p_monto: MONTO,
    p_fecha_vencimiento: VENCE,
    p_fecha_deposito: null,
  });
  if (error) throw new Error(`Preparación: no se pudo convertir el prospecto de prueba: ${error.message}`);
}

beforeAll(async () => {
  const org = await reg.crearOrganizacion("Convertidos");
  const suc = await reg.crearSucursal(org, "Convertidos");
  ejecutivo = await reg.crearUsuario({ sucursalId: suc });
  sesion = await iniciarSesionConFactor(ejecutivo.correo, ejecutivo.contrasena, admin);

  A = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, contacto: "5500000501" });
  R = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, contacto: "5500000502", archivado: true });
  C = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, contacto: "5500000503" });
  CR = await reg.crearProspecto({ ejecutivoId: ejecutivo.id, contacto: "5500000504" });

  await convertir(C);
  await convertir(CR);
  const archivo = await sesion
    .from("prospectos")
    .update({ archivado_en: new Date().toISOString() })
    .eq("id", CR)
    .select("id");
  if (archivo.error || archivo.data?.length !== 1) {
    throw new Error(`Preparación: el dueño no pudo archivar el prospecto convertido: ${archivo.error?.message ?? "0 filas"}`);
  }
}, 180_000);

// Borra prospectos (antes que los clientes: prospectos.cliente_id es «on delete
// restrict») y luego historial, inversiones y clientes de esta corrida.
async function borrar(): Promise<void> {
  if (reg.prospectos.length > 0) {
    const { error } = await admin.from("prospectos").delete().in("id", reg.prospectos);
    if (error) throw new Error(`No se pudieron borrar los prospectos de prueba: ${error.message}`);
    reg.prospectos.length = 0;
  }
  if (reg.usuarios.length === 0) return;
  const clientes = await admin.from("cartera_clientes").select("id").in("ejecutivo_id", reg.usuarios);
  if (clientes.error) {
    if (NO_EXISTE.has(clientes.error.code)) return;
    throw new Error(`No se pudieron leer los clientes de prueba: ${clientes.error.message}`);
  }
  const ids = clientes.data.map((c) => c.id as string);
  if (ids.length === 0) return;
  for (const [tabla, columna] of [
    ["cartera_historial_ejecutivo", "cliente_id"],
    ["cartera_inversiones", "cliente_id"],
    ["cartera_clientes", "id"],
  ] as const) {
    const { error } = await admin.from(tabla).delete().in(columna, ids);
    if (error && !NO_EXISTE.has(error.code)) throw new Error(`No se pudo borrar ${tabla} de prueba: ${error.message}`);
  }
}

afterAll(async () => {
  try {
    await borrar();
  } finally {
    await reg.limpiar();
  }
}, 180_000);

/** Ids de esta corrida, ordenados, para comparar sin depender de otras filas visibles. */
const deEstaCorrida = (ids: readonly string[]): string[] => ids.filter((id) => [A, R, C, CR].includes(id)).sort();
const ordenados = (...ids: string[]): string[] => [...ids].sort();

describe("RC-V3: los convertidos salen de activos, archivados y proyección", () => {
  it("RC-V3-1: por omisión, listarProspectos devuelve los activos sin convertidos, y cada fila trae convertidoEn null", async () => {
    const filas = await listarProspectos(sesion, { archivados: false });
    expect(deEstaCorrida(filas.map((f) => f.id))).toEqual([A]);
    const a = filas.find((f) => f.id === A);
    expect(a?.convertidoEn).toBeNull();
  });

  it("RC-V3-2: con archivados, no aparece el convertido archivado, y contarArchivados no lo cuenta", async () => {
    const filas = await listarProspectos(sesion, { archivados: true });
    expect(deEstaCorrida(filas.map((f) => f.id))).toEqual([R]);
    // El ejecutivo no tiene subordinados: la sesión solo ve sus cuatro
    // prospectos, y el único archivado sin convertir es R.
    expect(await contarArchivados(sesion)).toBe(1);
  });

  it("RC-V3-3: con convertidos devuelve exactamente C y CR, con convertidoEn; con convertidos y archivados, lo mismo", async () => {
    const solo = await listarProspectos(sesion, { convertidos: true });
    expect(deEstaCorrida(solo.map((f) => f.id))).toEqual(ordenados(C, CR));
    for (const f of solo.filter((x) => [C, CR].includes(x.id))) expect(f.convertidoEn).not.toBeNull();
    const ambos = await listarProspectos(sesion, { archivados: true, convertidos: true });
    expect(deEstaCorrida(ambos.map((f) => f.id))).toEqual(ordenados(C, CR));
  });

  it("RC-V3-4: listarProspectosElegibles devuelve A y no ofrece convertidos", async () => {
    const elegibles = await listarProspectosElegibles(sesion, ejecutivo.id);
    expect(deEstaCorrida(elegibles.map((e) => e.id))).toEqual([A]);
  });
});
