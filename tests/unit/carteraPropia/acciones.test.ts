import { beforeEach, describe, expect, it, vi } from "vitest";
import { Decimal } from "../../../src/domain/comun/decimal";

// Rebanada 7, tramo 3 (U-9 del plan, C:\dev\informes\cartera_propia_plan.md
// §5, §6.2 y §7): acciones del servidor de la cartera propia
// (src/app/(app)/clientes/acciones.ts) y sus lecturas
// (src/servidor/carteraPropia/lecturas.ts).
//   - Cada acción repite el guardia de host, exige sesión y revisa el rol en el
//     servidor: solo EJECUTIVO y EXTERNO escriben (decisión e); gerente y
//     director solo leen su cadena.
//   - Valida todo lo recibido antes de la base. Nunca manda ejecutivo_id ni
//     folio (los pone la base); el monto viaja como texto, nunca como number.
//   - Nadie borra: archivar es un update de archivado_en, y solo el dueño.
//   - Si la base responde 23514 o 42501, el usuario ve un mensaje en español,
//     sin «relation», «violates», nombres de restricciones ni SQL.
// Cliente de Supabase simulado; datos sintéticos.
// import() dinámico: mientras no existan los módulos, cada prueba falla por
// «módulo no encontrado».

interface Consulta {
  tabla: string;
  operacion: "select" | "insert" | "update" | "delete" | "rpc" | null;
  columnas: string | null;
  filtros: Record<string, unknown>;
  carga: unknown;
  una: boolean;
}
type Respuesta = { data: unknown; error: unknown };

const estado = vi.hoisted(() => ({
  host: "localhost:3000" as string | null,
  usuario: null as null | Record<string, unknown>,
  llamadasBase: 0,
  consultas: [] as Consulta[],
  responder: ((): Respuesta => ({ data: null, error: null })) as (c: Consulta) => Respuesta,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(estado.host === null ? {} : { host: estado.host }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("server-only", () => ({}));
vi.mock("../../../src/servidor/sesion", () => ({ usuarioActual: async () => estado.usuario }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => {
    estado.llamadasBase += 1;
    return clienteSimulado();
  },
}));

const acciones = () => import("../../../src/app/(app)/clientes/acciones");
const lecturas = () => import("../../../src/servidor/carteraPropia/lecturas");

// ---------------------------------------------------------------------------
// Cliente simulado (mismo patrón que tests/unit/planSemanal/accionesEquipo.test.ts)
// ---------------------------------------------------------------------------

function clienteSimulado() {
  const consulta = (tabla: string, operacion: Consulta["operacion"] = null, carga: unknown = null) => {
    const c: Consulta = { tabla, operacion, columnas: null, filtros: {}, carga, una: false };
    const q = {
      select(columnas?: string) {
        if (c.operacion === null) {
          c.operacion = "select";
          c.columnas = columnas ?? "*";
        }
        return q;
      },
      insert(v: unknown) {
        c.operacion = "insert";
        c.carga = v;
        return q;
      },
      update(v: unknown) {
        c.operacion = "update";
        c.carga = v;
        return q;
      },
      delete() {
        c.operacion = "delete";
        return q;
      },
      eq(col: string, v: unknown) {
        c.filtros[col] = v;
        return q;
      },
      neq(col: string, v: unknown) {
        c.filtros[`!${col}`] = v;
        return q;
      },
      is(col: string, v: unknown) {
        c.filtros[`is ${col}`] = v;
        return q;
      },
      in(col: string, v: unknown) {
        c.filtros[`in ${col}`] = v;
        return q;
      },
      order() {
        return q;
      },
      limit() {
        return q;
      },
      single() {
        c.una = true;
        return q;
      },
      maybeSingle() {
        c.una = true;
        return q;
      },
      then<T>(resolver: (r: Respuesta) => T, rechazar?: (e: unknown) => unknown) {
        estado.consultas.push(c);
        const r = estado.responder(c);
        const data = c.una && Array.isArray(r.data) ? (r.data[0] ?? null) : r.data;
        return Promise.resolve({ data, error: r.error }).then(resolver, rechazar);
      },
    };
    return q;
  };
  return {
    from: (tabla: string) => consulta(tabla),
    rpc: (funcion: string, args: unknown) => consulta(funcion, "rpc", args),
  };
}

// ---------------------------------------------------------------------------
// Mundo sintético
// ---------------------------------------------------------------------------

const YO = "e1000000-0000-4000-8000-000000000001"; // ejecutivo dueño
const OTRO = "e2000000-0000-4000-8000-000000000002"; // otro ejecutivo
const C_MIO = "c1000000-0000-4000-8000-000000000001";
const C_ARCHIVADO = "c2000000-0000-4000-8000-000000000002";
const C_OTRO = "c3000000-0000-4000-8000-000000000003";
const C_NUEVO = "c4000000-0000-4000-8000-000000000004";
const INV = "f1000000-0000-4000-8000-000000000001";

const usuario = (rol: string, extra: Record<string, unknown> = {}) => ({
  id: YO,
  authId: "a-1",
  nombre: "Usuario Sintético",
  rol,
  sucursal: { id: "s-1", nombre: "Sucursal Sintética" },
  sistemas: false,
  ...extra,
});

const CLIENTES: Record<string, { id: string; ejecutivo_id: string; archivado_en: string | null }> = {
  [C_MIO]: { id: C_MIO, ejecutivo_id: YO, archivado_en: null },
  [C_ARCHIVADO]: { id: C_ARCHIVADO, ejecutivo_id: YO, archivado_en: "2026-12-01T12:00:00Z" },
  [C_OTRO]: { id: C_OTRO, ejecutivo_id: OTRO, archivado_en: null },
};

/** Respuestas normales: lee clientes por id; insert y update devuelven la fila. */
function mundo(c: Consulta): Respuesta {
  if (c.operacion === "select" && c.tabla === "cartera_clientes" && typeof c.filtros.id === "string") {
    const fila = CLIENTES[c.filtros.id];
    return { data: fila ? [fila] : [], error: null };
  }
  if (c.operacion === "insert") return { data: [{ id: c.tabla === "cartera_clientes" ? C_NUEVO : INV }], error: null };
  if (c.operacion === "update") return { data: [{ id: (c.filtros.id as string) ?? C_MIO }], error: null };
  return { data: [], error: null };
}

const clienteValido = { nombre: "Cliente Sintético Uno", telefono: "5500000101", notas: "" };
const inversionValida = { monto: "100000.50", fechaVencimiento: "2027-03-01", fechaDeposito: null };

/** Ningún mensaje para la persona trae texto técnico. */
const TECNICO = /relation|violates|check_violation|constraint|23514|42501|PGRST|cartera_|sql|null/i;

const escrituras = () => estado.consultas.filter((c) => c.operacion === "insert" || c.operacion === "update" || c.operacion === "delete");

beforeEach(() => {
  estado.host = "localhost:3000";
  estado.usuario = usuario("EJECUTIVO");
  estado.llamadasBase = 0;
  estado.consultas = [];
  estado.responder = mundo;
});

type Acciones = Awaited<ReturnType<typeof acciones>>;
const LLAMADAS: Record<string, (a: Acciones) => Promise<{ ok: boolean; mensaje?: string }>> = {
  crearCliente: (a) => a.crearCliente(clienteValido),
  editarCliente: (a) => a.editarCliente(C_MIO, clienteValido),
  archivarCliente: (a) => a.archivarCliente(C_MIO),
  crearInversion: (a) => a.crearInversion(C_MIO, inversionValida),
  archivarInversion: (a) => a.archivarInversion(INV),
};

// ---------------------------------------------------------------------------
// Guardia de host, sesión y rol, antes de la base
// ---------------------------------------------------------------------------

describe.each(Object.entries(LLAMADAS))("acción %s", (_nombre, llamar) => {
  it("con un Host que no es local responde el mensaje del guardia sin tocar la base", async () => {
    const { MENSAJE_HOST_NO_AUTORIZADO } = await import("../../../src/servidor/guardiaHost");
    estado.host = "crediflexi.example";
    expect(await llamar(await acciones())).toMatchObject({ ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO });
    expect(estado.llamadasBase).toBe(0);
  });

  it("sin usuario activo responde que la sesión expiró", async () => {
    const { MENSAJE_SESION_EXPIRADA } = await import("../../../src/componentes/acceso/textos");
    estado.usuario = null;
    expect(await llamar(await acciones())).toMatchObject({ ok: false, mensaje: MENSAJE_SESION_EXPIRADA });
    expect(estado.llamadasBase).toBe(0);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL", "ADMIN", "", "ejecutivo"])("con rol %j (sin cartera propia) se niega en el servidor, sin tocar la base", async (rol) => {
    estado.usuario = usuario(rol, { sistemas: true });
    const r = await llamar(await acciones());
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/permiso|clientes propios/i);
    expect(r.mensaje).not.toMatch(TECNICO);
    expect(estado.llamadasBase).toBe(0);
  });
});

describe("el externo también tiene cartera propia", () => {
  it("crearCliente con rol EXTERNO llega a la base y guarda", async () => {
    estado.usuario = usuario("EXTERNO");
    expect(await (await acciones()).crearCliente(clienteValido)).toEqual({ ok: true, id: C_NUEVO });
  });
});

// ---------------------------------------------------------------------------
// Validación antes de la base
// ---------------------------------------------------------------------------

describe("validación antes de la base", () => {
  it("crearCliente con un teléfono inválido devuelve el error por campo y no toca la base", async () => {
    const r = await (await acciones()).crearCliente({ ...clienteValido, telefono: "123" });
    expect(r).toMatchObject({ ok: false, errores: { telefono: expect.stringMatching(/10 dígitos/) } });
    expect(estado.llamadasBase).toBe(0);
  });

  it("crearCliente con una CLABE en las notas devuelve el error por campo y no toca la base", async () => {
    const r = await (await acciones()).crearCliente({ ...clienteValido, notas: "Cuenta 002180701234567891" });
    expect(r).toMatchObject({ ok: false, errores: { notas: expect.stringMatching(/CLABE/) } });
    expect(estado.llamadasBase).toBe(0);
  });

  it.each([
    ["no es un objeto", "texto"],
    ["null", null],
    ["con ejecutivo_id (nadie escribe a nombre de otro)", { ...clienteValido, ejecutivo_id: OTRO }],
    ["con folio (lo asigna la base)", { ...clienteValido, folio: "123" }],
    ["con una clave de más", { ...clienteValido, rfc: "x" }],
    ["sin teléfono", { nombre: "Cliente Sintético", notas: "" }],
  ])("crearCliente rechaza una entrada %s sin tocar la base", async (_n, entrada) => {
    const r = await (await acciones()).crearCliente(entrada);
    expect(r.ok).toBe(false);
    expect(r.mensaje).not.toMatch(TECNICO);
    expect(estado.llamadasBase).toBe(0);
  });

  it("editarCliente no acepta ejecutivo_id ni folio en la entrada", async () => {
    const a = await acciones();
    expect((await a.editarCliente(C_MIO, { ...clienteValido, ejecutivo_id: OTRO })).ok).toBe(false);
    expect((await a.editarCliente(C_MIO, { ...clienteValido, folio: "9" })).ok).toBe(false);
    expect(estado.llamadasBase).toBe(0);
  });

  it.each([
    ["editarCliente", (a: Acciones) => a.editarCliente("no-es-uuid", clienteValido)],
    ["archivarCliente", (a: Acciones) => a.archivarCliente(42)],
    ["crearInversion", (a: Acciones) => a.crearInversion(null, inversionValida)],
    ["archivarInversion", (a: Acciones) => a.archivarInversion("abc")],
  ])("%s con un id inválido no toca la base", async (_n, llamar) => {
    const r = await llamar(await acciones());
    expect(r.ok).toBe(false);
    expect(r.mensaje).not.toMatch(TECNICO);
    expect(estado.llamadasBase).toBe(0);
  });

  it.each(["0", "-1", "abc", "1,000", "1.234"])("crearInversion con monto %j devuelve el error del monto y no toca la base", async (monto) => {
    const r = await (await acciones()).crearInversion(C_MIO, { ...inversionValida, monto });
    expect(r).toMatchObject({ ok: false, errores: { monto: expect.stringMatching(/monto/i) } });
    expect(estado.llamadasBase).toBe(0);
  });

  it("crearInversion con una fecha de vencimiento que no existe no toca la base", async () => {
    const r = await (await acciones()).crearInversion(C_MIO, { ...inversionValida, fechaVencimiento: "2027-02-30" });
    expect(r).toMatchObject({ ok: false, errores: { fechaVencimiento: expect.stringMatching(/vencimiento/i) } });
    expect(estado.llamadasBase).toBe(0);
  });

  it("crearInversion no acepta un número como monto (solo texto)", async () => {
    const r = await (await acciones()).crearInversion(C_MIO, { ...inversionValida, monto: 100000.5 });
    expect(r.ok).toBe(false);
    expect(estado.llamadasBase).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Lo que se manda a la base
// ---------------------------------------------------------------------------

describe("lo que se escribe en la base", () => {
  it("crearCliente inserta solo nombre, teléfono y notas: sin ejecutivo_id ni folio", async () => {
    expect(await (await acciones()).crearCliente({ ...clienteValido, nombre: "  Cliente Sintético Uno  " })).toEqual({ ok: true, id: C_NUEVO });
    const [alta] = escrituras();
    expect(alta).toMatchObject({ tabla: "cartera_clientes", operacion: "insert" });
    expect(alta.carga).toEqual({ nombre: "Cliente Sintético Uno", telefono: "5500000101", notas: "" });
  });

  it("crearInversion manda el monto como texto con 2 decimales, sin number", async () => {
    expect(await (await acciones()).crearInversion(C_MIO, inversionValida)).toEqual({ ok: true, id: INV });
    const [alta] = escrituras();
    expect(alta).toMatchObject({ tabla: "cartera_inversiones", operacion: "insert" });
    expect(alta.carga).toEqual({ cliente_id: C_MIO, monto: "100000.50", fecha_vencimiento: "2027-03-01", fecha_deposito: null });
    expect(typeof (alta.carga as { monto: unknown }).monto).toBe("string");
  });

  it("editarCliente del dueño actualiza solo nombre, teléfono y notas de ese cliente", async () => {
    expect(await (await acciones()).editarCliente(C_MIO, { ...clienteValido, notas: "Llamar el lunes" })).toEqual({ ok: true, id: C_MIO });
    const [cambio] = escrituras();
    expect(cambio).toMatchObject({ tabla: "cartera_clientes", operacion: "update", filtros: expect.objectContaining({ id: C_MIO }) });
    expect(cambio.carga).toEqual({ nombre: "Cliente Sintético Uno", telefono: "5500000101", notas: "Llamar el lunes" });
  });

  it("archivarCliente del dueño es un update de archivado_en, nunca un delete", async () => {
    expect(await (await acciones()).archivarCliente(C_MIO)).toEqual({ ok: true, id: C_MIO });
    const [cambio] = escrituras();
    expect(cambio).toMatchObject({ tabla: "cartera_clientes", operacion: "update" });
    expect(Object.keys(cambio.carga as object)).toEqual(["archivado_en"]);
  });

  it("archivarInversion es un update de archivado_en, nunca un delete", async () => {
    expect(await (await acciones()).archivarInversion(INV)).toEqual({ ok: true, id: INV });
    const [cambio] = escrituras();
    expect(cambio).toMatchObject({ tabla: "cartera_inversiones", operacion: "update", filtros: expect.objectContaining({ id: INV }) });
    expect(Object.keys(cambio.carga as object)).toEqual(["archivado_en"]);
  });

  it("ninguna acción manda un delete", async () => {
    const a = await acciones();
    for (const llamar of Object.values(LLAMADAS)) await llamar(a);
    expect(estado.consultas.some((c) => c.operacion === "delete")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Solo el dueño edita y archiva (se revisa en el servidor; la base lo repite)
// ---------------------------------------------------------------------------

describe("solo el dueño edita y archiva", () => {
  it.each([
    ["editarCliente", (a: Acciones) => a.editarCliente(C_OTRO, clienteValido)],
    ["archivarCliente", (a: Acciones) => a.archivarCliente(C_OTRO)],
  ])("%s sobre el cliente de otro ejecutivo se niega sin escribir", async (_n, llamar) => {
    const r = await llamar(await acciones());
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/dueño/i);
    expect(escrituras()).toEqual([]);
  });

  it("editarCliente sobre un cliente que no existe o no se ve responde «no se encontró» sin escribir", async () => {
    const r = await (await acciones()).editarCliente("c9000000-0000-4000-8000-000000000009", clienteValido);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/no se encontró/i);
    expect(escrituras()).toEqual([]);
  });

  it("editarCliente sobre un cliente archivado pide restaurarlo antes, sin escribir", async () => {
    const r = await (await acciones()).editarCliente(C_ARCHIVADO, clienteValido);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/archivado/i);
    expect(escrituras()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Errores de la base: mensaje en español, nada técnico
// ---------------------------------------------------------------------------

const ERROR_PERMISO = { code: "42501", message: 'new row violates row-level security policy for table "cartera_clientes"' };
const errorCheck = (restriccion: string) => ({
  code: "23514",
  message: `new row for relation "cartera_clientes" violates check constraint "${restriccion}"`,
});

describe("errores de la base", () => {
  it.each([
    ["42501 al crear el cliente", ERROR_PERMISO, /permiso/i],
    ["23514 del teléfono", errorCheck("cartera_clientes_telefono"), /10 dígitos/],
    ["23514 de datos sensibles", errorCheck("cartera_clientes_sin_dato_sensible"), /CLABE|RFC|CURP/],
    ["23514 del nombre largo", errorCheck("cartera_clientes_nombre_largo"), /150/],
    ["23514 de las notas largas", errorCheck("cartera_clientes_notas_largo"), /1000/],
    ["23514 desconocido", errorCheck("otra_restriccion"), /no se pudo guardar/i],
    ["un error sin código", { message: "fetch failed" }, /no se pudo guardar/i],
  ])("crearCliente con %s responde en español, sin texto técnico", async (_n, error, esperado) => {
    estado.responder = (c) => (c.operacion === "insert" ? { data: null, error } : mundo(c));
    const r = await (await acciones()).crearCliente(clienteValido);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(esperado);
    expect(r.mensaje).not.toMatch(TECNICO);
  });

  it.each([
    ["42501 (cliente ajeno o archivado)", { code: "42501", message: 'new row violates row-level security policy for table "cartera_inversiones"' }, /permiso|archivado/i],
    [
      "23514 del monto",
      { code: "23514", message: 'new row for relation "cartera_inversiones" violates check constraint "cartera_inversiones_monto_positivo"' },
      /monto/i,
    ],
  ])("crearInversion con %s responde en español, sin texto técnico", async (_n, error, esperado) => {
    estado.responder = (c) => (c.operacion === "insert" ? { data: null, error } : mundo(c));
    const r = await (await acciones()).crearInversion(C_MIO, inversionValida);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(esperado);
    expect(r.mensaje).not.toMatch(TECNICO);
  });

  it("archivarInversion que la base no deja tocar (0 filas) responde «no se encontró», sin texto técnico", async () => {
    estado.responder = (c) => (c.operacion === "update" ? { data: [], error: null } : mundo(c));
    const r = await (await acciones()).archivarInversion(INV);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/no se encontró/i);
  });

  it("si falla la lectura del dueño, editarCliente responde un mensaje fijo y no escribe", async () => {
    estado.responder = (c) => (c.operacion === "select" ? { data: null, error: { code: "PGRST000", message: "connection refused" } } : mundo(c));
    const r = await (await acciones()).editarCliente(C_MIO, clienteValido);
    expect(r.ok).toBe(false);
    expect(r.mensaje).not.toMatch(TECNICO);
    expect(escrituras()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Alta atómica: cliente y primera inversión, todo o nada (decisión de Fernando
// del 16/12/2026). La prueba no fija cómo se logra (una función de la base o
// una transacción): solo exige que, si la base rechaza la inversión, no quede
// ningún cliente guardado. Borrar el cliente después no sirve (nadie borra) y
// archivarlo tampoco (quedaría guardado).
// ---------------------------------------------------------------------------

describe("alta atómica: cliente con su primera inversión", () => {
  const altaCompleta = { cliente: clienteValido, inversion: inversionValida };

  /** Altas de cliente que la base aceptó por su cuenta (insert directo sin error). */
  const clientesGuardadosSueltos = () => estado.consultas.filter((c) => c.tabla === "cartera_clientes" && c.operacion === "insert");

  it("si la base rechaza la inversión, no queda ningún cliente guardado y el mensaje es claro", async () => {
    const errorMonto = {
      code: "23514",
      message: 'new row for relation "cartera_inversiones" violates check constraint "cartera_inversiones_monto_positivo"',
    };
    // Cualquier escritura que lleve la inversión falla; un insert suelto del cliente se acepta.
    estado.responder = (c) => {
      const llevaInversion = c.tabla === "cartera_inversiones" || (c.operacion === "rpc" && JSON.stringify(c.carga).includes("2027-03-01"));
      if ((c.operacion === "insert" || c.operacion === "rpc") && llevaInversion) return { data: null, error: errorMonto };
      return mundo(c);
    };
    const r = await (await acciones()).crearClienteConInversion(altaCompleta);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/monto/i);
    expect(r.mensaje).not.toMatch(TECNICO);
    expect(clientesGuardadosSueltos(), "el cliente no se guarda aparte de su inversión").toEqual([]);
    expect(estado.consultas.some((c) => c.operacion === "delete")).toBe(false);
  });

  it("con todo válido guarda en una sola escritura y devuelve el id del cliente", async () => {
    estado.responder = (c) => (c.operacion === "rpc" ? { data: C_NUEVO, error: null } : mundo(c));
    const r = await (await acciones()).crearClienteConInversion(altaCompleta);
    expect(r).toEqual({ ok: true, id: C_NUEVO });
    expect(escrituras().length + estado.consultas.filter((c) => c.operacion === "rpc").length).toBe(1);
    expect(clientesGuardadosSueltos()).toEqual([]);
  });

  it.each([
    ["la inversión es inválida", { cliente: clienteValido, inversion: { ...inversionValida, monto: "0" } }, "monto"],
    ["el cliente es inválido", { cliente: { ...clienteValido, telefono: "123" }, inversion: inversionValida }, "telefono"],
  ])("si %s, no toca la base y marca el campo", async (_n, entrada, campo) => {
    const r = await (await acciones()).crearClienteConInversion(entrada);
    expect(r.ok).toBe(false);
    expect(Object.keys((r as { errores: object }).errores)).toContain(campo);
    expect(estado.llamadasBase).toBe(0);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("con rol %s se niega en el servidor, sin tocar la base", async (rol) => {
    estado.usuario = usuario(rol);
    const r = await (await acciones()).crearClienteConInversion(altaCompleta);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/permiso|clientes propios/i);
    expect(estado.llamadasBase).toBe(0);
  });

  it("no acepta ejecutivo_id ni folio dentro del cliente", async () => {
    const a = await acciones();
    expect((await a.crearClienteConInversion({ cliente: { ...clienteValido, ejecutivo_id: OTRO }, inversion: inversionValida })).ok).toBe(false);
    expect((await a.crearClienteConInversion({ cliente: { ...clienteValido, folio: "1" }, inversion: inversionValida })).ok).toBe(false);
    expect(estado.llamadasBase).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Lecturas (src/servidor/carteraPropia/lecturas.ts)
// ---------------------------------------------------------------------------

describe("lecturas de la cartera propia", () => {
  const filas = [
    {
      id: C_MIO,
      ejecutivo_id: YO,
      folio: "17",
      nombre: "Cliente Sintético Uno",
      telefono: "5500000101",
      notas: "",
      archivado_en: null,
      inversiones: [
        { id: INV, monto: "100000.50", fecha_vencimiento: "2027-03-01", fecha_deposito: null, archivado_en: null },
        { id: "f2000000-0000-4000-8000-000000000002", monto: "0.10", fecha_vencimiento: "2027-01-15", fecha_deposito: "2026-12-01", archivado_en: null },
      ],
    },
  ];

  it("listarClientes filtra por el ejecutivo pedido y convierte los montos a Decimal (nunca number)", async () => {
    estado.responder = (c) => (c.tabla === "cartera_clientes" ? { data: filas, error: null } : { data: [], error: null });
    const { listarClientes } = await lecturas();
    const { crearClienteServidor } = await import("../../../src/servidor/supabase/servidor");
    const lista = await listarClientes(await crearClienteServidor(), { ejecutivoId: YO, archivados: false });
    const [consulta] = estado.consultas;
    expect(consulta).toMatchObject({ tabla: "cartera_clientes", operacion: "select" });
    expect(consulta.filtros).toMatchObject({ ejecutivo_id: YO, "is archivado_en": null });
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ id: C_MIO, folio: "17", nombre: "Cliente Sintético Uno", telefono: "5500000101" });
    const montos = lista[0].inversiones.map((i: { monto: unknown }) => i.monto);
    expect(montos.every((m: unknown) => Decimal.isDecimal(m))).toBe(true);
    expect((montos[0] as Decimal).toFixed(2)).toBe("100000.50");
    expect(lista[0].inversiones[1]).toMatchObject({ fechaVencimiento: "2027-01-15", fechaDeposito: "2026-12-01" });
  });

  it("listarClientes no pide columnas sensibles ni de otra tabla que no sea la cartera", async () => {
    estado.responder = () => ({ data: [], error: null });
    const { listarClientes } = await lecturas();
    const { crearClienteServidor } = await import("../../../src/servidor/supabase/servidor");
    await listarClientes(await crearClienteServidor(), { ejecutivoId: YO, archivados: true });
    const columnas = estado.consultas[0].columnas ?? "";
    expect(columnas).not.toMatch(/\*|rfc|curp|clabe|cuenta|tarjeta|correo|email|domicilio|nacimiento/i);
    expect(estado.consultas[0].filtros).toMatchObject({ ejecutivo_id: YO });
    expect(Object.keys(estado.consultas[0].filtros)).not.toContain("is archivado_en");
  });

  it("si la base falla, listarClientes lanza un error con mensaje fijo y nada técnico", async () => {
    estado.responder = () => ({ data: null, error: { code: "42P01", message: 'relation "public.cartera_clientes" does not exist' } });
    const { listarClientes, MENSAJE_ERROR_LECTURA_CARTERA } = await lecturas();
    const { crearClienteServidor } = await import("../../../src/servidor/supabase/servidor");
    const promesa = listarClientes(await crearClienteServidor(), { ejecutivoId: YO, archivados: false });
    await expect(promesa).rejects.toThrow(MENSAJE_ERROR_LECTURA_CARTERA);
    expect(MENSAJE_ERROR_LECTURA_CARTERA).not.toMatch(TECNICO);
  });
});
