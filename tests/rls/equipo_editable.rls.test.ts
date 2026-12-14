// Rebanada 4, tramo 2 (condición de Fernando, 14/12/2026): la lista de
// ejecutivos editables en TypeScript (equipoEditable, decisión P3) tiene que
// decir lo mismo que la base (privado.puede_editar_semana_de) para los mismos
// usuarios.
//
// Universo: los 11 usuarios base de fixtures.ts y una organización temporal con
// los casos que los datos base no tienen (gerente bajo gerente, ejecutivo de
// segundo nivel, cadena que pasa por un gerente inactivo, ejecutivo sin jefe,
// gerente y director con la bandera Sistemas). La organización temporal se
// crea con el administrador y se borra en afterAll, pase o falle.
//
// La respuesta de la base se lee con psql dentro del contenedor local, en
// solo lectura (catalogo.ts), haciéndose pasar por cada usuario: rol
// authenticated y su auth_id en request.jwt.claims. El esquema privado no está
// expuesto por la API, así que no hay otra forma de preguntarle a la función.
//
// Dos pruebas:
//   1. La base permite exactamente los pares esperados (comprueba el arnés y
//      la migración del tramo 1).
//   2. Para cada usuario, la lista de TypeScript es igual a lo que permite la
//      base (sin contarse a sí mismo). Importa el módulo en la prueba, para que
//      la 1 corra aunque el módulo todavía no exista.

import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Registro, comoAdmin } from "./admin";
import { consultarCatalogo } from "./catalogo";
import type { ClaveUsuario } from "./fixtures";

const admin = comoAdmin();
const reg = new Registro(admin);

type ClaveTemporal = "DO" | "DS" | "GA" | "GB" | "GI" | "GS" | "EB" | "EI" | "EIN" | "ES" | "EN";
type Clave = ClaveUsuario | ClaveTemporal;

interface PersonaBase {
  id: string;
  authId: string;
  nombre: string;
  rol: string;
  activo: boolean;
  jefeId: string | null;
  sistemas: boolean;
  organizacionId: string;
}

const ids = {} as Record<Clave, string>;
let personas: PersonaBase[] = [];
const claveDe = (id: string) => (Object.entries(ids) as [Clave, string][]).find(([, v]) => v === id)?.[0] ?? `?${id}`;

// Lo que la base debe permitir a cada uno sobre OTRA persona (fuera de la diagonal).
const ESPERADO: Record<Clave, Clave[]> = {
  D1: ["E1", "E2", "E3", "E6", "S1"],
  G1: ["E1", "E2", "E6", "S1"],
  G2: ["E3"],
  D2: ["E4"],
  E1: [],
  E2: [],
  E3: [],
  E4: [],
  E5: [],
  E6: [],
  S1: [],
  DO: ["EB", "EI", "EN", "ES"],
  DS: ["EB", "EI", "EN", "ES"],
  GA: ["EB", "EI"],
  GB: ["EB"],
  GI: [],
  GS: ["ES"],
  EB: [],
  EI: [],
  EIN: [],
  ES: [],
  EN: [],
};

/** 11 usuarios base + 11 de la organización temporal. */
const TOTAL_PERSONAS = 22;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Lo que privado.puede_editar_semana_de responde a `yo` para cada persona del universo. */
function respuestaDeLaBase(yo: PersonaBase): Map<string, boolean> {
  if (!UUID.test(yo.authId) || personas.some((p) => !UUID.test(p.id))) throw new Error("Id inesperado en el universo de prueba.");
  const lista = personas.map((p) => `'${p.id}'`).join(",");
  const claims = JSON.stringify({ sub: yo.authId, role: "authenticated" });
  const lineas = consultarCatalogo(
    `set role authenticated; set request.jwt.claims = '${claims}'; ` +
      `select d::text, privado.puede_editar_semana_de(d) from unnest(array[${lista}]::uuid[]) d;`,
  );
  // psql imprime la etiqueta de cada SET: se ignoran solo las líneas que son exactamente «SET».
  const esEtiquetaSet = (l: string[]) => l.length === 1 && l[0] === "SET";
  const descartadas = lineas.filter(esEtiquetaSet);
  const filas = lineas.filter((l) => !esEtiquetaSet(l));
  for (const l of filas) {
    if (l.length !== 2) throw new Error(`Línea inesperada de la base: «${l.join("|")}» tiene ${l.length} columnas; se esperaban 2.`);
  }
  if (filas.length !== TOTAL_PERSONAS || personas.length !== TOTAL_PERSONAS) {
    throw new Error(
      `La base respondió ${filas.length} filas; se esperaban ${TOTAL_PERSONAS} (personas en el universo: ${personas.length}). ` +
        `Líneas descartadas: ${descartadas.length === 0 ? "ninguna" : descartadas.map((l) => `«${l.join("|")}»`).join(", ")}.`,
    );
  }
  console.log(`Base, como ${claveDe(yo.id)}: ${filas.length} filas leídas; ${descartadas.length} líneas «SET» descartadas.`);
  return new Map(filas.map(([id, puede]) => [id, puede === "t"]));
}

beforeAll(async () => {
  const datos = inject("rls");
  Object.assign(ids, datos.idsUsuarios);

  const org = await reg.crearOrganizacion("Equipo");
  const o1 = await reg.crearSucursal(org, "Equipo");
  const o2 = await reg.crearSucursal(org, "Equipo");
  const crear = async (clave: ClaveTemporal, opciones: Parameters<Registro["crearUsuario"]>[0]) => {
    ids[clave] = (await reg.crearUsuario(opciones)).id;
  };
  await crear("DO", { sucursalId: o1, rol: "DIRECTOR_REGIONAL" });
  await crear("DS", { sucursalId: o2, rol: "DIRECTOR_REGIONAL" });
  await crear("GA", { sucursalId: o1, rol: "GERENTE", jefeId: ids.DO });
  await crear("GB", { sucursalId: o1, rol: "GERENTE", jefeId: ids.GA });
  await crear("GI", { sucursalId: o1, rol: "GERENTE", jefeId: ids.GA, activo: false });
  await crear("GS", { sucursalId: o2, rol: "GERENTE", jefeId: ids.DO });
  await crear("EB", { sucursalId: o2, rol: "EJECUTIVO", jefeId: ids.GB });
  await crear("EI", { sucursalId: o2, rol: "EJECUTIVO", jefeId: ids.GI });
  await crear("EIN", { sucursalId: o1, rol: "EJECUTIVO", jefeId: ids.GA, activo: false });
  await crear("ES", { sucursalId: o2, rol: "EJECUTIVO", jefeId: ids.GS });
  await crear("EN", { sucursalId: o1, rol: "EJECUTIVO" });
  const bandera = await admin.from("usuarios").update({ sistemas: true }).in("id", [ids.GS, ids.DS]).select("id");
  if (bandera.error || bandera.data?.length !== 2) throw new Error(`No se pudo poner la bandera Sistemas: ${bandera.error?.message ?? "filas distintas de 2"}`);

  const lista = Object.values(ids)
    .map((id) => `'${id}'`)
    .join(",");
  personas = consultarCatalogo(
    "select u.id, u.auth_id, u.nombre, u.rol, u.activo, coalesce(u.jefe_id::text, ''), u.sistemas, s.organizacion_id " +
      `from public.usuarios u join public.sucursales s on s.id = u.sucursal_id where u.id in (${lista}) order by u.id;`,
  ).map(([id, authId, nombre, rol, activo, jefe, sistemas, organizacionId]) => ({
    id,
    authId,
    nombre,
    rol,
    activo: activo === "t",
    jefeId: jefe === "" ? null : jefe,
    sistemas: sistemas === "t",
    organizacionId,
  }));
  if (personas.length !== Object.keys(ids).length) throw new Error(`Se leyeron ${personas.length} usuarios de ${Object.keys(ids).length}.`);
}, 120_000);

afterAll(async () => {
  await reg.limpiar();
}, 120_000);

describe("equipo editable: TypeScript contra privado.puede_editar_semana_de", () => {
  it("la base permite exactamente los pares esperados (y a cada usuario activo sobre sí mismo)", () => {
    const obtenido = {} as Record<Clave, Clave[]>;
    const diagonal: string[] = [];
    for (const yo of personas) {
      const base = respuestaDeLaBase(yo);
      const clave = claveDe(yo.id) as Clave;
      obtenido[clave] = personas
        .filter((p) => p.id !== yo.id && base.get(p.id))
        .map((p) => claveDe(p.id) as Clave)
        .sort();
      if (base.get(yo.id) !== yo.activo) diagonal.push(clave);
    }
    expect(obtenido).toEqual(Object.fromEntries(Object.entries(ESPERADO).map(([k, v]) => [k, [...v].sort()])));
    expect(diagonal).toEqual([]);
  }, 120_000);

  it("para cada usuario, la lista de TypeScript es igual a lo que permite la base", async () => {
    const { equipoEditable } = await import("../../src/aplicacion/planSemanal/equipo");
    const diferencias: string[] = [];
    for (const yo of personas) {
      const base = respuestaDeLaBase(yo);
      const segunBase = personas
        .filter((p) => p.id !== yo.id && base.get(p.id))
        .map((p) => claveDe(p.id))
        .sort();
      const segunTs = equipoEditable(yo, personas)
        .map((p: { id: string }) => claveDe(p.id))
        .sort();
      if (JSON.stringify(segunBase) !== JSON.stringify(segunTs)) {
        diferencias.push(`${claveDe(yo.id)}: base [${segunBase.join(", ")}] / TypeScript [${segunTs.join(", ")}]`);
      }
    }
    expect(diferencias).toEqual([]);
  }, 120_000);
});
