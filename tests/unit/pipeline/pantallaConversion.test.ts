import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ComponentType, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contarPorEstatus, leerFiltros, type ProspectoFila } from "../../../src/aplicacion/pipeline/filtros";
import { filaParaPantalla } from "../../../src/aplicacion/pipeline/vista";
import { ProveedorNotificaciones } from "../../../src/componentes/ui/Notificaciones";

/*
 * Decisión h, V-6 (plan C:\dev\informes\cartera_propia_tramo7_v6_plan.md §3):
 * «Pasar a cliente» y «Convertidos» en /pipeline, en pantalla. Pruebas
 * unitarias de la fase roja; las e2e EC-1 a EC-3 se corren al final de V-6.
 * - UP-1: el botón «Pasar a cliente <nombre>» en una fila convertible.
 * - UP-2 (GUARDA declarada en el plan): una fila ajena y una archivada no lo
 *   muestran. Pasa desde la fase roja porque el botón todavía no existe.
 * - UP-3: el enlace «Convertidos» en «Qué prospectos ver».
 * - UP-4: en «Convertidos», la insignia «Convertido» y el enlace al cliente,
 *   sin «Editar», «Archivar» ni «Pasar a cliente».
 * - UP-5: el diálogo DialogoPasarACliente.
 * - UP-6: page.tsx lee los convertidos solo con ?convertidos=1.
 * - UP-7: listarProspectos lee cliente_id y lo entrega como clienteId.
 * - UP-8: el botón de la fila pasa al diálogo el teléfono sin formato.
 * Props nuevas que se fijan aquí (P-V6-1): Pipeline recibe `convertibles`
 * (ids que pueden pasar a cliente) y `clientes` (id del prospecto -> id del
 * cliente). Mismo patrón que tests/unit/carteraPropia/paginaClientes.test.ts:
 * componente real, servidor simulado y HTML. Todo sintético.
 */

const s = vi.hoisted(() => ({
  rol: "EJECUTIVO" as string,
  yo: "e1000000-0000-4000-8000-000000000001",
  activos: [] as unknown[],
  convertidos: [] as unknown[],
  llamadasListar: [] as { archivados?: boolean; convertidos?: boolean }[],
  CLIENTE_SESION: { soy: "cliente de la sesión" },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Error(`REDIRECT:${destino}`);
  },
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }),
  usePathname: () => "/pipeline",
  useSearchParams: () => new URLSearchParams(),
}));
// next/form necesita el enrutador de la app; fuera de Next se sustituye por un <form> simple.
vi.mock("next/form", () => ({ default: (props: Record<string, unknown>) => createElement("form", props) }));
vi.mock("../../../src/servidor/sesion", () => ({
  exigirUsuario: async () => ({ id: s.yo, authId: "a-1", nombre: "Usuaria Sintética", rol: s.rol, sucursal: { id: "suc-1", nombre: "Sucursal Norte" }, sistemas: false }),
}));
vi.mock("../../../src/servidor/supabase/servidor", () => ({ crearClienteServidor: async () => s.CLIENTE_SESION }));
vi.mock("../../../src/servidor/parametros", () => ({
  leerParametrosPipeline: async () => ({ ok: true, valor: { diasAvisoSeguimiento: 60 } }),
}));
vi.mock("../../../src/servidor/pipeline/consultas", () => ({
  MENSAJE_ERROR_LECTURA_PIPELINE: "No se pudo leer el pipeline. Recarga la página en unos minutos; si sigue igual, avisa a quien administra el sistema.",
  listarProspectos: async (_cliente: unknown, opciones: { archivados?: boolean; convertidos?: boolean }) => {
    s.llamadasListar.push(opciones);
    if (opciones.convertidos) return s.convertidos;
    return opciones.archivados ? [] : s.activos;
  },
  contarArchivados: async () => 0,
  ejecutivosVisibles: async () => [],
}));
// Las acciones del servidor no son el tema aquí (V-4): se sustituyen.
vi.mock("../../../src/app/(app)/pipeline/acciones", () => ({
  crearProspecto: async () => ({ ok: true, id: "x", avisos: [] }),
  editarProspecto: async () => ({ ok: true, id: "x", avisos: [] }),
  archivarProspecto: async () => ({ ok: true, id: "x", avisos: [] }),
  restaurarProspecto: async () => ({ ok: true, id: "x", avisos: [] }),
  confirmarImportacion: async () => ({ ok: true, insertadas: 0 }),
  pasarACliente: async () => ({ ok: true, id: "c1000000-0000-4000-8000-000000000001", folio: "17" }),
}));

const YO = "e1000000-0000-4000-8000-000000000001";
const OTRO = "e2000000-0000-4000-8000-000000000002";
const P1 = "a1000000-0000-4000-8000-000000000001";
const P2 = "a2000000-0000-4000-8000-000000000002";
const P_CONV = "a3000000-0000-4000-8000-000000000003";
const C1 = "c1000000-0000-4000-8000-000000000001";
const HOY = "2026-12-22";

const NOMBRE = "Prospecto Sintético Uno";
const NOMBRE_CONVERTIDO = "Prospecto Sintético Convertido";

const prospecto = (id: string, nombre: string, extra: Partial<ProspectoFila> = {}): ProspectoFila => ({
  id,
  ejecutivoId: YO,
  ejecutivo: "Usuaria Sintética",
  nombre,
  contacto: "5500000801",
  comentarios: "Llamar después de las 5",
  estatus: "INTERESADO",
  seguimiento: "2027-01-05",
  archivadoEn: null,
  convertidoEn: null,
  ...extra,
});

const CONVERTIDO = { ...prospecto(P_CONV, NOMBRE_CONVERTIDO, { convertidoEn: "2026-12-21T16:00:00Z" }), clienteId: C1 };

/** Pipeline real, con las props nuevas (todavía no tipadas: fase roja). */
async function pipeline(opciones: {
  readonly url?: Record<string, string>;
  readonly filas: readonly ProspectoFila[];
  readonly convertibles?: readonly string[];
  readonly clientes?: Readonly<Record<string, string>>;
  readonly superior?: boolean;
}): Promise<string> {
  const { Pipeline } = (await import("../../../src/app/(app)/pipeline/Pipeline")) as unknown as { Pipeline: ComponentType<Record<string, unknown>> };
  const filtros = leerFiltros(opciones.url ?? {});
  const props = {
    filtros,
    filas: opciones.filas.map((f) => filaParaPantalla(f, HOY, YO)),
    totalSinFiltrar: opciones.filas.length,
    totalArchivados: 0,
    conteo: contarPorEstatus([]),
    superior: opciones.superior ?? false,
    conEnvio: false,
    ejecutivos: [],
    semanas: [{ lunes: "2026-12-21", texto: "21 al 25 de diciembre de 2026" }],
    semanaElegida: { lunes: "2026-12-21", texto: "21 al 25 de diciembre de 2026" },
    contexto: { hoy: HOY, diasAvisoSeguimiento: 60, activos: [] },
    convertibles: opciones.convertibles ?? [],
    clientes: opciones.clientes ?? {},
  };
  return renderToStaticMarkup(createElement(ProveedorNotificaciones, null, createElement(Pipeline, props)));
}

/** La página real de /pipeline, con el servidor simulado. */
async function pagina(url: Record<string, string>): Promise<string> {
  const { default: Pagina } = (await import("../../../src/app/(app)/pipeline/page")) as unknown as {
    default: (p: Record<string, unknown>) => Promise<ReactElement>;
  };
  return renderToStaticMarkup(createElement(ProveedorNotificaciones, null, await Pagina({ searchParams: Promise.resolve(url) })));
}

/** Las etiquetas <a …> del HTML que contienen `fragmento`. */
const enlacesCon = (html: string, fragmento: string) => (html.match(/<a\b[^>]*>/g) ?? []).filter((a) => a.includes(fragmento));

beforeEach(() => {
  s.rol = "EJECUTIVO";
  s.activos = [];
  s.convertidos = [];
  s.llamadasListar = [];
});

describe("V-6: «Pasar a cliente» en la fila del Pipeline", () => {
  it("UP-1: una fila convertible muestra el botón «Pasar a cliente <nombre>»", async () => {
    const html = await pipeline({ filas: [prospecto(P1, NOMBRE)], convertibles: [P1] });
    expect(html).toContain(`aria-label="Pasar a cliente ${NOMBRE}"`);
  });

  // GUARDA declarada en el plan (§3): pasa desde la fase roja porque el botón
  // todavía no existe, y debe seguir pasando en la fase verde.
  it("UP-2 (guarda): una fila ajena (vista del gerente) y una fila archivada no muestran el botón", async () => {
    const ajena = await pipeline({ filas: [prospecto(P2, "Prospecto Sintético Ajeno", { ejecutivoId: OTRO, ejecutivo: "Otro Ejecutivo" })], superior: true });
    expect(ajena).toContain("Prospecto Sintético Ajeno");
    expect(ajena).not.toContain("Pasar a cliente");
    const archivada = await pipeline({ url: { archivados: "1" }, filas: [prospecto(P1, NOMBRE, { archivadoEn: "2026-12-20T16:00:00Z" })] });
    expect(archivada).toContain(NOMBRE);
    expect(archivada).not.toContain("Pasar a cliente");
  });
});

describe("V-6: filtro «Convertidos»", () => {
  it("UP-3: «Qué prospectos ver» tiene «Convertidos» hacia /pipeline?convertidos=1, marcado solo cuando está activo", async () => {
    const normal = await pipeline({ filas: [prospecto(P1, NOMBRE)] });
    const enNormal = enlacesCon(normal, 'href="/pipeline?convertidos=1"');
    expect(enNormal).toHaveLength(1);
    expect(enNormal[0]).not.toContain('aria-current="page"');
    expect(normal).toMatch(/href="\/pipeline\?convertidos=1"[^>]*>[^<]*Convertidos</);

    const vista = await pipeline({ url: { convertidos: "1" }, filas: [CONVERTIDO], clientes: { [P_CONV]: C1 } });
    const enVista = enlacesCon(vista, 'href="/pipeline?convertidos=1"');
    expect(enVista).toHaveLength(1);
    expect(enVista[0]).toContain('aria-current="page"');
  });

  it("UP-4: en «Convertidos» la fila lleva la insignia «Convertido» y el enlace a su cliente, sin «Editar», «Archivar» ni «Pasar a cliente»", async () => {
    const html = await pipeline({ url: { convertidos: "1" }, filas: [CONVERTIDO], convertibles: [], clientes: { [P_CONV]: C1 } });
    expect(html).toContain("Prospectos convertidos");
    expect(html).toMatch(/>\s*Convertido\s*</);
    const alCliente = enlacesCon(html, `href="/clientes/${C1}"`);
    expect(alCliente.length).toBeGreaterThan(0);
    expect(alCliente[0]).toContain(`aria-label="Ver cliente ${NOMBRE_CONVERTIDO}"`);
    expect(html).not.toContain(`aria-label="Editar ${NOMBRE_CONVERTIDO}"`);
    expect(html).not.toContain(`aria-label="Archivar ${NOMBRE_CONVERTIDO}"`);
    expect(html).not.toContain(`aria-label="Pasar a cliente ${NOMBRE_CONVERTIDO}"`);
  });
});

describe("V-6: el diálogo «Pasar a cliente»", () => {
  it("UP-5: muestra los datos del prospecto en solo lectura y pide la primera inversión", async () => {
    const { DialogoPasarACliente } = (await import("../../../src/app/(app)/pipeline/DialogoPasarACliente")) as unknown as {
      DialogoPasarACliente: ComponentType<Record<string, unknown>>;
    };
    const html = renderToStaticMarkup(
      createElement(DialogoPasarACliente, { abierto: true, prospecto: { id: P1, nombre: NOMBRE, contacto: "5500000801" }, alCerrar: () => undefined }),
    );
    expect(html).toMatch(/<h2[^>]*>\s*Pasar a cliente/);
    expect(html).toContain("Datos del prospecto");
    expect(html).toContain(NOMBRE);
    expect(html).toContain("5500000801");
    // El nombre y el teléfono no son campos: solo se muestran.
    expect(html).not.toMatch(/<input[^>]*name="(nombre|contacto|telefono)"/);
    expect(html).not.toContain(`value="${NOMBRE}"`);
    for (const etiqueta of ["Monto (MXN)", "Fecha de vencimiento", "Fecha del depósito"]) expect(html).toContain(etiqueta);
    expect(html).toContain("Se crea el cliente con su primera inversión. El prospecto deja de contar en el Pipeline y queda en Convertidos.");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>[\s\S]*?Pasar a cliente[\s\S]*?<\/button>/);
  });
});

describe("V-6: el botón de la fila abre el diálogo con el teléfono sin formato", () => {
  // Sin jsdom en el proyecto no se puede pulsar el botón: se revisa el código de
  // Pipeline.tsx, como tests/unit/envio/envioExterno.test.ts. La conducta en el
  // navegador la cubre EC-1 («5500000801» dentro del diálogo).
  it("UP-8: setConversion recibe f.valores.contacto (sin formato) y no fila.contacto (con formato)", () => {
    const codigo = readFileSync(path.join(process.cwd(), "src/app/(app)/pipeline/Pipeline.tsx"), "utf8").replace(/\r/g, "");
    const llamada = codigo.match(/setConversion\(\{[^}]*\}\)/g) ?? [];
    expect(llamada).toHaveLength(1);
    expect(llamada[0]).toContain("contacto: f.valores.contacto");
    expect(llamada[0]).not.toContain("contacto: fila.contacto");
  });
});

describe("V-6: la página /pipeline lee los convertidos", () => {
  it("UP-6: con ?convertidos=1 lee los convertidos y los muestra; sin el parámetro no los lee", async () => {
    s.activos = [prospecto(P1, NOMBRE)];
    s.convertidos = [CONVERTIDO];

    const conFiltro = await pagina({ convertidos: "1" });
    expect(s.llamadasListar).toContainEqual({ convertidos: true });
    expect(conFiltro).toContain(NOMBRE_CONVERTIDO);
    expect(conFiltro).toContain(`href="/clientes/${C1}"`);

    s.llamadasListar = [];
    const sinFiltro = await pagina({});
    expect(s.llamadasListar.some((o) => o.convertidos === true)).toBe(false);
    expect(sinFiltro).not.toContain(NOMBRE_CONVERTIDO);
    // El dueño EJECUTIVO ve el botón en su prospecto activo (puedePasarACliente en el servidor).
    expect(sinFiltro).toContain(`aria-label="Pasar a cliente ${NOMBRE}"`);
  });
});

describe("V-6: la lectura del Pipeline trae el cliente de cada convertido", () => {
  it("UP-7: listarProspectos pide cliente_id y lo entrega como clienteId", async () => {
    const real = await vi.importActual<typeof import("../../../src/servidor/pipeline/consultas")>("../../../src/servidor/pipeline/consultas");
    const llamadas: [string, ...unknown[]][] = [];
    const consulta: Record<string, unknown> = {};
    for (const m of ["select", "is", "not", "order"]) {
      consulta[m] = (...args: unknown[]) => {
        llamadas.push([m, ...args]);
        return consulta;
      };
    }
    const fila = {
      id: P_CONV,
      ejecutivo_id: YO,
      nombre: NOMBRE_CONVERTIDO,
      contacto: "5500000801",
      comentarios: "",
      estatus: "INTERESADO",
      seguimiento: null,
      archivado_en: null,
      convertido_en: "2026-12-21T16:00:00Z",
      cliente_id: C1,
      ejecutivo: { nombre: "Usuaria Sintética" },
    };
    consulta.then = (resolver: (v: unknown) => unknown) => Promise.resolve({ data: [fila], error: null }).then(resolver);
    const cliente = { from: () => consulta };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const filas = await real.listarProspectos(cliente as any, { convertidos: true });
    const columnas = llamadas.find(([m]) => m === "select")?.[1];
    expect(String(columnas)).toMatch(/\bcliente_id\b/);
    expect((filas[0] as ProspectoFila & { clienteId?: string | null }).clienteId).toBe(C1);
  });
});
