// Decisión h: pasar un prospecto a cliente, folio por organización y
// cartera_clientes.organizacion_id (plan C:\dev\informes\cartera_propia_tramo7_plan.md
// §2 y §3.2). Pruebas primero: se escriben antes de la migración y deben fallar
// porque la función, las columnas y la unicidad nueva todavía no existen.
//
// Contrato que se prueba (decisiones de Fernando del 21/12/2026):
// - public.pasar_prospecto_a_cliente(p_prospecto, p_monto, p_fecha_vencimiento,
//   p_fecha_deposito) crea el cliente con su primera inversión y marca el
//   prospecto (convertido_en, cliente_id) en una sola transacción. Devuelve
//   cliente_id y folio.
// - Solo el dueño EJECUTIVO o EXTERNO, con sesión aal2 y activo; un prospecto
//   archivado o ya convertido no se convierte (23514). Sin permiso: 42501.
// - El folio sigue siendo el número como texto (CAR- solo se muestra en
//   pantalla) y se numera por organización, sin reiniciarse.
// - cartera_clientes.organizacion_id la pone la base, nadie la manda ni la cambia.
// - Unicidad: (organizacion_id, folio) en lugar de folio sola.
// - La lectura del director sigue siendo su cadena, no toda la organización.
// RC-15 es una prueba de GUARDA declarada en el plan: pasa desde la fase roja.
// RC-16 a RC-20 (V-5, plan C:\dev\informes\cartera_propia_tramo7_v5_plan.md §2):
// public.cliente_tiene_origen(p_cliente) responde si el cliente viene de un
// prospecto, con los mismos controles que privado.cliente_tiene_origen. Se
// escriben antes de su migración y deben fallar porque la función no existe.
// Datos sintéticos (@rls.test); todo se borra con el administrador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Registro, comoAdmin, sufijo, type UsuarioCreado } from "./admin";
import { CHECK_VIOLADO, PERMISO_DENEGADO } from "./ayudas";
import { consultarCatalogo } from "./catalogo";
import { comoAnonimo, iniciarSesion, iniciarSesionConFactor } from "./clientes";
import { MARCA } from "./fixtures";

const admin = comoAdmin();
const reg = new Registro(admin);

/** Códigos de «la tabla o la columna no existe»: solo los tolera la limpieza. */
const NO_EXISTE = new Set(["PGRST205", "42P01", "42703", "PGRST204"]);

const VENCE = "2027-06-30";
const MONTO = "25000.50";

// Organización A:
//   director ── gerente ─┬─ ejecutivo ── externo
//                        └─ companero
//   gerente3 (sin jefe) ── ejecutivo3   (misma organización, fuera de la cadena del director)
//   inactivo (ejecutivo de gerente, desactivado)
// Organización B: ajeno (ejecutivo).
let orgA: string;
let orgB: string;
let director: UsuarioCreado;
let gerente: UsuarioCreado;
let gerente3: UsuarioCreado;
let ejecutivo: UsuarioCreado;
let companero: UsuarioCreado;
let ejecutivo3: UsuarioCreado;
let externo: UsuarioCreado;
let inactivo: UsuarioCreado;
let ajeno: UsuarioCreado;

const sesiones = new Map<string, SupabaseClient>();
async function como(u: UsuarioCreado): Promise<SupabaseClient> {
  let s = sesiones.get(u.id);
  if (s === undefined) {
    s = await iniciarSesionConFactor(u.correo, u.contrasena, admin);
    sesiones.set(u.id, s);
  }
  return s;
}

beforeAll(async () => {
  orgA = await reg.crearOrganizacion("Conversion");
  const suc = await reg.crearSucursal(orgA, "Conversion");
  director = await reg.crearUsuario({ sucursalId: suc, rol: "DIRECTOR_REGIONAL" });
  gerente = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE", jefeId: director.id });
  gerente3 = await reg.crearUsuario({ sucursalId: suc, rol: "GERENTE" });
  ejecutivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  companero = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id });
  ejecutivo3 = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente3.id });
  externo = await reg.crearUsuario({ sucursalId: suc, rol: "EXTERNO", jefeId: ejecutivo.id });
  inactivo = await reg.crearUsuario({ sucursalId: suc, jefeId: gerente.id, activo: false });
  orgB = await reg.crearOrganizacion("Conversion Ajena");
  ajeno = await reg.crearUsuario({ sucursalId: await reg.crearSucursal(orgB, "Conversion Ajena") });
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

afterEach(borrar);
afterAll(async () => {
  try {
    await borrar();
  } finally {
    await reg.limpiar();
  }
}, 180_000);

const prospectoDe = (u: UsuarioCreado, opciones: { archivado?: boolean; contacto?: string } = {}) =>
  reg.crearProspecto({ ejecutivoId: u.id, contacto: opciones.contacto ?? "5500000401", archivado: opciones.archivado });

/** Llama a la función de conversión con la sesión `quien`. */
async function convertir(quien: SupabaseClient, prospectoId: string, monto = MONTO) {
  return quien.rpc("pasar_prospecto_a_cliente", {
    p_prospecto: prospectoId,
    p_monto: monto,
    p_fecha_vencimiento: VENCE,
    p_fecha_deposito: null,
  });
}

/** La función devuelve una fila { cliente_id, folio } (o un arreglo con ella). */
function resultado(data: unknown): { cliente_id: string; folio: string } {
  const fila = (Array.isArray(data) ? data[0] : data) as { cliente_id?: string; folio?: string } | null;
  if (!fila?.cliente_id) throw new Error(`La función no devolvió cliente_id: ${JSON.stringify(data)}`);
  return { cliente_id: fila.cliente_id, folio: String(fila.folio) };
}

/** Clientes de `dueno`, leídos con el administrador. */
async function clientesDe(dueno: UsuarioCreado): Promise<number> {
  const { count, error } = await admin.from("cartera_clientes").select("id", { count: "exact", head: true }).eq("ejecutivo_id", dueno.id);
  if (error) throw new Error(`No se pudieron contar los clientes: ${error.message}`);
  return count ?? 0;
}

/** Marca de conversión del prospecto, leída con el administrador. */
async function marca(prospectoId: string): Promise<{ convertido_en: string | null; cliente_id: string | null }> {
  const { data, error } = await admin.from("prospectos").select("convertido_en, cliente_id").eq("id", prospectoId).single();
  if (error) throw new Error(`No se pudo leer la marca del prospecto: ${error.message}`);
  return data as { convertido_en: string | null; cliente_id: string | null };
}

/** Cliente creado por el administrador a nombre de `dueno`. Devuelve id y folio. */
async function clienteDe(dueno: UsuarioCreado): Promise<{ id: string; folio: string }> {
  const { data, error } = await admin
    .from("cartera_clientes")
    .insert({ ejecutivo_id: dueno.id, nombre: `Cliente Sintético ${sufijo()} ${MARCA}`, telefono: "5500000402" })
    .select("id, folio")
    .single();
  if (error) throw new Error(`No se pudo crear el cliente de prueba: ${error.message}`);
  return { id: data.id as string, folio: data.folio as string };
}

describe("conversión: el dueño pasa su prospecto a cliente", () => {
  it("RC-1: el EJECUTIVO dueño convierte su prospecto con su primera inversión, y todo queda ligado", async () => {
    const p = await prospectoDe(ejecutivo, { contacto: "5500000411" });
    const { data, error } = await convertir(await como(ejecutivo), p);
    expect(error).toBeNull();
    const r = resultado(data);
    expect(r.folio).toMatch(/^[0-9]+$/); // en la base es el número; CAR- solo en pantalla

    const cliente = await admin.from("cartera_clientes").select("ejecutivo_id, nombre, telefono, folio, organizacion_id").eq("id", r.cliente_id).single();
    expect(cliente.error).toBeNull();
    const prospecto = await admin.from("prospectos").select("nombre, contacto").eq("id", p).single();
    expect(cliente.data).toMatchObject({ ejecutivo_id: ejecutivo.id, nombre: prospecto.data?.nombre, telefono: "5500000411", folio: r.folio, organizacion_id: orgA });

    const inv = await admin.from("cartera_inversiones").select("monto::text, fecha_vencimiento").eq("cliente_id", r.cliente_id);
    expect(inv.error).toBeNull();
    expect(inv.data?.map((i) => [String(i.monto), i.fecha_vencimiento])).toEqual([["25000.50", VENCE]]);

    const hist = await admin.from("cartera_historial_ejecutivo").select("origen, cambiado_por").eq("cliente_id", r.cliente_id);
    expect(hist.data).toEqual([{ origen: "ALTA", cambiado_por: ejecutivo.id }]);

    const m = await marca(p);
    expect(m.cliente_id).toBe(r.cliente_id);
    expect(m.convertido_en).not.toBeNull();
  });

  it("RC-2: el EXTERNO dueño convierte el suyo", async () => {
    const p = await prospectoDe(externo);
    const { data, error } = await convertir(await como(externo), p);
    expect(error).toBeNull();
    expect((await marca(p)).cliente_id).toBe(resultado(data).cliente_id);
    expect(await clientesDe(externo)).toBe(1);
  });
});

describe("conversión: quién no puede", () => {
  it("RC-3: un ejecutivo no convierte el prospecto de otro, y no se crea nada", async () => {
    const p = await prospectoDe(ejecutivo);
    const { error } = await convertir(await como(companero), p);
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(await clientesDe(companero)).toBe(0);
    expect(await clientesDe(ejecutivo)).toBe(0);
    expect(await marca(p)).toEqual({ convertido_en: null, cliente_id: null });
  });

  it("RC-4: el GERENTE no convierte su propio prospecto ni los de su cadena", async () => {
    const propio = await prospectoDe(gerente);
    const deSuCadena = await prospectoDe(ejecutivo);
    const yo = await como(gerente);
    expect((await convertir(yo, propio)).error?.code).toBe(PERMISO_DENEGADO);
    expect((await convertir(yo, deSuCadena)).error?.code).toBe(PERMISO_DENEGADO);
    expect(await clientesDe(gerente)).toBe(0);
    expect(await clientesDe(ejecutivo)).toBe(0);
  });

  it("RC-5: el mismo prospecto no se convierte dos veces; queda un solo cliente", async () => {
    const p = await prospectoDe(ejecutivo);
    const yo = await como(ejecutivo);
    const primero = await convertir(yo, p);
    expect(primero.error).toBeNull();
    const segundo = await convertir(yo, p);
    expect(segundo.error?.code).toBe(CHECK_VIOLADO);
    expect(segundo.error?.message ?? "").toMatch(/convertido/i);
    expect(await clientesDe(ejecutivo)).toBe(1);
  });

  it("RC-6: un prospecto archivado no se convierte", async () => {
    const p = await prospectoDe(ejecutivo, { archivado: true });
    const { error } = await convertir(await como(ejecutivo), p);
    expect(error?.code).toBe(CHECK_VIOLADO);
    expect(error?.message ?? "").toMatch(/archivado/i);
    expect(await clientesDe(ejecutivo)).toBe(0);
  });

  it("RC-7: todo o nada: con monto 0 falla la inversión, no queda cliente y el prospecto no se marca", async () => {
    const p = await prospectoDe(ejecutivo);
    const { error } = await convertir(await como(ejecutivo), p, "0");
    expect(error?.code).toBe(CHECK_VIOLADO);
    expect(await clientesDe(ejecutivo)).toBe(0);
    expect(await marca(p)).toEqual({ convertido_en: null, cliente_id: null });
  });

  it("RC-10: con sesión aal1 o con el usuario inactivo no se convierte", async () => {
    const p = await prospectoDe(ejecutivo);
    const sinFactor = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    expect((await convertir(sinFactor, p)).error?.code).toBe(PERMISO_DENEGADO);
    const pInactivo = await prospectoDe(inactivo);
    const sesionInactivo = await iniciarSesion(inactivo.correo, inactivo.contrasena);
    expect((await convertir(sesionInactivo, pInactivo)).error?.code).toBe(PERMISO_DENEGADO);
    expect(await clientesDe(ejecutivo)).toBe(0);
    expect(await clientesDe(inactivo)).toBe(0);
  });

  it("RC-11: un usuario de otra organización no convierte ni ve el vínculo", async () => {
    const p = await prospectoDe(ejecutivo);
    const fuera = await como(ajeno);
    expect((await convertir(fuera, p)).error?.code).toBe(PERMISO_DENEGADO);
    const visto = await fuera.from("prospectos").select("id, cliente_id, convertido_en").eq("id", p);
    expect(visto.error).toBeNull();
    expect(visto.data).toEqual([]);
    expect(await clientesDe(ajeno)).toBe(0);
  });
});

describe("folio por organización y candados de las columnas nuevas", () => {
  it("RC-8: el folio se numera por organización (A no le pasa su numeración a B); sigue siendo el número y nadie lo manda", async () => {
    const a1 = await clienteDe(ejecutivo);
    const a2 = await clienteDe(companero);
    const b1 = await clienteDe(ajeno);
    for (const f of [a1.folio, a2.folio, b1.folio]) expect(f).toMatch(/^[0-9]+$/);
    expect(BigInt(a2.folio)).toBeGreaterThan(BigInt(a1.folio));
    // Con una sola secuencia global, B seguiría los números de A. Por organización, no.
    expect(BigInt(b1.folio)).toBeLessThan(BigInt(a2.folio));
    const conFolio = await (await como(ejecutivo)).from("cartera_clientes").insert({ nombre: `Cliente Sintético ${sufijo()} ${MARCA}`, telefono: "5500000403", folio: "999" });
    expect(conFolio.error?.code).toBe(PERMISO_DENEGADO);
  });

  it("RC-9: nadie cambia convertido_en, cliente_id ni organizacion_id con update directo: ni el dueño, ni el administrador, ni el service_role", async () => {
    const p = await prospectoDe(ejecutivo);
    const c = await clienteDe(ejecutivo);
    const yo = await como(ejecutivo);
    expect((await yo.from("prospectos").update({ convertido_en: new Date().toISOString() }).eq("id", p)).error?.code).toBe(PERMISO_DENEGADO);
    expect((await yo.from("prospectos").update({ cliente_id: c.id }).eq("id", p)).error?.code).toBe(PERMISO_DENEGADO);
    expect((await yo.from("cartera_clientes").update({ organizacion_id: orgB }).eq("id", c.id)).error?.code).toBe(PERMISO_DENEGADO);
    // El administrador de la app usa la llave de servicio: tampoco puede.
    expect((await admin.from("prospectos").update({ cliente_id: c.id }).eq("id", p)).error?.code).toBe(PERMISO_DENEGADO);
    expect((await admin.from("prospectos").update({ convertido_en: null }).eq("id", p)).error?.code).toBe(PERMISO_DENEGADO);
    expect((await admin.from("cartera_clientes").update({ organizacion_id: orgB }).eq("id", c.id)).error?.code).toBe(PERMISO_DENEGADO);
  });

  it("RC-12: relleno: todos los clientes tienen la organización de su ejecutivo, ninguno nulo, y la columna es NOT NULL", async () => {
    await clienteDe(ejecutivo);
    const nula = consultarCatalogo(
      "select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'cartera_clientes' and column_name = 'organizacion_id'",
    );
    expect(nula).toEqual([["NO"]]);
    const distintos = consultarCatalogo(
      "select count(*) from public.cartera_clientes c join public.usuarios u on u.id = c.ejecutivo_id join public.sucursales s on s.id = u.sucursal_id where c.organizacion_id is distinct from s.organizacion_id",
    );
    expect(distintos).toEqual([["0"]]);
  });

  it("RC-13: la unicidad del folio es (organizacion_id, folio) y ya no folio sola", () => {
    const unicas = consultarCatalogo(
      "select string_agg(a.attname, ',' order by k.ord) from pg_constraint c cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum where c.conrelid = 'public.cartera_clientes'::regclass and c.contype = 'u' group by c.oid order by 1",
    ).map((f) => f[0]);
    expect(unicas).toContain("organizacion_id,folio");
    expect(unicas).not.toContain("folio");
  });

  it("RC-14: alta: quien manda organizacion_id recibe 42501; sin mandarla, la base pone la del ejecutivo", async () => {
    const yo = await como(ejecutivo);
    for (const org of [orgA, orgB]) {
      const r = await yo.from("cartera_clientes").insert({ nombre: `Cliente Sintético ${sufijo()} ${MARCA}`, telefono: "5500000404", organizacion_id: org });
      expect(r.error?.code, org === orgA ? "la propia" : "la ajena").toBe(PERMISO_DENEGADO);
    }
    const bien = await yo.from("cartera_clientes").insert({ nombre: `Cliente Sintético ${sufijo()} ${MARCA}`, telefono: "5500000405" }).select("organizacion_id").single();
    expect(bien.error).toBeNull();
    expect(bien.data?.organizacion_id).toBe(orgA);
  });

  it("RC-15 (guarda): el director no lee los clientes de un ejecutivo de su organización que no está en su cadena", async () => {
    const fueraDeSuCadena = await clienteDe(ejecutivo3);
    const { data, error } = await (await como(director)).from("cartera_clientes").select("id").eq("id", fueraDeSuCadena.id);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

/** Llama a public.cliente_tiene_origen con la sesión `quien`. */
async function tieneOrigen(quien: SupabaseClient, clienteId: string) {
  return quien.rpc("cliente_tiene_origen", { p_cliente: clienteId });
}

/** Cliente que viene de un prospecto de `dueno`, convertido con su propia sesión. */
async function clienteConvertidoDe(dueno: UsuarioCreado): Promise<string> {
  const { data, error } = await convertir(await como(dueno), await prospectoDe(dueno));
  if (error) throw new Error(`No se pudo convertir el prospecto de prueba: ${error.message}`);
  return resultado(data).cliente_id;
}

describe("origen del cliente: public.cliente_tiene_origen", () => {
  it("RC-16: el dueño, con sesión aal2, recibe true por un cliente que viene de su prospecto", async () => {
    const c = await clienteConvertidoDe(ejecutivo);
    const { data, error } = await tieneOrigen(await como(ejecutivo), c);
    expect(error).toBeNull();
    expect(data).toBe(true);
  });

  it("RC-17: un cliente que no viene de un prospecto da false", async () => {
    const c = await clienteDe(ejecutivo);
    const { data, error } = await tieneOrigen(await como(ejecutivo), c.id);
    expect(error).toBeNull();
    expect(data).toBe(false);
  });

  it("RC-18: con sesión aal1 el dueño recibe false, sin error", async () => {
    const c = await clienteConvertidoDe(ejecutivo);
    const sinFactor = await iniciarSesion(ejecutivo.correo, ejecutivo.contrasena);
    const { data, error } = await tieneOrigen(sinFactor, c);
    expect(error).toBeNull();
    expect(data).toBe(false);
  });

  it("RC-19: otro ejecutivo, una cadena distinta de la misma organización y otra organización reciben false", async () => {
    const c = await clienteConvertidoDe(ejecutivo);
    for (const [quien, nombre] of [
      [companero, "otro ejecutivo del mismo gerente"],
      [gerente3, "gerente de otra cadena"],
      [ejecutivo3, "ejecutivo de otra cadena"],
      [ajeno, "otra organización"],
    ] as const) {
      const { data, error } = await tieneOrigen(await como(quien), c);
      expect(error, nombre).toBeNull();
      expect(data, nombre).toBe(false);
    }
  });

  it("RC-20: anon no puede ejecutar la función", async () => {
    const c = await clienteConvertidoDe(ejecutivo);
    const { data, error } = await tieneOrigen(comoAnonimo(), c);
    expect(error?.code).toBe(PERMISO_DENEGADO);
    expect(data).toBeNull();
  });
});
