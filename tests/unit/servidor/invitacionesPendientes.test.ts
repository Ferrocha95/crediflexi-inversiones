import { beforeEach, describe, expect, it, vi } from "vitest";

// listarInvitacionesPendientes (R6b, sub-paso 1): junta las invitaciones crudas
// (de Auth, invitaciones.ts) con el alcance de quien mira y el nombre/rol de la
// fila de public.usuarios, con la sesión de quien administra (RLS). Acota por
// organización: un Director ve solo las de su organización; Sistemas, todas.
// Todo simulado: no toca la base.

const listarInvitacionesCrudas = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("../../../src/servidor/supabase/invitaciones", () => ({ listarInvitacionesCrudas }));

const { listarInvitacionesPendientes } = await import("../../../src/servidor/cuentas/consultas");

const cruda = (authId: string, correo: string, organizacionId: string, sucursalId: string) => ({
  authId,
  correo,
  alta: { invitado_por: "u-1", organizacion_id: organizacionId, sucursal_id: sucursalId },
  invitadoEn: "2026-11-20T10:00:00Z",
});

// Cliente de sesión simulado: el enriquecido lee public.usuarios por auth_id.
let idsPedidos: string[] = [];
function clienteSimulado(filas: unknown[], error: { message: string } | null = null) {
  return {
    from: (_t: string) => ({
      select: (_c: string) => ({
        in: (_col: string, ids: string[]) => {
          idsPedidos = ids;
          return Promise.resolve({ data: filas, error });
        },
      }),
    }),
  };
}

beforeEach(() => {
  listarInvitacionesCrudas.mockReset();
  idsPedidos = [];
});

describe("listarInvitacionesPendientes", () => {
  it("un Director ve solo las invitaciones de SU organización, con nombre y rol", async () => {
    listarInvitacionesCrudas.mockResolvedValue([
      cruda("auth-a", "a@rls.test", "oA", "sA1"),
      cruda("auth-b", "b@rls.test", "oB", "sB1"),
    ]);
    const cliente = clienteSimulado([{ id: "u-a", auth_id: "auth-a", nombre: "Ana", rol: "EJECUTIVO", sucursal: { nombre: "Sucursal Norte" } }]);

    const r = await listarInvitacionesPendientes(cliente as never, { sistemas: false, organizacionId: "oA" });

    expect(r).toEqual({
      ok: true,
      invitaciones: [
        {
          authId: "auth-a",
          usuarioId: "u-a",
          correo: "a@rls.test",
          nombre: "Ana",
          rol: "EJECUTIVO",
          sucursalId: "sA1",
          sucursal: "Sucursal Norte",
          organizacionId: "oA",
          invitadoEn: "2026-11-20T10:00:00Z",
        },
      ],
    });
    expect(idsPedidos).toEqual(["auth-a"]); // no pide la fila de la invitación ajena
  });

  it("Sistemas ve las invitaciones de todas las organizaciones", async () => {
    listarInvitacionesCrudas.mockResolvedValue([
      cruda("auth-a", "a@rls.test", "oA", "sA1"),
      cruda("auth-b", "b@rls.test", "oB", "sB1"),
    ]);
    const cliente = clienteSimulado([
      { auth_id: "auth-a", nombre: "Ana", rol: "EJECUTIVO" },
      { auth_id: "auth-b", nombre: "Beto", rol: "GERENTE" },
    ]);

    const r = await listarInvitacionesPendientes(cliente as never, { sistemas: true, organizacionId: "oA" });

    expect(r.ok).toBe(true);
    if (r.ok) expect(r.invitaciones.map((i) => i.authId)).toEqual(["auth-a", "auth-b"]);
  });

  it("sin invitaciones pendientes devuelve una lista vacía (y no consulta usuarios)", async () => {
    listarInvitacionesCrudas.mockResolvedValue([]);
    const cliente = clienteSimulado([]);
    expect(await listarInvitacionesPendientes(cliente as never, { sistemas: true, organizacionId: null })).toEqual({ ok: true, invitaciones: [] });
  });

  it("si el enriquecido falla, surte un mensaje neutro y no una lista", async () => {
    listarInvitacionesCrudas.mockResolvedValue([cruda("auth-a", "a@rls.test", "oA", "sA1")]);
    const cliente = clienteSimulado([], { message: "boom" });

    const r = await listarInvitacionesPendientes(cliente as never, { sistemas: false, organizacionId: "oA" });

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.mensaje).toMatch(/^No se pudo /);
  });
});
