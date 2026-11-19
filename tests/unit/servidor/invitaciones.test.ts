import { beforeEach, describe, expect, it, vi } from "vitest";

// El cliente de administrador se simula: estas pruebas no disparan ninguna
// invitación real. Solo fijan la lógica del módulo (invitar, escribir el amarre
// en app_metadata.alta y deshacer si falla el resto).
const inviteUserByEmail = vi.fn();
const updateUserById = vi.fn();
const deleteUser = vi.fn();

vi.mock("../../../src/servidor/supabase/administrador", () => ({
  crearClienteAdministrador: () => ({ auth: { admin: { inviteUserByEmail, updateUserById, deleteUser } } }),
}));

const { invitar, deshacerInvitacion, MENSAJE_FALLA_INVITACION } = await import("../../../src/servidor/supabase/invitaciones");

const ALTA = { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" };

beforeEach(() => {
  inviteUserByEmail.mockReset();
  updateUserById.mockReset();
  deleteUser.mockReset();
});

describe("invitar", () => {
  it("invita, escribe app_metadata.alta y devuelve el authId", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "auth-9" } }, error: null });
    updateUserById.mockResolvedValue({ data: { user: { id: "auth-9" } }, error: null });

    const r = await invitar("persona@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: true, authId: "auth-9" });
    expect(inviteUserByEmail).toHaveBeenCalledWith("persona@ejemplo.test", undefined);
    expect(updateUserById).toHaveBeenCalledWith("auth-9", { app_metadata: { alta: ALTA } });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("pasa redirectTo cuando se le da", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "auth-9" } }, error: null });
    updateUserById.mockResolvedValue({ data: {}, error: null });

    await invitar("p@ejemplo.test", ALTA, "https://app.example/acceso/invitacion");

    expect(inviteUserByEmail).toHaveBeenCalledWith("p@ejemplo.test", { redirectTo: "https://app.example/acceso/invitacion" });
  });

  it("si falla la invitación, no toca app_metadata y devuelve un error neutro", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "boom" } });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_FALLA_INVITACION });
    expect(updateUserById).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("si falla escribir el amarre, borra la cuenta recién invitada y devuelve error", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "auth-9" } }, error: null });
    updateUserById.mockResolvedValue({ data: null, error: { message: "no meta" } });
    deleteUser.mockResolvedValue({ data: null, error: null });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_FALLA_INVITACION });
    expect(deleteUser).toHaveBeenCalledWith("auth-9");
  });
});

describe("deshacerInvitacion", () => {
  it("borra la cuenta de Auth por su id", async () => {
    deleteUser.mockResolvedValue({ data: null, error: null });

    await deshacerInvitacion("auth-7");

    expect(deleteUser).toHaveBeenCalledWith("auth-7");
  });
});
