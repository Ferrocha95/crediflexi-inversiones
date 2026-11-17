import { describe, expect, it } from "vitest";
import { clasificarErrores, compararHuellas, elegirRespaldo, leerHuellas, veredicto } from "../../../scripts/probar-restauracion.mjs";

// Bloques copiados del registro real de pg_restore del 17/11/2026 (contenedor
// aparte con la imagen de Postgres de Supabase, sin los roles de realtime y de
// funciones). Todo sintético.
const ESPERADOS_REALES = `pg_restore: error: could not execute query: ERROR:  role "supabase_realtime_admin" does not exist
Command was: ALTER TYPE realtime.action OWNER TO supabase_realtime_admin;

pg_restore: error: could not execute query: ERROR:  role "supabase_realtime_admin" does not exist
Command was: ALTER FUNCTION realtime."cast"(val text, type_ regtype) OWNER TO supabase_realtime_admin;

pg_restore: error: could not execute query: ERROR:  role "supabase_realtime_admin" does not exist
Command was: ALTER FUNCTION realtime.check_equality_op(op realtime.equality_op, type_ regtype, val_1 text, val_2 text) OWNER TO supabase_realtime_admin;

pg_restore: error: could not execute query: ERROR:  role "supabase_functions_admin" does not exist
Command was: ALTER SEQUENCE supabase_functions.hooks_id_seq OWNER TO supabase_functions_admin;

pg_restore: error: could not execute query: ERROR:  role "supabase_functions_admin" does not exist
Command was: ALTER TABLE supabase_functions.migrations OWNER TO supabase_functions_admin;

pg_restore: error: could not execute query: ERROR:  role "supabase_realtime_admin" does not exist
Command was: GRANT USAGE ON SCHEMA realtime TO postgres WITH GRANT OPTION;
GRANT USAGE ON SCHEMA realtime TO anon;
GRANT USAGE ON SCHEMA realtime TO service_role;
GRANT ALL ON SCHEMA realtime TO supabase_realtime_admin;
GRANT USAGE ON SCHEMA realtime TO authenticated;


pg_restore: error: could not execute query: ERROR:  role "supabase_functions_admin" does not exist
Command was: GRANT USAGE ON SCHEMA supabase_functions TO postgres;
GRANT USAGE ON SCHEMA supabase_functions TO anon;

pg_restore: warning: errors ignored on restore: 7
`;

const bloque = (mensaje: string, comando: string) => `pg_restore: error: could not execute query: ERROR:  ${mensaje}\nCommand was: ${comando}\n\n`;

describe("clasificarErrores: solo esperados por rol exacto y esquema", () => {
  it("los 7 bloques reales son esperados y no hay inesperados", () => {
    const r = clasificarErrores(ESPERADOS_REALES);
    expect(r.inesperados).toEqual([]);
    expect(r.esperados).toHaveLength(7);
  });

  it("sin errores: nada esperado ni inesperado", () => {
    expect(clasificarErrores("")).toEqual({ esperados: [], inesperados: [] });
  });

  it("un error en public es inesperado aunque el rol sea de la lista", () => {
    const r = clasificarErrores(bloque('role "supabase_realtime_admin" does not exist', "ALTER TABLE public.prospectos OWNER TO supabase_realtime_admin;"));
    expect(r.esperados).toEqual([]);
    expect(r.inesperados).toHaveLength(1);
    expect(r.inesperados[0].texto).toContain("ALTER TABLE public.prospectos OWNER TO supabase_realtime_admin;");
  });

  it.each([
    ["auth", 'role "supabase_realtime_admin" does not exist', "ALTER TABLE auth.users OWNER TO supabase_realtime_admin;"],
    ["storage", 'role "supabase_functions_admin" does not exist', "ALTER TABLE storage.objects OWNER TO supabase_functions_admin;"],
    ["un rol distinto", 'role "supabase_auth_admin" does not exist', "ALTER TABLE realtime.messages OWNER TO supabase_auth_admin;"],
    ["un rol que solo se parece", 'role "supabase_realtime_admin2" does not exist', "ALTER TABLE realtime.messages OWNER TO supabase_realtime_admin2;"],
    ["rol de funciones en el esquema de realtime", 'role "supabase_functions_admin" does not exist', "ALTER TABLE realtime.messages OWNER TO supabase_functions_admin;"],
    ["el OWNER TO no es el rol del mensaje", 'role "supabase_realtime_admin" does not exist', "ALTER TABLE realtime.messages OWNER TO postgres;"],
    ["otro error con el esquema permitido", "relation \"realtime.x\" does not exist", "ALTER TABLE realtime.x OWNER TO supabase_realtime_admin;"],
    ["un comando que no es ALTER … OWNER ni GRANT", 'role "supabase_realtime_admin" does not exist', "DROP TABLE realtime.messages;"],
    ["dos sentencias en un ALTER", 'role "supabase_realtime_admin" does not exist', "ALTER TABLE realtime.a OWNER TO supabase_realtime_admin; DROP TABLE public.prospectos;"],
    ["un GRANT de otro esquema dentro del bloque", 'role "supabase_realtime_admin" does not exist', "GRANT USAGE ON SCHEMA realtime TO anon;\nGRANT USAGE ON SCHEMA public TO anon;"],
    ["un GRANT sobre una tabla, no sobre el esquema", 'role "supabase_realtime_admin" does not exist', "GRANT ALL ON TABLE realtime.messages TO anon;"],
  ])("es inesperado: %s", (_caso, mensaje, comando) => {
    const r = clasificarErrores(bloque(mensaje, comando));
    expect(r.esperados).toEqual([]);
    expect(r.inesperados).toHaveLength(1);
  });

  it("no se deja engañar por la cantidad: 35 errores con uno ajeno da 1 inesperado", () => {
    const esperado = bloque('role "supabase_realtime_admin" does not exist', "ALTER TYPE realtime.action OWNER TO supabase_realtime_admin;");
    const ajeno = bloque('permission denied for table prospectos', "COPY public.prospectos FROM stdin;");
    const r = clasificarErrores(esperado.repeat(34) + ajeno + "pg_restore: warning: errors ignored on restore: 35\n");
    expect(r.esperados).toHaveLength(34);
    expect(r.inesperados).toHaveLength(1);
    expect(r.inesperados[0].texto).toContain("permission denied for table prospectos");
  });

  it("una línea de pg_restore que no se reconoce (ni el resumen de errores ignorados) es inesperada", () => {
    const r = clasificarErrores("pg_restore: warning: algo raro pasó\n");
    expect(r.inesperados).toHaveLength(1);
    expect(r.inesperados[0].texto).toContain("algo raro pasó");
  });

  it("un error sin formato de consulta también es inesperado", () => {
    const r = clasificarErrores("pg_restore: error: could not open input file\n");
    expect(r.inesperados).toHaveLength(1);
  });
});

describe("elegirRespaldo: el más reciente completo", () => {
  it("toma el nombre AAAA-MM-DD_HHMMSS más reciente e ignora .incompleto y otras carpetas", () => {
    expect(elegirRespaldo(["2026-11-17_130435", "2026-11-17_130947", "2026-11-18_090000.incompleto", "notas", "2026-11-9_1"])).toBe("2026-11-17_130947");
  });

  it("sin respaldos completos, null", () => {
    expect(elegirRespaldo(["2026-11-18_090000.incompleto"])).toBeNull();
  });
});

describe("leerHuellas y compararHuellas", () => {
  it("lee líneas 'nombre huella'", () => {
    expect(leerHuellas("public.prospectos abc\nauth.users def\n\n")).toEqual({ "public.prospectos": "abc", "auth.users": "def" });
  });

  it("igual: sin diferencias", () => {
    expect(compararHuellas({ a: "1", b: "2" }, { b: "2", a: "1" })).toEqual([]);
  });

  it("reporta distintas, faltantes y sobrantes", () => {
    expect(compararHuellas({ a: "1", b: "2", c: "3" }, { a: "1", b: "X", d: "4" })).toEqual([
      "b: distinta (esperada 2, restaurada X)",
      "c: falta en lo restaurado",
      "d: no está en el respaldo",
    ]);
  });
});

describe("package.json", () => {
  it("tiene npm run respaldo:probar", async () => {
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["respaldo:probar"]).toBe("node scripts/probar-restauracion.mjs");
  });
});

describe("veredicto: una palabra y el detalle debajo", () => {
  it("todo limpio: CUADRA", () => {
    const v = veredicto({ inesperados: [], diferencias: [] });
    expect(v.palabra).toBe("CUADRA");
  });

  it("un error inesperado basta para NO CUADRA, con el error completo en el detalle", () => {
    const v = veredicto({ inesperados: [{ texto: "pg_restore: error: X\nCommand was: Y" }], diferencias: [] });
    expect(v.palabra).toBe("NO CUADRA");
    expect(v.detalle.join("\n")).toContain("pg_restore: error: X\nCommand was: Y");
  });

  it("una diferencia de huellas basta para NO CUADRA", () => {
    const v = veredicto({ inesperados: [], diferencias: ["public.prospectos: distinta (esperada 1, restaurada 2)"] });
    expect(v.palabra).toBe("NO CUADRA");
    expect(v.detalle.join("\n")).toContain("public.prospectos");
  });
});
