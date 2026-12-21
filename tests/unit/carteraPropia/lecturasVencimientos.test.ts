import { describe, expect, it, vi } from "vitest";

/*
 * Cartera propia, tramo 5b (C:\dev\informes\cartera_propia_tramo5b_plan.md §3,
 * V-11): la lectura de Inicio, listarInversionesVigentes(cliente, ids). Lee
 * los clientes activos de esos ejecutivos con sus inversiones, con la sesión
 * del usuario (la RLS limita además a su cadena). Con la lista vacía no
 * consulta. Si la base falla, MENSAJE_ERROR_LECTURA_CARTERA, nunca el texto de
 * la base. Pruebas primero: la función todavía no existe. Todo sintético.
 */

vi.mock("server-only", () => ({}));

const MENSAJE = "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";

/** Cliente de Supabase falso: registra cada llamada y al final devuelve { data, error }. */
function clienteFalso(respuesta: { data: unknown; error: unknown }) {
  const llamadas: [string, ...unknown[]][] = [];
  const consulta: Record<string, unknown> = {};
  for (const m of ["select", "in", "eq", "is", "order", "gte", "lte"]) {
    consulta[m] = (...args: unknown[]) => {
      llamadas.push([m, ...args]);
      return consulta;
    };
  }
  consulta.then = (resolver: (v: unknown) => unknown) => Promise.resolve(respuesta).then(resolver);
  const cliente = {
    from: (tabla: string) => {
      llamadas.push(["from", tabla]);
      return consulta;
    },
  };
  return { cliente, llamadas };
}

const lecturas = () => import("../../../src/servidor/carteraPropia/lecturas");

describe("V-11: listarInversionesVigentes", () => {
  it("lee los clientes activos de los ids pedidos y devuelve sus inversiones con dueño y estado", async () => {
    const { listarInversionesVigentes } = await lecturas();
    const { cliente, llamadas } = clienteFalso({
      data: [
        {
          id: "c1",
          ejecutivo_id: "e1",
          nombre: "Cliente Sintético Uno",
          archivado_en: null,
          inversiones: [
            { id: "i1", monto: "25000.00", fecha_vencimiento: "2026-12-25", archivado_en: null },
            { id: "i2", monto: "100.00", fecha_vencimiento: "2027-03-01", archivado_en: "2026-12-01T00:00:00Z" },
          ],
        },
      ],
      error: null,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await listarInversionesVigentes(cliente as any, ["e1", "x1"]);
    expect(llamadas).toContainEqual(["from", "cartera_clientes"]);
    expect(llamadas).toContainEqual(["in", "ejecutivo_id", ["e1", "x1"]]);
    expect(llamadas).toContainEqual(["is", "archivado_en", null]);
    expect(r.map((i) => [i.id, i.clienteId, i.cliente, i.ejecutivoId, i.monto.toFixed(2), i.fechaVencimiento, i.archivada, i.clienteArchivado])).toEqual([
      ["i1", "c1", "Cliente Sintético Uno", "e1", "25000.00", "2026-12-25", false, false],
      ["i2", "c1", "Cliente Sintético Uno", "e1", "100.00", "2027-03-01", true, false],
    ]);
  });

  it("con la lista de ids vacía no consulta la base", async () => {
    const { listarInversionesVigentes } = await lecturas();
    const { cliente, llamadas } = clienteFalso({ data: [], error: null });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await listarInversionesVigentes(cliente as any, [])).toEqual([]);
    expect(llamadas).toEqual([]);
  });

  it("si la base falla, lanza el mensaje fijo y no el de la base", async () => {
    const { listarInversionesVigentes } = await lecturas();
    const { cliente } = clienteFalso({ data: null, error: { message: 'relation "cartera_clientes" does not exist' } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await expect(listarInversionesVigentes(cliente as any, ["e1"])).rejects.toThrow(MENSAJE);
  });
});
