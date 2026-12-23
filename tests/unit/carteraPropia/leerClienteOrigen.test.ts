import { describe, expect, it, vi } from "vitest";

/*
 * Decisión h, V-5 (plan C:\dev\informes\cartera_propia_tramo7_v5_plan.md §3 y
 * P-V5-5): leerCliente arma `origen`. UC-8 (paginaFicha.test.ts) simula
 * leerCliente; aquí se prueba la lectura con un cliente de Supabase falso:
 * - el prospecto se lee con la sesión, por cliente_id;
 * - si la sesión no lo ve, se pregunta a public.cliente_tiene_origen:
 *   true da { visible: false } y false da null;
 * - si cualquiera de las dos lecturas falla, MENSAJE_ERROR_LECTURA_CARTERA,
 *   nunca el texto de la base.
 * Todo sintético.
 */

vi.mock("server-only", () => ({}));

const MENSAJE = "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";
const C1 = "c1000000-0000-4000-8000-000000000001";

const FILA_CLIENTE = {
  id: C1,
  ejecutivo_id: "e1000000-0000-4000-8000-000000000001",
  folio: "17",
  nombre: "Cliente Sintético Convertido",
  telefono: "5500000301",
  notas: "",
  archivado_en: null,
  inversiones: [],
  historial: [{ origen: "ALTA", cambiado_en: "2026-12-21T16:00:00Z" }],
};

type Respuesta = { data: unknown; error: unknown };

/**
 * Cliente de Supabase falso: cada tabla responde lo suyo a maybeSingle, y rpc
 * responde `rpc`. Registra cada llamada.
 */
function clienteFalso(respuestas: { cartera_clientes: Respuesta; prospectos?: Respuesta; rpc?: Respuesta }) {
  const llamadas: [string, ...unknown[]][] = [];
  const cliente = {
    from: (tabla: "cartera_clientes" | "prospectos") => {
      llamadas.push(["from", tabla]);
      const consulta: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) {
        consulta[m] = (...args: unknown[]) => {
          llamadas.push([m, ...args]);
          return consulta;
        };
      }
      consulta.maybeSingle = async () => {
        const r = respuestas[tabla];
        if (r === undefined) throw new Error(`No se esperaba leer ${tabla}`);
        return r;
      };
      return consulta;
    },
    rpc: async (nombre: string, args: unknown) => {
      llamadas.push(["rpc", nombre, args]);
      if (respuestas.rpc === undefined) throw new Error("No se esperaba llamar a rpc");
      return respuestas.rpc;
    },
  };
  return { cliente, llamadas };
}

const lecturas = () => import("../../../src/servidor/carteraPropia/lecturas");

describe("V-5: leerCliente arma el prospecto de origen", () => {
  it("si la sesión ve el prospecto: { visible: true } con nombre, fecha de alta y comentarios, sin preguntar a la función", async () => {
    const { leerCliente } = await lecturas();
    const { cliente, llamadas } = clienteFalso({
      cartera_clientes: { data: FILA_CLIENTE, error: null },
      prospectos: {
        data: { nombre: "Cliente Sintético Convertido", creado_en: "2026-11-02T16:00:00Z", comentarios: "Llamar después de las 5" },
        error: null,
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ficha = await leerCliente(cliente as any, C1);
    expect(ficha?.origen).toEqual({
      visible: true,
      nombre: "Cliente Sintético Convertido",
      creadoEn: "2026-11-02T16:00:00Z",
      comentarios: "Llamar después de las 5",
    });
    expect(llamadas).toContainEqual(["from", "prospectos"]);
    expect(llamadas).toContainEqual(["select", "nombre, creado_en, comentarios"]);
    expect(llamadas).toContainEqual(["eq", "cliente_id", C1]);
    expect(llamadas.some(([m]) => m === "rpc")).toBe(false);
  });

  it("si la sesión no lo ve y la función responde true: { visible: false }, sin datos del prospecto", async () => {
    const { leerCliente } = await lecturas();
    const { cliente, llamadas } = clienteFalso({
      cartera_clientes: { data: FILA_CLIENTE, error: null },
      prospectos: { data: null, error: null },
      rpc: { data: true, error: null },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ficha = await leerCliente(cliente as any, C1);
    expect(ficha?.origen).toEqual({ visible: false });
    expect(llamadas).toContainEqual(["rpc", "cliente_tiene_origen", { p_cliente: C1 }]);
  });

  it("sin prospecto de origen (la función responde false): origen null, y la ficha se lee igual", async () => {
    const { leerCliente } = await lecturas();
    const { cliente } = clienteFalso({
      cartera_clientes: { data: FILA_CLIENTE, error: null },
      prospectos: { data: null, error: null },
      rpc: { data: false, error: null },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ficha = await leerCliente(cliente as any, C1);
    expect(ficha?.origen).toBeNull();
    expect(ficha?.folio).toBe("17");
    expect(ficha?.historial).toEqual([{ origen: "ALTA", cambiadoEn: "2026-12-21T16:00:00Z" }]);
  });

  it.each([
    ["la lectura del prospecto", { prospectos: { data: null, error: { code: "42501", message: 'permission denied for table "prospectos"' } } }],
    [
      "la función",
      {
        prospectos: { data: null, error: null },
        rpc: { data: null, error: { code: "PGRST202", message: "Could not find the function public.cliente_tiene_origen(p_cliente) in the schema cache" } },
      },
    ],
  ] as const)("si falla %s, lanza el mensaje fijo y no el de la base", async (_caso, respuestas) => {
    const { leerCliente } = await lecturas();
    const { cliente } = clienteFalso({ cartera_clientes: { data: FILA_CLIENTE, error: null }, ...respuestas });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(leerCliente(cliente as any, C1)).rejects.toThrow(MENSAJE);
  });

  it("si el cliente no existe o la sesión no lo ve, devuelve null y no lee el origen", async () => {
    const { leerCliente } = await lecturas();
    const { cliente, llamadas } = clienteFalso({ cartera_clientes: { data: null, error: null } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await leerCliente(cliente as any, C1)).toBeNull();
    expect(llamadas).not.toContainEqual(["from", "prospectos"]);
    expect(llamadas.some(([m]) => m === "rpc")).toBe(false);
  });
});
