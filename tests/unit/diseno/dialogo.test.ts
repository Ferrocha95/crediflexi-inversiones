import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contraste } from "../../../src/componentes/diseno/contraste";
import { COLOR } from "../../../src/componentes/diseno/tokens";

// El diálogo va sobre la página, y detrás puede quedar cualquier cosa (un botón
// hielo, por ejemplo). Con vidrio (55% de opacidad) el contraste del texto
// dependía de eso: en el Sprint 2b, etapa E, el rótulo "Estatus" de "Nuevo
// prospecto" quedó en 2.96:1 a 390 px. Por eso la caja del diálogo es opaca.

const codigo = readFileSync(path.join(process.cwd(), "src", "componentes", "ui", "Dialogo.tsx"), "utf8");

describe("Dialogo: fondo opaco", () => {
  it("la caja no usa vidrio y usa marino alto", () => {
    expect(codigo).not.toMatch(/\bvidrio\b/);
    expect(codigo).toMatch(/\bbg-marino-alto\b/);
  });

  it("hielo y hielo tenue sobre marino alto pasan 4.5:1", () => {
    expect(contraste(COLOR.hielo, COLOR.marinoAlto)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(COLOR.hieloTenue, COLOR.marinoAlto)).toBeGreaterThanOrEqual(4.5);
  });
});
