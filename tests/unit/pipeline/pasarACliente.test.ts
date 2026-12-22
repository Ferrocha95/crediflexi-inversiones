import { beforeEach, describe, expect, it, vi } from "vitest";

// Decisión h, UC-4 (plan C:\dev\informes\cartera_propia_tramo7_plan.md §2.1 y
// §3.1): la acción del servidor pasarACliente(prospectoId, inversion) en
// src/app/(app)/pipeline/acciones.ts.
// - Repite el guardia de host, exige sesión y revisa el rol en el servidor
//   (solo EJECUTIVO y EXTERNO, decisión e) antes de crear el cliente de la base.
// - Revisa que el prospecto sea del usuario (lectura con su sesión).
// - Llama UNA sola vez a public.pasar_prospecto_a_cliente, con el monto como
//   texto (nunca number), y devuelve { ok: true, id, folio }.
// - Si la base responde 42501, 23505 o 23514, el usuario ve un mensaje en
//   español, sin SQL ni nombres de la base.
// Mientras la acción no exista, cada prueba falla («is not a function»).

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

type Respuesta_ = { ok: boolean; mensaje?: string; id?: string; folio?: string; errores?: Record<string, string> };
const pasarACliente = async (id: unknown, inversion: unknown): Promise<Respuesta_> => {
  const modulo = (await import("../../../src/app/(app)/pipeline/acciones")) as unknown as {
    pasarACliente: (id: unknown, inversion: unknown) => Promise<Respuesta_>;
  };
  return modulo.pasarACliente(id, inversion);
};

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

const YO = "e1000000-0000-4000-8000-000000000001";
const OTRO = "e2000000-0000-4000-8000-000000000002";
const P_MIO = "b1000000-0000-4000-8000-000000000001";
const P_OTRO = "b2000000-0000-4000-8000-000000000002";
const C_NUEVO = "c4000000-0000-4000-8000-000000000004";

const usuario = (rol: string) => ({
  id: YO,
  authId: "a-1",
  nombre: "Usuario Sintético",
  rol,
  sucursal: { id: "s-1", nombre: "Sucursal Sintética" },
  sistemas: false,
});
const PROSPECTOS: Record<string, { ejecutivo_id: string; archivado_en: string | null }> = {
  [P_MIO]: { ejecutivo_id: YO, archivado_en: null },
  [P_OTRO]: { ejecutivo_id: OTRO, archivado_en: null },
};
function mundo(c: Consulta): Respuesta {
  if (c.operacion === "select" && c.tabla === "prospectos" && typeof c.filtros.id === "string") {
    const fila = PROSPECTOS[c.filtros.id];
    return { data: fila ? [fila] : [], error: null };
  }
  if (c.operacion === "rpc" && c.tabla === "pasar_prospecto_a_cliente") return { data: [{ cliente_id: C_NUEVO, folio: "18" }], error: null };
  return { data: [], error: null };
}

const inversion = { monto: "25000.50", fechaVencimiento: "2027-06-30", fechaDeposito: null };
const TECNICO = /relation|violates|check_violation|constraint|23514|23505|42501|PGRST|prospectos|cartera_|sql|null/i;
const llamadasRpc = () => estado.consultas.filter((c) => c.operacion === "rpc");
const escrituras = () => estado.consultas.filter((c) => c.operacion === "insert" || c.operacion === "update" || c.operacion === "delete");

beforeEach(() => {
  estado.host = "localhost:3000";
  estado.usuario = usuario("EJECUTIVO");
  estado.llamadasBase = 0;
  estado.consultas = [];
  estado.responder = mundo;
});

describe("UC-4: acción pasarACliente", () => {
  it("UC-4: con un Host que no es local responde el mensaje del guardia sin tocar la base", async () => {
    const { MENSAJE_HOST_NO_AUTORIZADO } = await import("../../../src/servidor/guardiaHost");
    estado.host = "crediflexi.example";
    expect(await pasarACliente(P_MIO, inversion)).toMatchObject({ ok: false, mensaje: MENSAJE_HOST_NO_AUTORIZADO });
    expect(estado.llamadasBase).toBe(0);
  });

  it("UC-4: sin sesión responde que la sesión expiró, sin tocar la base", async () => {
    const { MENSAJE_SESION_EXPIRADA } = await import("../../../src/componentes/acceso/textos");
    estado.usuario = null;
    expect(await pasarACliente(P_MIO, inversion)).toMatchObject({ ok: false, mensaje: MENSAJE_SESION_EXPIRADA });
    expect(estado.llamadasBase).toBe(0);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("UC-4: con rol %s se niega en el servidor, sin tocar la base", async (rol) => {
    estado.usuario = usuario(rol);
    const r = await pasarACliente(P_MIO, inversion);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/permiso|clientes propios/i);
    expect(r.mensaje).not.toMatch(TECNICO);
    expect(estado.llamadasBase).toBe(0);
  });

  it("UC-4: con un id que no es UUID o una inversión inválida no toca la base", async () => {
    expect((await pasarACliente("no-es-uuid", inversion)).ok).toBe(false);
    const r = await pasarACliente(P_MIO, { ...inversion, monto: "0" });
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errores ?? {})).toContain("monto");
    expect(estado.llamadasBase).toBe(0);
  });

  it("UC-4: el prospecto de otro se rechaza sin llamar a la función", async () => {
    const r = await pasarACliente(P_OTRO, inversion);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/dueño/i);
    expect(llamadasRpc()).toEqual([]);
    expect(escrituras()).toEqual([]);
  });

  it("UC-4: con todo válido llama una sola vez a la función, con el monto como texto, y devuelve id y folio", async () => {
    const r = await pasarACliente(P_MIO, inversion);
    expect(r).toEqual({ ok: true, id: C_NUEVO, folio: "18" });
    const rpc = llamadasRpc();
    expect(rpc).toHaveLength(1);
    expect(rpc[0].tabla).toBe("pasar_prospecto_a_cliente");
    expect(rpc[0].carga).toEqual({ p_prospecto: P_MIO, p_monto: "25000.50", p_fecha_vencimiento: "2027-06-30", p_fecha_deposito: null });
    expect(typeof (rpc[0].carga as { p_monto: unknown }).p_monto).toBe("string");
    // Nada de inserts o updates sueltos: todo va en la función.
    expect(escrituras()).toEqual([]);
  });

  it.each([
    ["42501", "permission denied for function pasar_prospecto_a_cliente"],
    ["23505", 'duplicate key value violates unique constraint "prospectos_cliente_id_key"'],
    ["23514", 'new row for relation "cartera_inversiones" violates check constraint "cartera_inversiones_monto_positivo"'],
  ])("UC-4: si la base responde %s, el mensaje es claro y sin texto técnico", async (code, message) => {
    estado.responder = (c) => (c.operacion === "rpc" ? { data: null, error: { code, message } } : mundo(c));
    const r = await pasarACliente(P_MIO, inversion);
    expect(r.ok).toBe(false);
    expect(r.mensaje ?? "").not.toBe("");
    expect(r.mensaje).not.toMatch(TECNICO);
  });
});
