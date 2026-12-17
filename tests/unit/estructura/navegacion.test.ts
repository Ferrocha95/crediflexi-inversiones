import { describe, expect, it } from "vitest";
import { DESTINOS, destinosVisibles, esDestinoActual, puedeAdministrarCuentas } from "../../../src/componentes/estructura/navegacion";

describe("destinos del menú", () => {
  it("Cotizador, Pipeline, Comisiones, Plan semanal, Proyección, Clientes, Cartera y Biblioteca están disponibles; Metas sigue en Próximamente", () => {
    expect(DESTINOS.filter((d) => d.disponible).map((d) => d.ruta)).toEqual([
      "/cotizador",
      "/pipeline",
      "/comisiones",
      "/plan-semanal",
      "/plan-semanal#proyeccion",
      "/clientes",
      "/cartera",
      "/biblioteca",
    ]);
    expect(DESTINOS.filter((d) => !d.disponible).map((d) => d.etiqueta)).toEqual(["Metas"]);
  });

  // Rebanada 1 (10/12/2026): «Proyección» es una sección dentro de /plan-semanal, no una pantalla aparte.
  it("«Proyección» lleva a la sección de /plan-semanal; en esa página solo «Plan semanal» se marca como actual", () => {
    const proyeccion = DESTINOS.find((d) => d.etiqueta === "Proyección");
    expect(proyeccion?.ruta).toBe("/plan-semanal#proyeccion");
    expect(DESTINOS.some((d) => d.ruta === "/proyeccion")).toBe(false);
    const actuales = DESTINOS.filter((d) => d.disponible && esDestinoActual(d.ruta, "/plan-semanal")).map((d) => d.etiqueta);
    expect(actuales).toEqual(["Plan semanal"]);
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
    // /cartera muestra datos de la plataforma: solo Director Regional y Gerente (decisión del 10/12/2026).
    expect(ejecutiva.map((d) => d.ruta)).toEqual(DESTINOS.map((d) => d.ruta).filter((r) => r !== "/cartera"));
  });

  it("Cartera (datos de la plataforma) en el menú: Director y Gerente sí; Ejecutivo y Externo no, aunque tengan la bandera Sistemas", () => {
    expect(destinosVisibles({ rol: "GERENTE", sistemas: false }).map((d) => d.ruta)).toContain("/cartera");
    expect(destinosVisibles({ rol: "DIRECTOR_REGIONAL", sistemas: false }).map((d) => d.ruta)).toContain("/cartera");
    expect(destinosVisibles({ rol: "EJECUTIVO", sistemas: true }).map((d) => d.ruta)).not.toContain("/cartera");
    expect(destinosVisibles({ rol: "EXTERNO", sistemas: true }).map((d) => d.ruta)).not.toContain("/cartera");
  });

  it("destinosVisibles agrega /parametros (vista preliminar) solo a quien puede administrar", () => {
    expect(destinosVisibles({ rol: "EJECUTIVO", sistemas: true }).map((d) => d.ruta)).toContain("/parametros");
    expect(destinosVisibles({ rol: "GERENTE", sistemas: false }).map((d) => d.ruta)).not.toContain("/parametros");
  });

  it("el destino /cuentas está disponible y se llama «Cuentas»", () => {
    const cuentas = destinosVisibles({ rol: "DIRECTOR_REGIONAL", sistemas: false }).find((d) => d.ruta === "/cuentas");
    expect(cuentas?.etiqueta).toBe("Cuentas");
    expect(cuentas?.disponible).toBe(true);
  });
});
