import { describe, expect, it } from "vitest";
import { Decimal } from "../../../src/domain/comun/decimal";

// Decisión h, UC-2 y UC-3 (plan C:\dev\informes\cartera_propia_tramo7_plan.md
// §2.1 y §3.1). Funciones puras de «Pasar a cliente»:
// - datosDeConversion(prospecto, inversion): copia el nombre y el contacto
//   (como teléfono); no copia comentarios, estatus ni seguimiento. Pide la
//   primera inversión (P-3): monto mayor que 0 como Decimal, nunca number, y
//   fecha de vencimiento; la de depósito es opcional.
// - puedePasarACliente(usuario, prospecto): solo el dueño EJECUTIVO o EXTERNO
//   (decisión e), con el prospecto activo y sin convertir.
// import() dinámico: mientras no exista el módulo, falla por «módulo no encontrado».

interface Prospecto {
  readonly id: string;
  readonly ejecutivoId: string;
  readonly nombre: string;
  readonly contacto: string;
  readonly comentarios: string;
  readonly estatus: string;
  readonly seguimiento: string | null;
  readonly archivadoEn: string | null;
  readonly convertidoEn: string | null;
}
type ResultadoConversion =
  | {
      readonly ok: true;
      readonly valor: {
        readonly cliente: Record<string, unknown>;
        readonly inversion: { readonly monto: Decimal; readonly fechaVencimiento: string; readonly fechaDeposito: string | null };
      };
    }
  | { readonly ok: false; readonly errores: Record<string, string> };

const conversion = () =>
  import("../../../src/aplicacion/carteraPropia/conversion") as unknown as Promise<{
    datosDeConversion: (p: Prospecto, inversion: unknown) => ResultadoConversion;
    puedePasarACliente: (u: { id: string; rol: string; sistemas?: boolean }, p: Prospecto) => boolean;
  }>;

const YO = "e1000000-0000-4000-8000-000000000001";
const OTRO = "e2000000-0000-4000-8000-000000000002";
const prospecto = (cambios: Partial<Prospecto> = {}): Prospecto => ({
  id: "p1000000-0000-4000-8000-000000000001",
  ejecutivoId: YO,
  nombre: "Prospecto Sintético Uno",
  contacto: "5500000301",
  comentarios: "Llamar después de las 5",
  estatus: "INTERESADO",
  seguimiento: "2027-01-10",
  archivadoEn: null,
  convertidoEn: null,
  ...cambios,
});
const inversion = { monto: "25000.50", fechaVencimiento: "2027-06-30", fechaDeposito: null };

describe("UC-2: datos que pasan del prospecto al cliente, con su primera inversión", () => {
  it("UC-2: copia nombre y teléfono, nada más; exige la primera inversión con monto Decimal y mensajes en español", async () => {
    const { datosDeConversion } = await conversion();
    const r = datosDeConversion(prospecto(), inversion);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.cliente).toEqual({ nombre: "Prospecto Sintético Uno", telefono: "5500000301" });
    expect(r.valor.inversion.monto).toBeInstanceOf(Decimal);
    expect(r.valor.inversion.monto.toFixed(2)).toBe("25000.50");
    expect(typeof r.valor.inversion.monto).not.toBe("number");
    expect(r.valor.inversion.fechaVencimiento).toBe("2027-06-30");
    expect(r.valor.inversion.fechaDeposito).toBeNull();
    const conDeposito = datosDeConversion(prospecto(), { ...inversion, fechaDeposito: "2026-12-20" });
    expect(conDeposito.ok && conDeposito.valor.inversion.fechaDeposito).toBe("2026-12-20");

    for (const [monto, campo] of [
      ["0", "monto"],
      ["-1", "monto"],
      ["abc", "monto"],
      ["100.123", "monto"],
    ] as const) {
      const malo = datosDeConversion(prospecto(), { ...inversion, monto });
      expect(malo.ok, monto).toBe(false);
      if (!malo.ok) {
        expect(Object.keys(malo.errores)).toContain(campo);
        expect(malo.errores[campo]).toMatch(/monto/i);
      }
    }
    const sinFecha = datosDeConversion(prospecto(), { ...inversion, fechaVencimiento: "" });
    expect(sinFecha.ok).toBe(false);
    if (!sinFecha.ok) expect(Object.keys(sinFecha.errores)).toContain("fechaVencimiento");
    const fechaFalsa = datosDeConversion(prospecto(), { ...inversion, fechaVencimiento: "2027-02-30" });
    expect(fechaFalsa.ok).toBe(false);
    // El monto como number no se acepta: viaja siempre como texto.
    expect(datosDeConversion(prospecto(), { ...inversion, monto: 25000.5 }).ok).toBe(false);
  });
});

describe("UC-3: quién puede pasar un prospecto a cliente", () => {
  it("UC-3: solo el dueño EJECUTIVO o EXTERNO, con el prospecto activo y sin convertir", async () => {
    const { puedePasarACliente } = await conversion();
    expect(puedePasarACliente({ id: YO, rol: "EJECUTIVO" }, prospecto())).toBe(true);
    expect(puedePasarACliente({ id: YO, rol: "EXTERNO" }, prospecto())).toBe(true);
    // Gerente y director no tienen cartera propia (decisión e), aunque sean dueños.
    expect(puedePasarACliente({ id: YO, rol: "GERENTE" }, prospecto())).toBe(false);
    expect(puedePasarACliente({ id: YO, rol: "DIRECTOR_REGIONAL" }, prospecto())).toBe(false);
    // La bandera Sistemas no concede nada; un rol desconocido o en minúsculas tampoco.
    expect(puedePasarACliente({ id: YO, rol: "GERENTE", sistemas: true }, prospecto())).toBe(false);
    expect(puedePasarACliente({ id: YO, rol: "ejecutivo" }, prospecto())).toBe(false);
    expect(puedePasarACliente({ id: YO, rol: "" }, prospecto())).toBe(false);
    // El que no es dueño no.
    expect(puedePasarACliente({ id: OTRO, rol: "EJECUTIVO" }, prospecto())).toBe(false);
    // Archivado o ya convertido, no.
    expect(puedePasarACliente({ id: YO, rol: "EJECUTIVO" }, prospecto({ archivadoEn: "2026-12-01T12:00:00Z" }))).toBe(false);
    expect(puedePasarACliente({ id: YO, rol: "EJECUTIVO" }, prospecto({ convertidoEn: "2026-12-02T12:00:00Z" }))).toBe(false);
  });
});
