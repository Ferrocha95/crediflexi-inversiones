import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Decimal } from "../../../src/domain/comun/decimal";

/*
 * Decisión h, UC-8 (plan C:\dev\informes\cartera_propia_tramo7_plan.md §2.1,
 * §2.2 y §3.1): la ficha /clientes/[id].
 * - Muestra el folio con formatoFolio: "17" se ve como CAR-000017 (P-1).
 * - Si el cliente viene de un prospecto, muestra «Viene del prospecto» con la
 *   fecha de alta y los comentarios del prospecto, en solo lectura.
 * - Si el origen existe pero la sesión no lo ve (por ejemplo, tras un cambio de
 *   ejecutivo en el tramo 8), muestra «Origen no visible», sin error.
 * Contrato de la lectura: leerCliente devuelve además `origen`:
 *   null (sin prospecto) | { visible: false } | { visible: true, nombre, creadoEn, comentarios }.
 * Mismo patrón que paginaClientes.test.ts: página real, servidor simulado y HTML.
 */

const s = vi.hoisted(() => ({
  cliente: null as unknown,
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

class Redireccion extends Error {
  constructor(readonly destino: string) {
    super(`REDIRECT:${destino}`);
  }
}

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Redireccion(destino);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  usePathname: () => "/clientes",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../../src/servidor/sesion", () => ({
  exigirUsuario: async () => ({
    id: "e1000000-0000-4000-8000-000000000001",
    authId: "a-1",
    nombre: "Usuaria Sintética",
    rol: "EJECUTIVO",
    sucursal: { id: "suc-1", nombre: "Sucursal Norte" },
    sistemas: false,
  }),
}));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => s.CLIENTE_SESION }));
vi.mock("../../../src/servidor/supabase/administrador", () => ({
  crearClienteAdministrador: () => {
    throw new Error("/clientes no debe usar la llave de administrador");
  },
}));
vi.mock("../../../src/servidor/parametros", () => ({
  leerParametrosCartera: async () => ({ ok: true, valor: { cortesVencimientoDias: [30, 60, 90] } }),
}));
vi.mock("../../../src/servidor/carteraPropia/lecturas", () => ({
  MENSAJE_ERROR_LECTURA_CARTERA: "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.",
  listarClientes: async () => [],
  leerCliente: async () => s.cliente,
  listarDuenosCadena: async () => [],
}));
vi.mock("../../../src/app/(app)/clientes/acciones", () => ({
  crearCliente: async () => ({ ok: true, id: "x" }),
  crearClienteConInversion: async () => ({ ok: true, id: "x" }),
  editarCliente: async () => ({ ok: true, id: "x" }),
  archivarCliente: async () => ({ ok: true, id: "x" }),
  crearInversion: async () => ({ ok: true, id: "x" }),
  archivarInversion: async () => ({ ok: true, id: "x" }),
}));

const YO = "e1000000-0000-4000-8000-000000000001";
const C1 = "c1000000-0000-4000-8000-000000000001";
const HOY = new Date("2026-12-21T18:00:00Z");

const cliente = (origen: unknown) => ({
  id: C1,
  ejecutivoId: YO,
  folio: "17",
  nombre: "Cliente Sintético Convertido",
  telefono: "5500000301",
  notas: "",
  archivadoEn: null,
  inversiones: [
    { id: "f1000000-0000-4000-8000-000000000001", monto: new Decimal("25000.50"), fechaVencimiento: "2027-06-30", fechaDeposito: null, archivadoEn: null },
  ],
  historial: [{ origen: "ALTA", cambiadoEn: "2026-12-21T16:00:00Z" }],
  origen,
});

async function ficha(): Promise<string> {
  const { default: Pagina } = (await import("../../../src/app/(app)/clientes/[id]/page")) as unknown as {
    default: (p: Record<string, unknown>) => Promise<ReactElement>;
  };
  return renderToStaticMarkup(await Pagina({ params: Promise.resolve({ id: C1 }) }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(HOY);
});

describe("UC-8: la ficha muestra el folio con CAR- y el prospecto de origen", () => {
  it("UC-8: con prospecto de origen visible: folio CAR-000017 y «Viene del prospecto» con su fecha y comentarios", async () => {
    s.cliente = cliente({ visible: true, nombre: "Cliente Sintético Convertido", creadoEn: "2026-11-02T16:00:00Z", comentarios: "Llamar después de las 5" });
    const html = await ficha();
    expect(html).toContain("CAR-000017");
    expect(html).toContain("Viene del prospecto");
    expect(html).toContain("02/11/2026");
    expect(html).toContain("Llamar después de las 5");
  });

  it("UC-8: con origen que la sesión no ve: «Origen no visible», sin error", async () => {
    s.cliente = cliente({ visible: false });
    const html = await ficha();
    expect(html).toContain("CAR-000017");
    expect(html).toContain("Origen no visible");
    expect(html).not.toMatch(/relation|PGRST|42501|prospectos/i);
  });

  it("UC-8: sin prospecto de origen: folio CAR-000017 y sin «Viene del prospecto»", async () => {
    s.cliente = cliente(null);
    const html = await ficha();
    expect(html).toContain("CAR-000017");
    expect(html).not.toContain("Viene del prospecto");
    expect(html).not.toContain("Origen no visible");
  });
});
