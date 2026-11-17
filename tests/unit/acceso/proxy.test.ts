import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Cliente falso de Supabase: getClaims responde según el escenario y, como el
// real, puede llamar a setAll con cookies nuevas y encabezados de caché.
const escenario = vi.hoisted(() => ({ conSesion: false, refresca: false, aal: "aal2" as string | undefined }));
const crearCliente = vi.hoisted(() => vi.fn());

vi.mock("@supabase/ssr", () => ({
  createServerClient: crearCliente.mockImplementation(
    (_url: string, _llave: string, opciones: { cookies: { setAll: (c: unknown[], h: Record<string, string>) => void } }) => ({
      auth: {
        getClaims: async () => {
          if (escenario.refresca) {
            opciones.cookies.setAll([{ name: "sb-local-auth-token", value: "renovada", options: { path: "/" } }], {
              "cache-control": "private, no-cache, no-store, must-revalidate, max-age=0",
              pragma: "no-cache",
            });
          }
          return escenario.conSesion
            ? { data: { claims: { sub: "00000000-0000-4000-8000-000000000001", ...(escenario.aal === undefined ? {} : { aal: escenario.aal }) } }, error: null }
            : { data: null, error: null };
        },
      },
    }),
  ),
}));

const { proxy, config: proxyConfig } = await import("../../../src/proxy");
const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server");
const { actualizarSesion } = await import("../../../src/servidor/supabase/proxy");
const { ARCHIVOS_PUBLICOS, rutaSinRefresco } = await import("../../../src/aplicacion/acceso/rutas");
const { configSupabase } = await import("../../../src/servidor/supabase/config");
const { MENSAJE_SESION_EXPIRADA } = await import("../../../src/componentes/acceso/textos");

const peticion = (ruta: string, host = "127.0.0.1:3000") =>
  new NextRequest(`http://127.0.0.1:3000${ruta}`, { headers: { host } });

beforeEach(() => {
  escenario.conSesion = false;
  escenario.refresca = false;
  escenario.aal = "aal2";
  crearCliente.mockClear();
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "llave-sintetica-de-prueba");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("rutaSinRefresco", () => {
  it.each([
    "/acceso",
    "/acceso/salir",
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/favicon.ico",
    "/logo-blanco.png",
    "/logo-crediflexi.png",
    "/logo-encabezado-excel.png",
    "/logos-crediflexi-rami-sise.png",
  ])("%s queda fuera del refresco de sesión", (ruta) => {
    expect(rutaSinRefresco(ruta)).toBe(true);
  });

  it.each(["/", "/cotizador", "/cotizador/pdf", "/diseno", "/accesos", "/acceso-falso", "/_next/data/x.json", "/logo-blanco.png/x", "/otro.png"])(
    "%s pide sesión",
    (ruta) => {
      expect(rutaSinRefresco(ruta)).toBe(false);
    },
  );

  it("la lista de archivos públicos coincide con la carpeta public", () => {
    const enDisco = readdirSync(path.join(process.cwd(), "public"), { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => `/${path.relative(path.join(process.cwd(), "public"), path.join(d.parentPath, d.name)).split(path.sep).join("/")}`)
      .sort();
    expect([...ARCHIVOS_PUBLICOS].sort()).toEqual(enDisco);
  });
});

describe("actualizarSesion", () => {
  it("sin sesión redirige a /acceso con la ruta y la consulta en siguiente", async () => {
    const r = await actualizarSesion(peticion("/cotizador?monto=50000&plazo=12"));
    expect(r.status).toBe(307);
    const destino = new URL(r.headers.get("location")!);
    expect(destino.pathname).toBe("/acceso");
    expect(destino.searchParams.get("siguiente")).toBe("/cotizador?monto=50000&plazo=12");
  });

  it("en la raíz sin sesión redirige a /acceso sin siguiente", async () => {
    const r = await actualizarSesion(peticion("/"));
    expect(r.status).toBe(307);
    const destino = new URL(r.headers.get("location")!);
    expect(destino.pathname).toBe("/acceso");
    expect(destino.searchParams.has("siguiente")).toBe(false);
  });

  it("la redirección conserva las cookies y los encabezados de caché que dio setAll", async () => {
    escenario.refresca = true;
    const r = await actualizarSesion(peticion("/cotizador"));
    expect(r.status).toBe(307);
    expect(r.cookies.get("sb-local-auth-token")?.value).toBe("renovada");
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
  });

  it("con sesión deja pasar y devuelve las cookies renovadas con sus encabezados", async () => {
    escenario.conSesion = true;
    escenario.refresca = true;
    const r = await actualizarSesion(peticion("/cotizador"));
    expect(r.status).toBe(200);
    expect(r.headers.get("location")).toBeNull();
    expect(r.cookies.get("sb-local-auth-token")?.value).toBe("renovada");
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    expect(r.headers.get("pragma")).toBe("no-cache");
  });

  it.each(["/acceso", "/acceso/salir", "/_next/static/chunks/app.js", "/_next/image?url=%2Flogo-blanco.png&w=640&q=75", "/favicon.ico", "/logo-blanco.png"])(
    "%s pasa sin crear cliente de Supabase",
    async (ruta) => {
      const r = await actualizarSesion(peticion(ruta));
      expect(r.status).toBe(200);
      expect(crearCliente).not.toHaveBeenCalled();
    },
  );
});

describe("actualizarSesion: sesión sin segundo factor (aal1)", () => {
  beforeEach(() => {
    escenario.conSesion = true;
    escenario.aal = "aal1";
  });

  it("una navegación va al segundo factor con la ruta y la consulta en siguiente", async () => {
    const r = await actualizarSesion(peticion("/cotizador?monto=50000"));
    expect(r.status).toBe(307);
    const destino = new URL(r.headers.get("location")!);
    expect(destino.pathname).toBe("/acceso/segundo-factor");
    expect(destino.searchParams.get("siguiente")).toBe("/cotizador?monto=50000");
  });

  it("en la raíz va al segundo factor sin siguiente", async () => {
    const destino = new URL((await actualizarSesion(peticion("/"))).headers.get("location")!);
    expect(destino.pathname).toBe("/acceso/segundo-factor");
    expect(destino.searchParams.has("siguiente")).toBe(false);
  });

  it("un token sin claim aal cuenta como aal1", async () => {
    escenario.aal = undefined;
    expect(new URL((await actualizarSesion(peticion("/pipeline"))).headers.get("location")!).pathname).toBe("/acceso/segundo-factor");
  });

  it("un POST o una acción recibe 401 en text/plain, no HTML", async () => {
    const r = await actualizarSesion(
      new NextRequest("http://127.0.0.1:3000/cotizador/pdf", { method: "POST", headers: { host: "127.0.0.1:3000" }, body: "{}" }),
    );
    expect(r.status).toBe(401);
    expect(r.headers.get("content-type")).toBe("text/plain");
  });

  it("la redirección conserva las cookies renovadas", async () => {
    escenario.refresca = true;
    expect((await actualizarSesion(peticion("/cotizador"))).cookies.get("sb-local-auth-token")?.value).toBe("renovada");
  });

  it("/acceso/segundo-factor queda fuera del proxy (sin bucle)", () => {
    expect(rutaSinRefresco("/acceso/segundo-factor")).toBe(true);
  });
});

describe("actualizarSesion: peticiones que no son de navegación", () => {
  const post = (ruta: string, encabezados: Record<string, string> = {}) =>
    new NextRequest(`http://127.0.0.1:3000${ruta}`, {
      method: "POST",
      headers: { host: "127.0.0.1:3000", "content-type": "application/json", ...encabezados },
      body: "{}",
    });

  it("un POST sin sesión (el PDF) recibe 401 con texto en español, no una redirección a HTML", async () => {
    const r = await actualizarSesion(post("/cotizador/pdf"));
    expect(r.status).toBe(401);
    expect(r.headers.get("location")).toBeNull();
    expect(await r.text()).toBe(MENSAJE_SESION_EXPIRADA);
  });

  it("el 401 es text/plain exacto: así Next pasa el mensaje a la acción que falló", async () => {
    const r = await actualizarSesion(post("/cotizador", { "next-action": "abc123" }));
    expect(r.status).toBe(401);
    expect(r.headers.get("content-type")).toBe("text/plain");
    expect(r.headers.get("cache-control")).toBe("no-store");
  });

  it("una petición con Next-Action sin sesión recibe 401 aunque no sea POST", async () => {
    const r = await actualizarSesion(new NextRequest("http://127.0.0.1:3000/cotizador", { headers: { host: "127.0.0.1:3000", "next-action": "abc123" } }));
    expect(r.status).toBe(401);
  });

  it("el 401 conserva las cookies y los encabezados de caché que dio setAll", async () => {
    escenario.refresca = true;
    const r = await actualizarSesion(post("/cotizador/pdf"));
    expect(r.status).toBe(401);
    expect(r.cookies.get("sb-local-auth-token")?.value).toBe("renovada");
  });

  it("un GET sin sesión sigue redirigiendo a /acceso", async () => {
    expect((await actualizarSesion(peticion("/cotizador"))).status).toBe(307);
  });

  it("con sesión, un POST pasa", async () => {
    escenario.conSesion = true;
    expect((await actualizarSesion(post("/cotizador/pdf"))).status).toBe(200);
  });
});

describe("proxy", () => {
  it("un Host no local sigue dando 403 antes de todo, sin tocar Supabase", async () => {
    const r = await proxy(peticion("/cotizador", "ejemplo.com"));
    expect(r.status).toBe(403);
    expect(crearCliente).not.toHaveBeenCalled();
  });

  it("un Host no local da 403 también en /acceso y en los estáticos", async () => {
    for (const ruta of ["/acceso", "/_next/static/chunks/app.js", "/logo-blanco.png"]) {
      expect((await proxy(peticion(ruta, "ejemplo.com"))).status).toBe(403);
    }
  });

  it("con Host local y sin sesión redirige a /acceso", async () => {
    const r = await proxy(peticion("/diseno"));
    expect(r.status).toBe(307);
    expect(new URL(r.headers.get("location")!).pathname).toBe("/acceso");
  });
});

// Sprint 8a: el proxy corre en TODO, también en /biblioteca/subir. Con el
// archivo topado en 4 MiB (más 64 KiB del formulario), el cuerpo cabe en
// proxyClientMaxBodySize (next.config.ts) y el proxy ya no lo recorta, así que
// esa ruta recupera el refresco de sesión. La ruta conserva sus propias
// guardias (host, Origin, sesión, rol, tipo y tamaño): ver guardias.test.ts.
describe("proxy: matcher", () => {
  it("exporta exactamente un matcher que cubre todas las rutas", () => {
    expect(proxyConfig).toEqual({ matcher: ["/(.*)"] });
  });

  it.each(["/biblioteca/subir", "/biblioteca/subir?x=1", "/biblioteca/subir/"])("%s SÍ pasa por el proxy", (url) => {
    expect(unstable_doesMiddlewareMatch({ config: proxyConfig, url })).toBe(true);
  });

  it("un POST sin sesión a /biblioteca/subir recibe el 401 del proxy (refresco de sesión recuperado)", async () => {
    const r = await proxy(
      new NextRequest("http://127.0.0.1:3000/biblioteca/subir", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "multipart/form-data; boundary=x" },
        body: "--x--",
      }),
    );
    expect(r.status).toBe(401);
    expect(crearCliente).toHaveBeenCalled();
  });

  it("/biblioteca/subir con Host no permitido recibe el 403 del proxy", async () => {
    const r = await proxy(peticion("/biblioteca/subir", "ejemplo.com"));
    expect(r.status).toBe(403);
  });

  it.each([
    "/",
    "/biblioteca",
    "/biblioteca/subir/x",
    "/biblioteca/subirx",
    "/biblioteca/0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f/archivo",
    "/bibliotecas/subir",
    "/otra/biblioteca/subir",
    "/acceso",
    "/acceso/salir",
    "/cotizador",
    "/cotizador/pdf",
    "/pipeline/importar",
    "/_next/static/x",
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/favicon.ico",
    "/logo-blanco.png",
  ])("%s sigue pasando por el proxy", (url) => {
    expect(unstable_doesMiddlewareMatch({ config: proxyConfig, url })).toBe(true);
  });

  // Siguen como estaban: pasan por el proxy (guardia de host) pero sin refresco de sesión.
  it.each(["/_next/static/chunks/app.js", "/favicon.ico", ...ARCHIVOS_PUBLICOS])("%s sigue sin refresco de sesión", (ruta) => {
    expect(unstable_doesMiddlewareMatch({ config: proxyConfig, url: ruta })).toBe(true);
    expect(rutaSinRefresco(ruta)).toBe(true);
  });
});

// Vercel limita a 4.5 MB el cuerpo de una petición a una función
// (documentación de Vercel, Functions Limits). Los topes de la app caben bajo
// ese límite y bajo proxyClientMaxBodySize, así el proxy no recorta nada.
describe("topes de subida contra el proxy y Vercel", () => {
  const LIMITE_VERCEL = 4_500_000; // 4.5 MB en base decimal, la lectura más estricta.

  it("proxyClientMaxBodySize deja pasar la subida de la Biblioteca y la importación del Excel completas", async () => {
    const { default: config } = await import("../../../next.config");
    const { TOPE_CUERPO } = await import("../../../src/aplicacion/biblioteca/reglas");
    const { TOPES_IMPORTACION } = await import("../../../src/aplicacion/excel/archivo");
    expect(config.experimental?.proxyClientMaxBodySize).toBe("6mb");
    const proxyBytes = 6 * 1024 * 1024;
    expect(TOPE_CUERPO).toBeLessThan(proxyBytes);
    expect(TOPES_IMPORTACION.bytes).toBeLessThan(proxyBytes);
    expect(TOPE_CUERPO).toBeLessThan(LIMITE_VERCEL);
    expect(TOPES_IMPORTACION.bytes).toBeLessThan(LIMITE_VERCEL);
  });
});

describe("configSupabase", () => {
  it("sin variables de entorno lanza un error en español que dice qué hacer", () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "");
    expect(() => configSupabase()).toThrow(/npm run dev/);
  });

  it("no lee variables con el prefijo NEXT_PUBLIC_", () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    expect(() => configSupabase()).toThrow();
  });

  it("con las dos variables devuelve la URL y la llave", () => {
    expect(configSupabase()).toEqual({ url: "http://127.0.0.1:54321", llavePublicable: "llave-sintetica-de-prueba" });
  });
});
