import { describe, expect, it } from "vitest";
import { DESTINOS, destinosVisibles, puedeAdministrarCuentas } from "../../../src/componentes/estructura/navegacion";

describe("destinos del menú", () => {
  it("Cotizador, Pipeline, Comisiones y Biblioteca están disponibles; los demás siguen en Próximamente", () => {
    expect(DESTINOS.filter((d) => d.disponible).map((d) => d.ruta)).toEqual(["/cotizador", "/pipeline", "/comisiones", "/biblioteca"]);
    expect(DESTINOS.filter((d) => !d.disponible).map((d) => d.etiqueta)).toEqual(["Plan semanal", "Proyección", "Metas", "Cartera"]);
  });
});

describe("administrar cuentas en el menú (R6)", () => {
  it("puede administrar cuentas: un Director o alguien con la bandera Sistemas; los demás no", () => {
    expect(puedeAdministrarCuentas({ rol: "DIRECTOR_REGIONAL", sistemas: false })).toBe(true);
    expect(puedeAdministrarCuentas({ rol: "EJECUTIVO", sistemas: true })).toBe(true);
    expect(puedeAdministrarCuentas({ rol: "GERENTE", sistemas: false })).toBe(false);
    expect(puedeAdministrarCuentas({ rol: "EJECUTIVO", sistemas: false })).toBe(false);
  });

  it("destinosVisibles agrega /cuentas solo a quien puede administrar, y conserva los destinos de siempre", () => {
    const admin = destinosVisibles({ rol: "DIRECTOR_REGIONAL", sistemas: false });
    expect(admin.map((d) => d.ruta)).toContain("/cuentas");
    const ejecutiva = destinosVisibles({ rol: "EJECUTIVO", sistemas: false });
    expect(ejecutiva.map((d) => d.ruta)).not.toContain("/cuentas");
    expect(ejecutiva.map((d) => d.ruta)).toEqual(DESTINOS.map((d) => d.ruta));
  });

  it("el destino /cuentas se llama «Cuentas» y sigue en Próximamente hasta que exista la página", () => {
    const cuentas = destinosVisibles({ rol: "DIRECTOR_REGIONAL", sistemas: false }).find((d) => d.ruta === "/cuentas");
    expect(cuentas?.etiqueta).toBe("Cuentas");
    expect(cuentas?.disponible).toBe(false);
  });
});
