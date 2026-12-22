import { describe, expect, it } from "vitest";

// Decisión h, UC-1 (plan C:\dev\informes\cartera_propia_tramo7_plan.md §2.2 y
// §3.1): el folio en la base es el número como texto ("17") y el prefijo CAR-
// solo se muestra en pantalla (P-1, 21/12/2026). formatoFolio lo muestra con
// ceros a la izquierda hasta 6 dígitos y nunca recorta; leerFolio hace lo
// inverso para el tramo 8. Las dos devuelven { ok, valor } o { ok, mensaje }.
// import() dinámico: mientras no exista el módulo, falla por «módulo no encontrado».

type Resultado = { readonly ok: true; readonly valor: string } | { readonly ok: false; readonly mensaje: string };
const folio = () =>
  import("../../../src/aplicacion/carteraPropia/folio") as unknown as Promise<{
    formatoFolio: (f: string) => Resultado;
    leerFolio: (f: string) => Resultado;
  }>;

describe("UC-1: folio en pantalla (CAR- y 6 dígitos) y su lectura", () => {
  it("UC-1: formatoFolio muestra CAR- con 6 dígitos sin recortar, y leerFolio vuelve al número; lo inválido da un mensaje en español", async () => {
    const { formatoFolio, leerFolio } = await folio();
    expect(formatoFolio("17")).toEqual({ ok: true, valor: "CAR-000017" });
    expect(formatoFolio("1")).toEqual({ ok: true, valor: "CAR-000001" });
    expect(formatoFolio("999999")).toEqual({ ok: true, valor: "CAR-999999" });
    // Más de 6 dígitos: se muestran todos; recortar daría folios repetidos.
    expect(formatoFolio("1234567")).toEqual({ ok: true, valor: "CAR-1234567" });
    for (const malo of ["", "  ", "abc", "17a", "-17", "1.5", "CAR-000017"]) {
      const r = formatoFolio(malo);
      expect(r.ok, JSON.stringify(malo)).toBe(false);
      if (!r.ok) expect(r.mensaje).toMatch(/folio/i);
    }

    expect(leerFolio("CAR-000017")).toEqual({ ok: true, valor: "17" });
    expect(leerFolio("CAR-1234567")).toEqual({ ok: true, valor: "1234567" });
    for (const malo of ["CAR-17", "car-000017", "000017", "CAR000017", "CAR-", "CAR-00001a", ""]) {
      const r = leerFolio(malo);
      expect(r.ok, JSON.stringify(malo)).toBe(false);
      if (!r.ok) expect(r.mensaje).toMatch(/folio/i);
    }
  });
});
