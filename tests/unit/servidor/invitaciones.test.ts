import { beforeEach, describe, expect, it, vi } from "vitest";

// El cliente de administrador se simula: estas pruebas no disparan ninguna
// invitación real. Fijan la lógica del módulo: invitar solo ata una cuenta que
// esta llamada creó (no pisa una ajena ni una activa), escribe el amarre en
// app_metadata.alta, y deshace de forma segura (solo si la cuenta sigue
// invitada y sin usar).
const inviteUserByEmail = vi.fn();
const updateUserById = vi.fn();
const deleteUser = vi.fn();
const getUserById = vi.fn();
const listUsers = vi.fn();

vi.mock("../../../src/servidor/supabase/administrador", () => ({
  crearClienteAdministrador: () => ({ auth: { admin: { inviteUserByEmail, updateUserById, deleteUser, getUserById, listUsers } } }),
}));

const { invitar, borrarInvitacion, revisarInvitacionPendiente, listarInvitacionesCrudas, MENSAJE_FALLA_INVITACION, MENSAJE_CORREO_YA_INVITADO } = await import(
  "../../../src/servidor/supabase/invitaciones"
);

const ALTA = { invitado_por: "u-1", organizacion_id: "o-1", sucursal_id: "s-1" };

// Cuenta recién invitada por esta llamada: sin amarre, sin confirmar, sin inicio.
const usuarioFresco = (id = "auth-9") => ({
  id,
  email: "invitada@rls.test",
  app_metadata: { provider: "email", providers: ["email"] },
  email_confirmed_at: null,
  last_sign_in_at: null,
});

beforeEach(() => {
  for (const f of [inviteUserByEmail, updateUserById, deleteUser, getUserById, listUsers]) f.mockReset();
});

describe("invitar", () => {
  it("invita una cuenta nueva, escribe app_metadata.alta y devuelve el authId y un deshacer", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    updateUserById.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });

    const r = await invitar("persona@ejemplo.test", ALTA);

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.authId).toBe("auth-9");
      expect(typeof r.deshacer).toBe("function");
    }
    expect(inviteUserByEmail).toHaveBeenCalledWith("persona@ejemplo.test", undefined);
    expect(updateUserById).toHaveBeenCalledWith("auth-9", { app_metadata: { alta: ALTA } });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("pasa redirectTo cuando se le da", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    updateUserById.mockResolvedValue({ data: {}, error: null });

    await invitar("p@ejemplo.test", ALTA, "https://app.example/acceso/invitacion");

    expect(inviteUserByEmail).toHaveBeenCalledWith("p@ejemplo.test", { redirectTo: "https://app.example/acceso/invitacion" });
  });

  it("permite el reenvío legítimo: misma alta, mismo invitador, cuenta aún sin usar", async () => {
    // Sergio invita, el enlace no se abre, Sergio reenvía: inviteUserByEmail cae
    // en la misma cuenta, que ya trae NUESTRO amarre. Como coincide, pasa.
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: "auth-9", app_metadata: { provider: "email", providers: ["email"], alta: ALTA }, email_confirmed_at: null, last_sign_in_at: null } },
      error: null,
    });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.authId).toBe("auth-9");
      expect(typeof r.deshacer).toBe("function");
    }
    expect(inviteUserByEmail).toHaveBeenCalledWith("p@ejemplo.test", undefined); // reenvía el correo
    expect(updateUserById).not.toHaveBeenCalled(); // mismos datos: no reescribe
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("rechaza el segundo intento si el amarre es de OTRA alta (otra organización o sucursal)", async () => {
    // La cuenta ya está atada a otra alta: no es nuestra, no se pisa ni se borra.
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: "auth-x", app_metadata: { alta: { invitado_por: "otro", organizacion_id: "o-2", sucursal_id: "s-2" } }, email_confirmed_at: null, last_sign_in_at: null } },
      error: null,
    });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_CORREO_YA_INVITADO });
    expect(updateUserById).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("rechaza el reenvío si coincide el invitador y la organización pero cambia la sucursal", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: "auth-z", app_metadata: { alta: { ...ALTA, sucursal_id: "s-otra" } }, email_confirmed_at: null, last_sign_in_at: null } },
      error: null,
    });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_CORREO_YA_INVITADO });
    expect(updateUserById).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("si el correo ya es de una cuenta activa, no la toca", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: { id: "auth-y", app_metadata: {}, email_confirmed_at: "2026-01-01T00:00:00Z", last_sign_in_at: null } },
      error: null,
    });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_CORREO_YA_INVITADO });
    expect(updateUserById).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("si falla la invitación, no toca app_metadata y devuelve un error neutro", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "boom" } });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_FALLA_INVITACION });
    expect(updateUserById).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("si falla escribir el amarre, borra la cuenta recién creada (verificando que siga invitada) y devuelve error", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    updateUserById.mockResolvedValue({ data: null, error: { message: "no meta" } });
    getUserById.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    deleteUser.mockResolvedValue({ data: null, error: null });

    const r = await invitar("p@ejemplo.test", ALTA);

    expect(r).toEqual({ ok: false, mensaje: MENSAJE_FALLA_INVITACION });
    expect(getUserById).toHaveBeenCalledWith("auth-9");
    expect(deleteUser).toHaveBeenCalledWith("auth-9");
  });
});

describe("revisarInvitacionPendiente", () => {
  const conAmarre = (extra: Record<string, unknown> = {}) => ({
    ...usuarioFresco(),
    app_metadata: { provider: "email", providers: ["email"], alta: ALTA },
    ...extra,
  });

  it("devuelve el amarre y el correo si la cuenta sigue invitada y sin usar", async () => {
    getUserById.mockResolvedValue({ data: { user: conAmarre() }, error: null });
    expect(await revisarInvitacionPendiente("auth-9")).toEqual({ ok: true, alta: ALTA, correo: "invitada@rls.test" });
  });

  it("ok:false si la cuenta no trae correo", async () => {
    getUserById.mockResolvedValue({ data: { user: conAmarre({ email: null }) }, error: null });
    expect(await revisarInvitacionPendiente("x")).toEqual({ ok: false });
  });

  it("ok:false si la cuenta no existe", async () => {
    getUserById.mockResolvedValue({ data: { user: null }, error: null });
    expect(await revisarInvitacionPendiente("x")).toEqual({ ok: false });
  });

  it("ok:false si la cuenta ya se usa", async () => {
    getUserById.mockResolvedValue({ data: { user: conAmarre({ email_confirmed_at: "2026-01-01T00:00:00Z" }) }, error: null });
    expect(await revisarInvitacionPendiente("x")).toEqual({ ok: false });
  });

  it("ok:false si la cuenta no trae amarre", async () => {
    getUserById.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    expect(await revisarInvitacionPendiente("x")).toEqual({ ok: false });
  });
});

describe("borrarInvitacion", () => {
  it("borra la cuenta si sigue invitada y sin usar", async () => {
    getUserById.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    deleteUser.mockResolvedValue({ data: null, error: null });
    await borrarInvitacion("auth-9");
    expect(deleteUser).toHaveBeenCalledWith("auth-9");
  });

  it("no borra si la cuenta ya se usa", async () => {
    getUserById.mockResolvedValue({ data: { user: { ...usuarioFresco(), last_sign_in_at: "2026-01-01T00:00:00Z" } }, error: null });
    await borrarInvitacion("auth-9");
    expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe("deshacer (el cierre que devuelve invitar)", () => {
  async function invitarOk() {
    inviteUserByEmail.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    updateUserById.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    const r = await invitar("p@ejemplo.test", ALTA);
    if (!r.ok) throw new Error("se esperaba ok");
    return r;
  }

  it("borra la cuenta si sigue invitada y sin usar", async () => {
    const r = await invitarOk();
    getUserById.mockResolvedValue({ data: { user: usuarioFresco() }, error: null });
    deleteUser.mockResolvedValue({ data: null, error: null });

    await r.deshacer();

    expect(getUserById).toHaveBeenCalledWith("auth-9");
    expect(deleteUser).toHaveBeenCalledWith("auth-9");
  });

  it("no borra la cuenta si la persona ya la aceptó (carrera)", async () => {
    const r = await invitarOk();
    getUserById.mockResolvedValue({ data: { user: { ...usuarioFresco(), email_confirmed_at: "2026-01-01T00:00:00Z" } }, error: null });

    await r.deshacer();

    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("no borra si la cuenta ya no existe", async () => {
    const r = await invitarOk();
    getUserById.mockResolvedValue({ data: { user: null }, error: null });

    await r.deshacer();

    expect(deleteUser).not.toHaveBeenCalled();
  });
});

// listarInvitacionesCrudas (R6b, sub-paso 1): con la llave de administrador,
// lista las cuentas de Auth INVITADAS y SIN CONFIRMAR que llevan amarre y correo
// (las invitaciones pendientes), sin tocar ninguna tabla de negocio. El alcance
// por organización y el enriquecido con nombre/rol van en consultas.ts, no aquí.
describe("listarInvitacionesCrudas", () => {
  const pendiente = (extra: Record<string, unknown> = {}) => ({
    id: "auth-p",
    email: "pendiente@rls.test",
    app_metadata: { provider: "email", providers: ["email"], alta: ALTA },
    email_confirmed_at: null,
    last_sign_in_at: null,
    invited_at: "2026-11-20T10:00:00Z",
    created_at: "2026-11-20T10:00:00Z",
    ...extra,
  });

  it("devuelve solo las invitadas sin confirmar, con amarre completo y correo", async () => {
    listUsers.mockResolvedValue({
      data: {
        users: [
          pendiente(), // válida
          pendiente({ id: "auth-conf", email_confirmed_at: "2026-11-21T00:00:00Z" }), // ya aceptó
          pendiente({ id: "auth-sesion", last_sign_in_at: "2026-11-21T00:00:00Z" }), // ya entró
          pendiente({ id: "auth-sin-amarre", app_metadata: { provider: "email" } }), // sin amarre
          pendiente({ id: "auth-sin-correo", email: null }), // sin correo
          pendiente({ id: "auth-amarre-roto", app_metadata: { alta: { invitado_por: "u-1", organizacion_id: "o-1" } } }), // amarre incompleto
        ],
      },
      error: null,
    });

    const r = await listarInvitacionesCrudas();

    expect(r).toEqual([{ authId: "auth-p", correo: "pendiente@rls.test", alta: ALTA, invitadoEn: "2026-11-20T10:00:00Z" }]);
  });

  it("sin invitaciones pendientes devuelve una lista vacía", async () => {
    listUsers.mockResolvedValue({ data: { users: [] }, error: null });
    expect(await listarInvitacionesCrudas()).toEqual([]);
  });
});
