import { describe, expect, it } from "vitest";
import { Decimal } from "../../../src/domain/comun/decimal";

// Cartera propia, tramo 1 (C:\dev\informes\cartera_propia_plan.md §2 y §6.2
// U-3 y U-4; decisiones a y g del 16/12/2026). Pruebas primero: el módulo
// todavía no existe; se carga dentro de cada prueba.
// Valores sintéticos: tienen la forma de los datos, no son de personas.
const modelo = () => import("../../../src/aplicacion/carteraPropia/modelo");

const CLABE = "002180701234567891";
const CURP = "GOMA800101HDFRRN09";
const RFC = "GOMA800101AB1";

const clienteValido = { nombre: "Cliente Sintético Uno", telefono: "5500000101", notas: "" };

describe("validarCliente: solo datos básicos", () => {
  it("acepta nombre, teléfono de 10 dígitos y notas vacías, y recorta los espacios del nombre", async () => {
    const { validarCliente } = await modelo();
    const r = validarCliente({ ...clienteValido, nombre: "  Cliente Sintético Uno  " });
    expect(r).toEqual({ ok: true, valor: { nombre: "Cliente Sintético Uno", telefono: "5500000101", notas: "" } });
  });

  it.each([
    ["vacío", ""],
    ["solo espacios", "   "],
    ["de 151 caracteres", "A".repeat(151)],
  ])("rechaza el nombre %s, con un mensaje sobre el nombre", async (_caso, nombre) => {
    const { validarCliente } = await modelo();
    const r = validarCliente({ ...clienteValido, nombre });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.nombre).toMatch(/nombre/i);
  });

  it("acepta un nombre de 150 caracteres", async () => {
    const { validarCliente } = await modelo();
    expect(validarCliente({ ...clienteValido, nombre: "A".repeat(150) }).ok).toBe(true);
  });

  it.each([["9 dígitos", "550000010"], ["11 dígitos", "55000001011"], ["con letras", "55000001OA"], ["con espacios", "55 0000 0101"], ["vacío", ""]])(
    "rechaza el teléfono %s, y dice que van 10 dígitos",
    async (_caso, telefono) => {
      const { validarCliente } = await modelo();
      const r = validarCliente({ ...clienteValido, telefono });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errores.telefono).toMatch(/10 dígitos/);
    },
  );

  it("rechaza notas de más de 1000 caracteres", async () => {
    const { validarCliente } = await modelo();
    const r = validarCliente({ ...clienteValido, notas: "x".repeat(1001) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.notas).toMatch(/1000/);
  });
});

describe("validarCliente: guardia de datos sensibles en nombre y notas (§2.3)", () => {
  it.each([
    ["CLABE", CLABE, /CLABE/],
    ["CURP", CURP, /CURP/],
    ["RFC", RFC, /RFC/],
  ])("rechaza notas con una %s y dice que la quite", async (_tipo, dato, nombreDato) => {
    const { validarCliente } = await modelo();
    const r = validarCliente({ ...clienteValido, notas: `Le llamé; dejó su dato ${dato} para el trámite` });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errores.notas).toMatch(nombreDato);
      expect(r.errores.notas).toMatch(/quít/i);
    }
  });

  it("rechaza un nombre que trae un RFC", async () => {
    const { validarCliente } = await modelo();
    const r = validarCliente({ ...clienteValido, nombre: `Cliente ${RFC}` });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.nombre).toMatch(/RFC/);
  });

  it("no confunde un número de 17 dígitos con una CLABE", async () => {
    const { validarCliente } = await modelo();
    expect(validarCliente({ ...clienteValido, notas: "folio 00218070123456789" }).ok).toBe(true);
  });

  it("los mensajes no traen texto técnico de la base", async () => {
    const { validarCliente } = await modelo();
    const r = validarCliente({ nombre: "", telefono: "1", notas: CLABE });
    expect(r.ok).toBe(false);
    if (!r.ok) for (const m of Object.values(r.errores)) expect(m).not.toMatch(/violates|relation|check_violation|23514|null/i);
  });
});

describe("validarInversion: monto en MXN con Decimal (decisión g) y fecha del depósito (decisión a)", () => {
  const valida = { monto: "100000.50", fechaVencimiento: "2027-03-01", fechaDeposito: "2026-12-01" };

  it("acepta un monto con dos decimales y lo devuelve como Decimal, nunca como number", async () => {
    const { validarInversion } = await modelo();
    const r = validarInversion(valida);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Decimal.isDecimal(r.valor.monto)).toBe(true);
      expect(typeof r.valor.monto).not.toBe("number");
      expect(r.valor.monto.toFixed(2)).toBe("100000.50");
      expect(r.valor.fechaVencimiento).toBe("2027-03-01");
      expect(r.valor.fechaDeposito).toBe("2026-12-01");
    }
  });

  it.each([["cero", "0"], ["cero con decimales", "0.00"], ["negativo", "-1"], ["texto", "abc"], ["tres decimales", "1.234"], ["vacío", ""], ["con comas", "1,000"]])(
    "rechaza el monto %s, con un mensaje sobre el monto",
    async (_caso, monto) => {
      const { validarInversion } = await modelo();
      const r = validarInversion({ ...valida, monto });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errores.monto).toMatch(/monto/i);
    },
  );

  it.each([["día que no existe", "2027-02-30"], ["otro formato", "01/03/2027"], ["vacía", ""]])("rechaza la fecha de vencimiento: %s", async (_caso, fechaVencimiento) => {
    const { validarInversion } = await modelo();
    const r = validarInversion({ ...valida, fechaVencimiento });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.fechaVencimiento).toMatch(/vencimiento/i);
  });

  it("la fecha del depósito puede faltar todavía (la inversión aún no cuenta como captada)", async () => {
    const { validarInversion } = await modelo();
    const r = validarInversion({ ...valida, fechaDeposito: null });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valor.fechaDeposito).toBeNull();
  });

  it("si viene, la fecha del depósito debe ser válida", async () => {
    const { validarInversion } = await modelo();
    const r = validarInversion({ ...valida, fechaDeposito: "2026-13-01" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.fechaDeposito).toMatch(/depósito/i);
  });
});

describe("estaCaptada: cuenta como captada cuando entra el depósito (decisión a)", () => {
  it("con fecha de depósito, está captada", async () => {
    const { estaCaptada } = await modelo();
    expect(estaCaptada({ fechaDeposito: "2026-12-01" })).toBe(true);
  });

  it("sin fecha de depósito no lo está, aunque ya esté dada de alta", async () => {
    const { estaCaptada } = await modelo();
    expect(estaCaptada({ fechaDeposito: null })).toBe(false);
  });
});
