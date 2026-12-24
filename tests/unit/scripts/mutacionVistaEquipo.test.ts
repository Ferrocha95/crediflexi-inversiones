import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * Rebanada 6, T4 (C:\dev\informes\vista_equipo_plan.md §14, P1 a P4): forma de
 * las mutaciones M-1 a M-4 y del estado normal en scripts/mutacion.mjs.
 *
 * mutacion.mjs ejecuta todo al cargarse (aplica, prueba y reinicia la base), así
 * que aquí NO se importa: se copia solo su parte de declaraciones (todo lo que
 * va antes de `const temporal = mkdtempSync`) a un archivo temporal, que
 * exporta MUTACIONES y COMPROBACIONES_FINALES. No se toca ninguna base.
 *
 * Por qué cada forma hace caer su prueba RLS:
 * - M-1 y M-2 abren al EXTERNO la rama del DIRECTOR (usuarios_de_mi_organizacion):
 *   un externo de la misma organización lee las versiones del ejecutivo que lo
 *   patrocina (S1) y las de los ejecutivos de su gerente (S2). Abrir la rama del
 *   gerente no sirve: subordinados() solo baja por jefe_id y un externo no tiene
 *   subordinados.
 * - M-3 quita `and u.activo` de privado.usuario_actual(): el gerente inactivo
 *   vuelve a tener fila y lee a su equipo (S4). Quitarlo solo en la rama del
 *   gerente no sirve: subordinados() vuelve a exigir usuario_actual().
 * - M-4 cambia la cadena por la sucursal: G1 deja de ver a E6 (S5).
 */

type Mutacion = { id: string; nombre: string; sql: string | string[]; comprobar: string };
type Comprobacion = { nombre: string; sql: string };

const RAIZ = resolve(__dirname, "../../..");
let temporal: string;
let MUTACIONES: Mutacion[];
let COMPROBACIONES_FINALES: Comprobacion[];

beforeAll(async () => {
  const texto = readFileSync(join(RAIZ, "scripts", "mutacion.mjs"), "utf8").replace(/\r\n/g, "\n");
  const fin = texto.indexOf("\nconst temporal = mkdtempSync");
  expect(fin, "mutacion.mjs tiene la línea `const temporal = mkdtempSync`").toBeGreaterThan(0);
  const barrera = pathToFileURL(join(RAIZ, "scripts", "barrera-base-separada.mjs")).href;
  const declaraciones =
    texto.slice(0, fin).replace('from "./barrera-base-separada.mjs"', `from ${JSON.stringify(barrera)}`) +
    "\nexport { MUTACIONES, COMPROBACIONES_FINALES };\n";
  temporal = mkdtempSync(join(tmpdir(), "mutacion-decl-"));
  const archivo = join(temporal, "declaraciones.mjs");
  writeFileSync(archivo, declaraciones, "utf8");
  ({ MUTACIONES, COMPROBACIONES_FINALES } = await import(/* @vite-ignore */ pathToFileURL(archivo).href));
});

afterAll(() => {
  if (temporal) rmSync(temporal, { recursive: true, force: true });
});

const mutacion = (id: string): Mutacion => {
  const m = MUTACIONES.find((x) => x.id === id);
  expect(m, `existe la mutación ${id}`).toBeDefined();
  return m!;
};
const sqlDe = (m: Mutacion) => [m.sql].flat().join("\n");
const sinEspacios = (s: string) => s.replace(/\s+/g, " ");

describe("M-1 y M-2: el EXTERNO entra por la rama del director (P2)", () => {
  it.each([
    ["M1", "plan_versiones"],
    ["M2", "proyeccion_versiones"],
  ])("%s altera la lectura de %s: dueño y gerente intactos, director abierto al EXTERNO", (id, tabla) => {
    const sql = sinEspacios(sqlDe(mutacion(id)));
    expect(sql).toContain(`alter policy "${tabla}: leer según rol y cadena de mando" on public.${tabla}`);
    expect(sql).toContain("ejecutivo_id = (select privado.usuario_actual_id())");
    expect(sql).toContain("select privado.subordinados(yo.id) from privado.usuario_actual() yo where yo.rol = 'GERENTE'");
    expect(sql).toContain("where yo.rol in ('DIRECTOR_REGIONAL', 'EXTERNO')");
    expect(sql).toContain("ejecutivo_id in (select privado.usuarios_de_mi_organizacion())");
    expect(sql).not.toContain("('GERENTE', 'EXTERNO')");
    expect(mutacion(id).comprobar).toContain(`tablename = '${tabla}'`);
  });
});

describe("M-3: usuario_actual() sin el filtro de activo (P3)", () => {
  it("redefine privado.usuario_actual() sin `activo` y lo comprueba en la definición", () => {
    const m = mutacion("M3");
    const sql = sinEspacios(sqlDe(m));
    expect(sql).toContain("create or replace function privado.usuario_actual()");
    expect(sql).toContain("where u.auth_id = (select auth.uid())");
    expect(sql).not.toContain("activo");
    expect(sql).not.toContain("alter policy");
    expect(m.comprobar).toContain("position('u.activo' in");
    expect(m.comprobar).toContain("privado.usuario_actual()");
  });
});

describe("M-4: la sucursal en lugar de la cadena de mando (P4, sin cambios)", () => {
  it("la rama del gerente de plan_versiones usa la sucursal y no subordinados()", () => {
    const sql = sinEspacios(sqlDe(mutacion("M4")));
    expect(sql).toContain('alter policy "plan_versiones: leer según rol y cadena de mando" on public.plan_versiones');
    expect(sql).toContain("u.sucursal_id = yo.sucursal_id");
    expect(sql).not.toContain("subordinados");
  });
});

// Rebanada 7, tramo 6 (MC-3, C:\dev\informes\cartera_propia_tramo6_plan.md,
// «Verificación de revisión (17/12/2026)»): el esquema actual tiene 24
// migraciones. Las de cartera propia (20261216120000) agregan 7 políticas
// permisivas, 3 restrictivas de aal2, 3 tablas con RLS y 6 funciones de privado.
// Funciones de public: 15 -> 16; crear_cliente_con_inversion es security
// invoker y queda como excepción documentada (decisión de Fernando, 17/12/2026).
// Tramo previo a V-7 (C:\dev\informes\v7_previo_biblioteca_estado.md): 27
// migraciones. Biblioteca (20261221120000) agrega 3 políticas permisivas, 2
// restrictivas de aal2, 2 tablas con RLS, permisos de fecha_vencimiento y
// visibilidad, 2 check y 3 triggers en biblioteca; la decisión h (20261221130000 y
// 20261222120000), 4 funciones de privado (3 de trigger) y 2 triggers en prospectos.
describe("estado normal al esquema actual: 27 migraciones (P1; rebanada 7, tramo 6; Biblioteca; decisión h)", () => {
  const comprobacion = (inicio: string) => {
    const c = COMPROBACIONES_FINALES.find((x) => x.nombre.startsWith(inicio));
    expect(c, `existe la comprobación «${inicio}…»`).toBeDefined();
    return sinEspacios(c!.sql);
  };
  /** Comprobación cuyo nombre es exactamente `nombre` (P-B-2). */
  const comprobacionExacta = (nombre: string) => {
    const c = COMPROBACIONES_FINALES.find((x) => x.nombre === nombre);
    expect(c, `existe la comprobación «${nombre}»`).toBeDefined();
    return sinEspacios(c!.sql);
  };

  it("34 políticas permisivas en public, con las de plan, proyección, cartera propia y versiones de biblioteca", () => {
    const sql = comprobacion("34 políticas permisivas");
    expect(sql).toContain("select count(*) = 34");
    for (const tabla of ["cartera_clientes", "cartera_inversiones", "cartera_historial_ejecutivo", "biblioteca_versiones", "bitacora_biblioteca"]) {
      expect(sql, `${tabla} queda fuera del conteo de tablas de organización`).toMatch(new RegExp(`tablename not in \\([^)]*'${tabla}'`));
    }
    for (const [tabla, cmds] of [
      ["cartera_clientes", "array['INSERT', 'SELECT', 'UPDATE']"],
      ["cartera_inversiones", "array['INSERT', 'SELECT', 'UPDATE']"],
      ["cartera_historial_ejecutivo", "array['SELECT']"],
      ["plan_versiones", "array['INSERT', 'SELECT']"],
      ["plan_bloques", "array['DELETE', 'INSERT', 'SELECT', 'UPDATE']"],
      ["proyeccion_versiones", "array['INSERT', 'SELECT']"],
      ["proyeccion_filas", "array['DELETE', 'INSERT', 'SELECT', 'UPDATE']"],
      ["biblioteca_versiones", "array['INSERT', 'SELECT']"],
      ["bitacora_biblioteca", "array['SELECT']"],
    ]) {
      expect(sql).toContain(`filter (where tablename = '${tabla}') = ${cmds}`);
    }
  });

  it("21 políticas restrictivas de aal2: 20 tablas de public con RLS (3 de cartera, 2 de versiones de biblioteca) y storage.objects", () => {
    const sql = comprobacion("21 políticas restrictivas de aal2");
    expect(sql).toContain("select count(*) = 21 and count(distinct schemaname || '.' || tablename) = 21");
    expect(sql).toContain("c.relrowsecurity) as ok");
    expect(sql).toContain("select count(*) = 20 from pg_class");
  });

  // Excepciones a «toda función de public que no es de trigger es security
  // definer» (decisión de Fernando, 17/12/2026). Una sola entrada; cualquier
  // otra función que no sea security definer hace fallar la prueba.
  const EXCEPCIONES_SECURITY_INVOKER: readonly string[] = [
    // security invoker a propósito: con RLS, las políticas de cartera_clientes y
    // cartera_inversiones se aplican al usuario que llama (mismas reglas que el
    // insert directo). Pendiente de revisión por quien escribió la migración antes de producción.
    "crear_cliente_con_inversion",
  ];

  /** Definición vigente (la última) de cada función de public en las migraciones, en orden. */
  function funcionesDePublic(): Map<string, { trigger: boolean; definer: boolean; invoker: boolean }> {
    const dir = join(RAIZ, "supabase", "migrations");
    const vigentes = new Map<string, { trigger: boolean; definer: boolean; invoker: boolean }>();
    for (const archivo of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const texto = readFileSync(join(dir, archivo), "utf8");
      const re = /(create(?:\s+or\s+replace)?\s+function|drop\s+function(?:\s+if\s+exists)?)\s+public\.(\w+)/gi;
      for (let m = re.exec(texto); m !== null; m = re.exec(texto)) {
        const nombre = m[2].toLowerCase();
        if (/^drop/i.test(m[1])) {
          vigentes.delete(nombre);
          continue;
        }
        const resto = texto.slice(m.index);
        const fin = resto.search(/\bas\s+\$\w*\$/i);
        expect(fin, `${archivo}: la función public.${nombre} tiene cuerpo`).toBeGreaterThan(0);
        const encabezado = resto.slice(0, fin);
        vigentes.set(nombre, {
          trigger: /returns\s+trigger/i.test(encabezado),
          definer: /security\s+definer/i.test(encabezado),
          invoker: /security\s+invoker/i.test(encabezado),
        });
      }
    }
    return vigentes;
  }

  it("excepciones: en las migraciones, las únicas funciones de public (sin las de trigger) que no son security definer son las de la lista", () => {
    const noTrigger = [...funcionesDePublic()].filter(([, f]) => !f.trigger);
    expect(noTrigger).toHaveLength(18);
    const sinDefiner = noTrigger.filter(([, f]) => !f.definer).map(([n]) => n).sort();
    expect(sinDefiner).toEqual([...EXCEPCIONES_SECURITY_INVOKER].sort());
    for (const n of EXCEPCIONES_SECURITY_INVOKER) expect(noTrigger.find(([x]) => x === n)?.[1].invoker, `${n} es security invoker explícito`).toBe(true);
  });

  it("18 funciones de public (sin las de trigger): todas security definer salvo las excepciones, y sin execute para anon", () => {
    const sql = comprobacion("escritura de cuentas y funciones de public");
    expect(sql).toContain("select count(*) = 18");
    for (const n of EXCEPCIONES_SECURITY_INVOKER) expect(sql, `la comprobación exime a ${n} de security definer`).toContain(`'${n}'`);
  });

  it("las 43 funciones de privado, con las de invitación, administrador, plan, cartera propia y decisión h", () => {
    const sql = comprobacion("las cuarenta y tres funciones de privado");
    const nombres = sql.match(/'([a-z_]+)'/g) ?? [];
    expect(nombres).toHaveLength(43);
    for (const nueva of [
      "es_administrador",
      "exigir_bandera_solo_sistemas",
      "puede_editar_semana_de",
      "semana_del_plan",
      "tiene_autoridad_sobre_invitacion",
      "puede_leer_cartera_de",
      "puede_escribir_cartera",
      "impedir_reasignar_cliente_cartera",
      "impedir_mover_inversion_cartera",
      "historial_alta_cliente_cartera",
      "impedir_editar_historial_cartera",
      "asignar_organizacion_y_folio_cartera",
      "cliente_tiene_origen",
      "impedir_cambiar_organizacion_cartera",
      "proteger_conversion_prospecto",
    ]) {
      expect(nombres).toContain(`'${nueva}'`);
    }
  });

  // T-3: las comprobaciones se buscan por su nombre completo.
  it("Biblioteca (versiones, vigencias y visibilidad): permisos de fecha_vencimiento y visibilidad, sus 2 check y sus 3 triggers en biblioteca", () => {
    const permisos = comprobacionExacta(
      "biblioteca: authenticated lee, inserta solo las columnas de contenido, carpeta_id y fecha_vencimiento y actualiza solo archivado_en, carpeta_id, fecha_vencimiento y visibilidad, sin borrar; anon nada",
    );
    expect(permisos).toContain("= array['carpeta_id', 'categoria', 'descripcion', 'enlace', 'fecha_vencimiento', 'nombre', 'ruta', 'tamano_bytes', 'tipo', 'tipo_mime']");
    expect(permisos).toContain("= array['archivado_en', 'carpeta_id', 'fecha_vencimiento', 'visibilidad']");
    const restricciones = comprobacionExacta("las restricciones de biblioteca");
    for (const c of ["biblioteca_vigencia_solo_archivos", "biblioteca_visibilidad_valida"]) expect(restricciones).toContain(`'${c}'`);
    const triggers = comprobacionExacta("los triggers");
    for (const tg of ["biblioteca_crear_version_inicial", "biblioteca_registrar_bitacora", "biblioteca_revisar_vigencia_y_visibilidad"]) {
      expect(triggers).toContain(`'${tg}'`);
    }
  });
});
