import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Decimal } from "../../../src/domain/comun/decimal";

/*
 * Rebanada 7, tramo 4 (U-10 del plan, C:\dev\informes\cartera_propia_plan.md
 * §5, §6.2 y §7): las pantallas de /clientes. Se ejecuta cada página real con
 * el servidor simulado y se revisa el HTML, como en
 * tests/unit/inicio/paginaInicioEquipo.test.ts.
 *
 * Decisiones aprobadas que se prueban:
 * - EJECUTIVO y EXTERNO ven y manejan sus propios clientes.
 * - GERENTE y DIRECTOR_REGIONAL leen la cartera de su cadena (?ejecutivo=),
 *   solo lectura: sin crear, editar, archivar ni agregar inversiones.
 * - Un ?ejecutivo= ajeno se rechaza sin leer nada.
 * - Un rol sin cartera ni cadena pasa a Inicio.
 * - El folio se muestra, pero no se edita ni se envía; nadie cambia el ejecutivo
 *   desde un formulario.
 * - Eliminar es archivar, y solo lo ve el dueño.
 * - Los textos salen de src/aplicacion/carteraPropia/textos.ts.
 * - Sin columnas sensibles en pantalla; montos en MXN con desglose (regla 7).
 * - Si una lectura falla, el mensaje fijo de la app, nunca el de la base.
 *
 * Las páginas se cargan con import() dinámico: mientras no existan, cada prueba
 * falla por «módulo no encontrado». Todo sintético.
 */

const s = vi.hoisted(() => ({
  rol: "EJECUTIVO" as string,
  yo: "e1000000-0000-4000-8000-000000000001",
  clientes: [] as unknown[],
  cliente: null as unknown,
  cadena: [] as { id: string; nombre: string }[],
  falla: false,
  llamadasListar: [] as { cliente: unknown; opciones: { ejecutivoId: string; archivados: boolean } }[],
  llamadasLeer: [] as { cliente: unknown; id: string }[],
  admin: 0,
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

const TEXTO_BASE = 'relation "cartera_clientes" does not exist (detalle interno de la base)';
const MENSAJE_LECTURA = "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.";

class Redireccion extends Error {
  constructor(readonly destino: string) {
    super(`REDIRECT:${destino}`);
  }
}
class NoEncontrado extends Error {}

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Redireccion(destino);
  },
  notFound: () => {
    throw new NoEncontrado("NOT_FOUND");
  },
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  usePathname: () => "/clientes",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../../src/servidor/sesion", () => ({
  exigirUsuario: async () => ({ id: s.yo, authId: "a-1", nombre: "Usuaria Sintética", rol: s.rol, sucursal: { id: "suc-1", nombre: "Sucursal Norte" }, sistemas: false }),
}));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => s.CLIENTE_SESION }));
vi.mock("../../../src/servidor/supabase/administrador", () => ({
  crearClienteAdministrador: () => {
    s.admin++;
    throw new Error("/clientes no debe usar la llave de administrador");
  },
}));
vi.mock("../../../src/servidor/parametros", () => ({
  leerParametrosCartera: async () => ({ ok: true, valor: { cortesVencimientoDias: [30, 60, 90] } }),
}));
vi.mock("../../../src/servidor/carteraPropia/lecturas", () => ({
  MENSAJE_ERROR_LECTURA_CARTERA: "No se pudieron leer los clientes. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.",
  listarClientes: async (cliente: unknown, opciones: { ejecutivoId: string; archivados: boolean }) => {
    s.llamadasListar.push({ cliente, opciones });
    if (s.falla) throw new Error(TEXTO_BASE);
    return s.clientes;
  },
  leerCliente: async (cliente: unknown, id: string) => {
    s.llamadasLeer.push({ cliente, id });
    if (s.falla) throw new Error(TEXTO_BASE);
    return s.cliente;
  },
  listarDuenosCadena: async () => s.cadena,
}));
// Las acciones del servidor no son el tema aquí (tramo 3): se sustituyen.
vi.mock("../../../src/app/(app)/clientes/acciones", () => ({
  crearCliente: async () => ({ ok: true, id: "x" }),
  crearClienteConInversion: async () => ({ ok: true, id: "x" }),
  editarCliente: async () => ({ ok: true, id: "x" }),
  archivarCliente: async () => ({ ok: true, id: "x" }),
  crearInversion: async () => ({ ok: true, id: "x" }),
  archivarInversion: async () => ({ ok: true, id: "x" }),
}));

const HOY = new Date("2026-12-16T18:00:00Z"); // miércoles 16/12/2026, 12:00 en la Ciudad de México

const YO = "e1000000-0000-4000-8000-000000000001";
const E2 = "e2000000-0000-4000-8000-000000000002"; // ejecutivo de la cadena del gerente
const AJENO = "e9000000-0000-4000-8000-000000000009"; // fuera de la cadena
const G1 = "a1000000-0000-4000-8000-000000000001";
const C1 = "c1000000-0000-4000-8000-000000000001";

const inversion = (id: string, monto: string, fechaVencimiento: string, fechaDeposito: string | null = null) => ({
  id,
  monto: new Decimal(monto),
  fechaVencimiento,
  fechaDeposito,
  archivadoEn: null,
});
const clienteDe = (dueno: string, extra: Record<string, unknown> = {}) => ({
  id: C1,
  ejecutivoId: dueno,
  folio: "17",
  nombre: "Cliente Sintético Uno",
  telefono: "5500000101",
  notas: "Prefiere llamadas por la tarde",
  archivadoEn: null,
  inversiones: [
    inversion("f1000000-0000-4000-8000-000000000001", "100000.50", "2027-01-05", "2026-12-01"), // 20 días: «0 a 30 días»
    inversion("f2000000-0000-4000-8000-000000000002", "0.10", "2026-12-10"), // vencida hace 6 días: «Vencidas», por renovar
  ],
  historial: [{ origen: "ALTA", cambiadoEn: "2026-12-01T16:00:00Z" }],
  ...extra,
});

/** Etiquetas de datos que esta app no guarda ni muestra. */
const SENSIBLES = /\bRFC\b|\bCURP\b|\bCLABE\b|correo|e-mail|domicilio|nacimiento|\bINE\b|tarjeta|cuenta bancaria/i;
const TECNICO = /relation|does not exist|violates|PGRST|42P01|cartera_clientes/i;

const textos = async () => (await import("../../../src/aplicacion/carteraPropia/textos")) as unknown as { TEXTOS_CLIENTES: Record<string, string> };

type Pagina = (props: Record<string, unknown>) => Promise<ReactElement>;
const sinParametros = { searchParams: Promise.resolve({}) };

async function abrir(modulo: Promise<{ default: unknown }>, props: Record<string, unknown> = sinParametros): Promise<string> {
  const { default: Pagina } = (await modulo) as { default: Pagina };
  return renderToStaticMarkup(await Pagina(props));
}
const lista = (props: Record<string, unknown> = sinParametros) => abrir(import("../../../src/app/(app)/clientes/page"), props);
const nuevo = () => abrir(import("../../../src/app/(app)/clientes/nuevo/page"), {});
const conId = { params: Promise.resolve({ id: C1 }) };
const ficha = () => abrir(import("../../../src/app/(app)/clientes/[id]/page"), conId);
const editar = () => abrir(import("../../../src/app/(app)/clientes/[id]/editar/page"), conId);
const nuevaInversion = () => abrir(import("../../../src/app/(app)/clientes/[id]/inversiones/nueva/page"), conId);

/** La página redirige (redirect lanza) a `destino`. */
async function esperarRedireccion(abrirPagina: () => Promise<string>, destino: string) {
  const error = await abrirPagina().then(
    () => null,
    (e: unknown) => e,
  );
  // Un error que no es la redirección (por ejemplo, la página no existe) se deja pasar tal cual.
  if (error !== null && !(error instanceof Redireccion)) throw error;
  expect(error, "la página redirige").toBeInstanceOf(Redireccion);
  expect((error as Redireccion).destino).toBe(destino);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(HOY);
  s.rol = "EJECUTIVO";
  s.yo = YO;
  s.clientes = [clienteDe(YO)];
  s.cliente = clienteDe(YO);
  s.cadena = [{ id: E2, nombre: "Ana Alfa" }];
  s.falla = false;
  s.llamadasListar = [];
  s.llamadasLeer = [];
  s.admin = 0;
});
afterEach(() => vi.useRealTimers());

// ---------------------------------------------------------------------------
// /clientes: quién entra y qué lista se lee
// ---------------------------------------------------------------------------

describe("/clientes: el dueño ve su propia cartera", () => {
  it.each(["EJECUTIVO", "EXTERNO"])("%s ve sus clientes, leídos con la sesión y a su nombre", async (rol) => {
    s.rol = rol;
    const html = await lista();
    expect(html).toContain("Cliente Sintético Uno");
    expect(html).toContain("5500000101");
    expect(html).toContain("17"); // folio, solo para mostrar
    expect(s.llamadasListar).toEqual([{ cliente: s.CLIENTE_SESION, opciones: { ejecutivoId: YO, archivados: false } }]);
    expect(s.admin).toBe(0);
  });

  it("el dueño tiene «Nuevo cliente» hacia /clientes/nuevo, con el texto de textos.ts", async () => {
    const html = await lista();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.nuevoCliente);
    expect(html).toMatch(/href="\/clientes\/nuevo"/);
    expect(html).toContain(T.titulo);
  });

  it("cada cliente enlaza a su ficha", async () => {
    expect(await lista()).toMatch(new RegExp(`href="/clientes/${C1}"`));
  });

  it("?archivados=1 lee los archivados", async () => {
    await lista({ searchParams: Promise.resolve({ archivados: "1" }) });
    expect(s.llamadasListar[0].opciones).toEqual({ ejecutivoId: YO, archivados: true });
  });

  it("sin clientes muestra el texto de lista vacía de textos.ts", async () => {
    s.clientes = [];
    const html = await lista();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.sinClientes);
  });

  it("resumen de vencimientos con los cortes del parámetro, totales en MXN y desglose por inversión (regla 7)", async () => {
    const html = await lista();
    for (const titulo of ["Vencidas", "0 a 30 días"]) expect(html).toContain(titulo);
    expect(html).toContain("$100,000.50");
    expect(html).toContain("$0.10");
  });

  it("no muestra columnas sensibles", async () => {
    expect(await lista()).not.toMatch(SENSIBLES);
  });

  it("si la lectura falla, muestra el mensaje fijo y nada técnico", async () => {
    s.falla = true;
    const html = await lista();
    expect(html).toContain(MENSAJE_LECTURA);
    expect(html).not.toMatch(TECNICO);
  });

  it("un EJECUTIVO con ?ejecutivo= de otra persona se rechaza sin leer nada", async () => {
    const html = await lista({ searchParams: Promise.resolve({ ejecutivo: AJENO }) });
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.sinPermisoEjecutivo);
    expect(html).not.toContain("Cliente Sintético Uno");
    expect(s.llamadasListar).toEqual([]);
  });

  it.each(["", "ADMIN", "ejecutivo"])("un rol sin cartera ni cadena (%j) pasa a Inicio", async (rol) => {
    s.rol = rol;
    await esperarRedireccion(() => lista(), "/");
    expect(s.llamadasListar).toEqual([]);
  });
});

describe("/clientes: gerente y director leen su cadena, solo lectura", () => {
  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s sin ?ejecutivo= ve el selector de su cadena y no lee clientes", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    const html = await lista();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.eligeEjecutivo);
    expect(html).toContain("Ana Alfa");
    expect(html).toMatch(new RegExp(`value="${E2}"`));
    expect(s.llamadasListar).toEqual([]);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s con ?ejecutivo= de su cadena lee esa cartera, sin «Nuevo cliente»", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    s.clientes = [clienteDe(E2)];
    const html = await lista({ searchParams: Promise.resolve({ ejecutivo: E2 }) });
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain("Cliente Sintético Uno");
    expect(s.llamadasListar).toEqual([{ cliente: s.CLIENTE_SESION, opciones: { ejecutivoId: E2, archivados: false } }]);
    expect(html).not.toContain(T.nuevoCliente);
    expect(html).not.toMatch(/href="\/clientes\/nuevo"/);
    expect(html).toContain(T.soloLectura);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s con ?ejecutivo= fuera de su cadena se rechaza sin leer nada", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    const html = await lista({ searchParams: Promise.resolve({ ejecutivo: AJENO }) });
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.sinPermisoEjecutivo);
    expect(s.llamadasListar).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// /clientes/nuevo: alta del cliente con su primera inversión
// ---------------------------------------------------------------------------

describe("/clientes/nuevo", () => {
  it.each(["EJECUTIVO", "EXTERNO"])("%s ve el formulario de cliente e inversión, sin folio ni ejecutivo", async (rol) => {
    s.rol = rol;
    const html = await nuevo();
    for (const campo of ["nombre", "telefono", "notas", "monto", "fechaVencimiento", "fechaDeposito"]) {
      expect(html, campo).toMatch(new RegExp(`name="${campo}"`));
    }
    expect(html).not.toMatch(/name="(folio|ejecutivo|ejecutivoId|ejecutivo_id)"/);
  });

  it("no tiene campos sensibles y avisa que no se guardan (texto de textos.ts)", async () => {
    const html = await nuevo();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).not.toMatch(/name="(rfc|curp|clabe|correo|email|domicilio|nacimiento|cuenta|tarjeta)"/i);
    expect(html).toContain(T.avisoDatosSensibles);
  });

  it("el monto se pide en pesos (MXN)", async () => {
    expect(await nuevo()).toMatch(/MXN/);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s no da de alta: pasa a /clientes", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    await esperarRedireccion(nuevo, "/clientes");
  });
});

// ---------------------------------------------------------------------------
// /clientes/[id]: ficha del cliente
// ---------------------------------------------------------------------------

describe("/clientes/[id]: ficha", () => {
  it("el dueño ve datos, folio, notas e inversiones con días para vencer, grupo y «por renovar»", async () => {
    const html = await ficha();
    const { TEXTOS_CLIENTES: T } = await textos();
    for (const dato of ["Cliente Sintético Uno", "5500000101", "17", "Prefiere llamadas por la tarde", "$100,000.50", "$0.10"]) expect(html).toContain(dato);
    expect(html).toContain("0 a 30 días");
    expect(html).toContain("Vencidas");
    expect(html).toContain(T.porRenovar);
    expect(s.llamadasLeer).toEqual([{ cliente: s.CLIENTE_SESION, id: C1 }]);
  });

  it("el dueño ve Editar, Agregar inversión y Archivar; no hay ningún «Eliminar» ni «Borrar»", async () => {
    const html = await ficha();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toMatch(new RegExp(`href="/clientes/${C1}/editar"`));
    expect(html).toMatch(new RegExp(`href="/clientes/${C1}/inversiones/nueva"`));
    expect(html).toContain(T.archivar);
    expect(html).not.toMatch(/Eliminar|Borrar/);
  });

  it("muestra el historial de alta", async () => {
    const html = await ficha();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.historial);
    expect(html).toContain(T.historialAlta);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s ve la ficha de su cadena en solo lectura: sin Editar, Agregar inversión ni Archivar", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    s.cliente = clienteDe(E2);
    const html = await ficha();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain("Cliente Sintético Uno");
    expect(html).not.toMatch(/href="\/clientes\/[^"]+\/editar"/);
    expect(html).not.toMatch(/href="\/clientes\/[^"]+\/inversiones\/nueva"/);
    expect(html).not.toContain(T.archivar);
    expect(html).toContain(T.soloLectura);
  });

  it("no muestra datos sensibles", async () => {
    expect(await ficha()).not.toMatch(SENSIBLES);
  });

  it("un cliente que no existe o no se ve responde «no se encontró», sin detalle técnico", async () => {
    s.cliente = null;
    const html = await ficha().catch((e: unknown) => (e instanceof NoEncontrado ? "NOT_FOUND" : Promise.reject(e)));
    if (html !== "NOT_FOUND") {
      const { TEXTOS_CLIENTES: T } = await textos();
      expect(html).toContain(T.clienteNoEncontrado);
      expect(html).not.toMatch(TECNICO);
    }
  });

  it("si la lectura falla, muestra el mensaje fijo y nada técnico", async () => {
    s.falla = true;
    const html = await ficha();
    expect(html).toContain(MENSAJE_LECTURA);
    expect(html).not.toMatch(TECNICO);
  });

  it("un cliente archivado se marca y el dueño ya no ve Editar ni Agregar inversión", async () => {
    s.cliente = clienteDe(YO, { archivadoEn: "2026-12-10T12:00:00Z" });
    const html = await ficha();
    const { TEXTOS_CLIENTES: T } = await textos();
    expect(html).toContain(T.archivado);
    expect(html).not.toMatch(/href="\/clientes\/[^"]+\/editar"/);
    expect(html).not.toMatch(/href="\/clientes\/[^"]+\/inversiones\/nueva"/);
  });
});

// ---------------------------------------------------------------------------
// /clientes/[id]/editar y /clientes/[id]/inversiones/nueva
// ---------------------------------------------------------------------------

describe("/clientes/[id]/editar", () => {
  it("el dueño edita nombre, teléfono y notas; el folio se ve pero no es un campo, y no hay campo de ejecutivo", async () => {
    const html = await editar();
    for (const campo of ["nombre", "telefono", "notas"]) expect(html, campo).toMatch(new RegExp(`name="${campo}"`));
    expect(html).toContain('value="Cliente Sintético Uno"');
    expect(html).toContain("17");
    expect(html).not.toMatch(/name="(folio|ejecutivo|ejecutivoId|ejecutivo_id)"/);
    expect(html).not.toMatch(/name="(rfc|curp|clabe|correo|email|domicilio|nacimiento)"/i);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s no edita: pasa a la ficha", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    s.cliente = clienteDe(E2);
    await esperarRedireccion(editar, `/clientes/${C1}`);
  });

  it("un cliente archivado no se edita: pasa a la ficha", async () => {
    s.cliente = clienteDe(YO, { archivadoEn: "2026-12-10T12:00:00Z" });
    await esperarRedireccion(editar, `/clientes/${C1}`);
  });
});

describe("/clientes/[id]/inversiones/nueva", () => {
  it("el dueño ve el formulario de inversión en MXN, sin campos de cliente ni de ejecutivo", async () => {
    const html = await nuevaInversion();
    for (const campo of ["monto", "fechaVencimiento", "fechaDeposito"]) expect(html, campo).toMatch(new RegExp(`name="${campo}"`));
    expect(html).toMatch(/MXN/);
    expect(html).not.toMatch(/name="(folio|ejecutivo|ejecutivoId|ejecutivo_id|cliente_id)"/);
  });

  it.each(["GERENTE", "DIRECTOR_REGIONAL"])("%s no agrega inversiones: pasa a la ficha", async (rol) => {
    s.rol = rol;
    s.yo = G1;
    s.cliente = clienteDe(E2);
    await esperarRedireccion(nuevaInversion, `/clientes/${C1}`);
  });

  it("a un cliente archivado no se le agregan inversiones: pasa a la ficha", async () => {
    s.cliente = clienteDe(YO, { archivadoEn: "2026-12-10T12:00:00Z" });
    await esperarRedireccion(nuevaInversion, `/clientes/${C1}`);
  });
});
