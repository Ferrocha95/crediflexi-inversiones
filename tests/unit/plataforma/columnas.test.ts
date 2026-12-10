import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COLUMNAS_EVENTOS, COLUMNAS_VIGENTES } from "../../../src/aplicacion/plataforma/columnas";

// Columnas explícitas (manual de Data Science, 3/12/2026; plan v4). D4: los días
// para vencer salen SOLO de fecha_fin − hoy; la columna dias_para_vencer de la
// vista no se pide ni existe en los tipos de la app. La vista de eventos no tiene
// fecha_corte: el corte se toma siempre de inversiones_vigentes.

describe("columnas de las vistas", () => {
  it("inversiones_vigentes: exactamente estas 15, en este orden (sin dias_para_vencer)", () => {
    expect([...COLUMNAS_VIGENTES]).toEqual([
      "clave",
      "universo",
      "gerente_inversion",
      "gerente_ejecutivo",
      "ejecutivo",
      "inversionista",
      "apertura",
      "fecha_fin",
      "plazo",
      "monto_original",
      "saldo_vigente_corte",
      "tipo_pago",
      "tipo_rendimiento",
      "sobretasa_actual",
      "fecha_corte",
    ]);
  });

  it("inversiones_eventos: exactamente estas 19, en este orden (sin fecha_corte)", () => {
    expect([...COLUMNAS_EVENTOS]).toEqual([
      "grupo",
      "tipo_evento",
      "fecha_evento",
      "clave",
      "universo",
      "gerente_inversion",
      "gerente_ejecutivo",
      "ejecutivo",
      "inversionista",
      "monto_evento",
      "monto_original",
      "apertura",
      "fecha_fin",
      "saldo_antes_evento",
      "saldo_despues_evento",
      "plazo",
      "tipo_pago",
      "tipo_rendimiento",
      "sobretasa_actual",
    ]);
  });
});

describe("dias_para_vencer no aparece en la consulta ni en los tipos (D4)", () => {
  const CARPETAS = [
    path.join("src", "servidor", "plataforma"),
    path.join("src", "aplicacion", "plataforma"),
    path.join("src", "componentes", "plataforma"),
    path.join("src", "app", "(app)", "cartera"),
    "scripts",
  ];

  const archivos = CARPETAS.flatMap((c) => {
    const raiz = path.join(process.cwd(), c);
    try {
      return readdirSync(raiz, { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile() && /\.(ts|tsx|mjs)$/.test(d.name))
        .map((d) => path.join(d.parentPath, d.name));
    } catch {
      return [];
    }
  });

  it("existen los módulos de la plataforma que se revisan (si no, la revisión no prueba nada)", () => {
    const rel = archivos.map((f) => path.relative(process.cwd(), f).split(path.sep).join("/"));
    for (const esperado of [
      "src/servidor/plataforma/config.ts",
      "src/servidor/plataforma/consultas.ts",
      "src/servidor/plataforma/sintetica.ts",
      "src/aplicacion/plataforma/columnas.ts",
      "src/aplicacion/plataforma/filas.ts",
    ]) {
      expect(rel).toContain(esperado);
    }
  });

  it("ningún archivo de la plataforma, de /cartera ni de scripts/ menciona dias_para_vencer", () => {
    const con = archivos.filter((f) => /dias_para_vencer/i.test(readFileSync(f, "utf8")));
    expect(con.map((f) => path.relative(process.cwd(), f))).toEqual([]);
  });
});
