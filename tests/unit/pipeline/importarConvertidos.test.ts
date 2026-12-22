// Decisión h, V-3b (plan C:\dev\informes\cartera_propia_tramo7_v3b_plan.md,
// decisiones a, b y c del 22/12/2026): confirmarImportacion no confía en la
// vista previa. Antes de insertar lee los convertidos que la sesión puede ver
// y, si una fila coincide por teléfono con uno, no inserta ninguna (todo o
// nada, como con una fila inválida). El mensaje lleva el número de fila, sin
// datos del cliente.
//
// Archivo propio (aprobado el 22/12/2026): acciones.test.ts simula una base que
// no se puede tocar; aquí la base es un doble que cuenta los insert.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProspectoFila } from "../../../src/aplicacion/pipeline/filtros";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("../../../src/servidor/sesion", () => ({
  usuarioActual: async () => ({ id: "u-1", nombre: "Ejecutivo Sintético", rol: "EJECUTIVO" }),
}));

// Base doble: cuenta los insert y devuelve un id por fila.
const base = vi.hoisted(() => ({ inserts: 0, filasInsertadas: 0 }));
vi.mock("../../../src/servidor/supabase/servidor", () => ({
  crearClienteServidor: async () => ({
    from: (tabla: string) => ({
      insert: (filas: unknown[]) => ({
        select: async () => {
          if (tabla !== "prospectos") throw new Error(`Tabla inesperada en la prueba: ${tabla}`);
          base.inserts += 1;
          base.filasInsertadas += filas.length;
          return { data: filas.map((_, i) => ({ id: `nuevo-${i}` })), error: null };
        },
      }),
    }),
  }),
}));

// Consultas dobles: con { convertidos: true } devuelve el convertido; con
// cualquier otra opción, ninguna fila.
const consultas = vi.hoisted(() => ({
  convertidos: [] as ProspectoFila[],
  opciones: [] as unknown[],
}));
vi.mock("../../../src/servidor/pipeline/consultas", async (original) => ({
  ...(await original<typeof import("../../../src/servidor/pipeline/consultas")>()),
  listarProspectos: async (_cliente: unknown, opciones: { archivados?: boolean; convertidos?: boolean }) => {
    consultas.opciones.push(opciones);
    return opciones.convertidos ? consultas.convertidos : [];
  },
}));

import { confirmarImportacion } from "../../../src/app/(app)/pipeline/acciones";

const CONVERTIDO: ProspectoFila = {
  id: "c-1",
  ejecutivoId: "u-1",
  ejecutivo: "Ejecutivo Sintético",
  nombre: "Prospecto Sintético Convertido",
  contacto: "5500000003",
  comentarios: "",
  estatus: "INTERESADO",
  seguimiento: null,
  archivadoEn: null,
  convertidoEn: "2026-12-21T16:00:00Z",
};
const nueva = { nombre: "Prospecto Sintético Nuevo", contacto: "5500000004", comentarios: "", estatus: "INTERESADO", seguimiento: "" };
const repetida = { nombre: "Prospecto Sintético Repetido", contacto: "5500000003", comentarios: "", estatus: "INTERESADO", seguimiento: "" };

beforeEach(() => {
  base.inserts = 0;
  base.filasInsertadas = 0;
  consultas.convertidos = [CONVERTIDO];
  consultas.opciones = [];
});

describe("confirmarImportacion: teléfono de un prospecto que ya es cliente (V-3b)", () => {
  it("control: sin coincidencias inserta las filas (el doble de la base funciona)", async () => {
    expect(await confirmarImportacion([{ fila: 4, datos: nueva }])).toEqual({ ok: true, insertadas: 1 });
    expect(base.inserts).toBe(1);
  });

  it("una fila que coincide con un convertido: no inserta ninguna e indica cuál, sin datos del cliente", async () => {
    const r = await confirmarImportacion([
      { fila: 4, datos: nueva },
      { fila: 5, datos: repetida },
    ]);
    expect(base.inserts).toBe(0);
    expect(r).toEqual({
      ok: false,
      mensaje: "No se importó ningún prospecto: la fila 5 coincide con un prospecto que ya es cliente; no se puede importar de nuevo.",
      filas: [5],
    });
    expect(JSON.stringify(r)).not.toContain(CONVERTIDO.nombre);
  });

  it("lee los convertidos que la sesión puede ver antes de insertar", async () => {
    await confirmarImportacion([{ fila: 5, datos: repetida }]);
    expect(consultas.opciones).toContainEqual({ convertidos: true });
  });
});
