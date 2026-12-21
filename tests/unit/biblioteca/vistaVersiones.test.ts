import { describe, expect, it } from "vitest";
import { elementoParaPantalla, type FilaBiblioteca } from "../../../src/aplicacion/biblioteca/vista";

/*
 * Biblioteca, versiones y vigencias (C:\dev\informes\biblioteca_versiones_plan.md
 * §3.1, BV-7). elementoParaPantalla entrega ya formateados la versión vigente,
 * la insignia de vigencia y la visibilidad: el componente no calcula. Un
 * vencido sigue en la lista con su aviso (decisión 8); un ENLACE no lleva
 * versión ni vigencia (decisión 9). Los cortes y hoy llegan como argumento.
 */

const CONTEXTO = { hoy: "2026-12-21", cortes: [30, 60, 90] };

const fila = (extra: Record<string, unknown> = {}): FilaBiblioteca =>
  ({
    id: "d1",
    categoria: "CAPACITACION",
    nombre: "Manual sintético",
    descripcion: "",
    tipo: "ARCHIVO",
    enlace: null,
    ruta: "org/d1.pdf",
    tipo_mime: "application/pdf",
    tamano_bytes: 2048,
    subido_por_nombre: "Gerente Sintético",
    creado_en: "2026-12-01T12:00:00Z",
    archivado_en: null,
    carpeta_id: null,
    version_actual: 3,
    fecha_vencimiento: null,
    visibilidad: "INTERNO",
    ...extra,
  }) as FilaBiblioteca;

type ConVersiones = ReturnType<typeof elementoParaPantalla> & {
  version?: string | null;
  vigencia?: { estado: string; etiqueta: string; fecha: string } | null;
  visibilidad?: string;
};
const pantalla = (f: FilaBiblioteca) =>
  (elementoParaPantalla as unknown as (f: FilaBiblioteca, etiqueta: string, contexto: typeof CONTEXTO) => ConVersiones)(f, "Enlace", CONTEXTO);

describe("BV-7: versión, vigencia y visibilidad en la pantalla", () => {
  it("la versión vigente llega como «v3» y la visibilidad, en texto", () => {
    const e = pantalla(fila());
    expect(e.version).toBe("v3");
    expect(e.visibilidad).toBe("Interno");
    expect(pantalla(fila({ visibilidad: "PUBLICO" })).visibilidad).toBe("Público");
  });

  it("un documento vencido sigue en la lista, con el aviso «Vencido» y su fecha DD/MM/AAAA", () => {
    const e = pantalla(fila({ fecha_vencimiento: "2026-12-10" }));
    expect(e.archivado).toBe(false);
    expect(e.vigencia).toEqual({ estado: "VENCIDO", etiqueta: "Vencido", fecha: "10/12/2026" });
  });

  it("por vencer dentro del primer corte: «Por vencer», con su fecha", () => {
    expect(pantalla(fila({ fecha_vencimiento: "2027-01-05" })).vigencia).toEqual({ estado: "POR_VENCER", etiqueta: "Por vencer", fecha: "05/01/2027" });
  });

  it("sin fecha de vencimiento: sin insignia de vigencia", () => {
    expect(pantalla(fila()).vigencia).toBeNull();
  });

  it("un ENLACE no lleva versión ni vigencia", () => {
    const e = pantalla(fila({ tipo: "ENLACE", enlace: "https://ejemplo.test/x", ruta: null, tipo_mime: null, tamano_bytes: null, version_actual: null }));
    expect(e.version).toBeNull();
    expect(e.vigencia).toBeNull();
  });
});
