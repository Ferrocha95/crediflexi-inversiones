// Prueba de restauración del respaldo local más reciente (Sprint 2b, etapa E).
//
//   npm run respaldo:probar                         -> el más reciente de D:\respaldos\crediflexi
//   npm run respaldo:probar -- --destino E:\copias  -> el más reciente de esa carpeta (o RESPALDO_DIR)
//
// En un contenedor de Postgres APARTE (misma imagen que supabase_db_<project_id>,
// sin puertos publicados en el host) y un volumen aparte: restaura base.dump y
// almacenamiento/, compara las huellas md5 de las tablas contra las del
// manifiesto y el SHA-256 de cada archivo, y borra el contenedor y el volumen al
// terminar, pase lo que pase. Nunca toca la base de desarrollo.
//
// Errores de pg_restore: solo son esperados los de los roles
// supabase_realtime_admin y supabase_functions_admin (que la imagen sola no
// trae), cada uno sobre su propio esquema (realtime y supabase_functions).
// Cualquier otro error da NO CUADRA con el error completo; el total no cuenta.
//
// Imprime al final una sola palabra, CUADRA o NO CUADRA, y el detalle debajo.

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CONSULTA_HUELLAS, leerHuellas, leerProjectId, parsearArgumentos } from "./respaldo.mjs";

export { leerHuellas };

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Rol que la imagen sola no trae -> el único esquema donde su error es esperado. */
export const ERRORES_ESPERADOS = { supabase_realtime_admin: "realtime", supabase_functions_admin: "supabase_functions" };

const RE_RESUMEN = /^pg_restore: warning: errors ignored on restore: \d+$/;
const RE_ROL = /^pg_restore: error: could not execute query: ERROR: {2}role "([^"]+)" does not exist$/;
const PREFIJO_COMANDO = "Command was: ";

/** ALTER … <esquema>.<objeto> OWNER TO <rol>; (una sola sentencia) o GRANT … ON SCHEMA <esquema> …; línea por línea. */
function comandoEsperado(comando, rol, esquema) {
  const lineas = comando.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  if (lineas.length === 0) return false;
  if (lineas.length === 1 && lineas[0].startsWith("ALTER ")) {
    const l = lineas[0];
    const unaSentencia = l.indexOf(";") === l.length - 1;
    const re = new RegExp(`^ALTER (TYPE|TABLE|FUNCTION|SEQUENCE|VIEW|MATERIALIZED VIEW|AGGREGATE|PROCEDURE) ${esquema}\\..+ OWNER TO ${rol};$`);
    return unaSentencia && re.test(l);
  }
  const reGrant = new RegExp(`^GRANT [A-Z, ]+ ON SCHEMA ${esquema} TO [a-z_]+( WITH GRANT OPTION)?;$`);
  return lineas.every((l) => reGrant.test(l));
}

/**
 * Separa la salida de pg_restore en bloques (cada uno empieza con "pg_restore: ")
 * y los clasifica. Solo el resumen "errors ignored on restore: N" se omite; todo
 * lo demás es esperado (rol y esquema exactos) o inesperado.
 */
export function clasificarErrores(salida) {
  const bloques = [];
  let actual = null;
  for (const linea of salida.replace(/\r\n/g, "\n").split("\n")) {
    if (linea.startsWith("pg_restore: ")) {
      if (actual !== null) bloques.push(actual);
      actual = [linea];
    } else if (actual !== null) {
      actual.push(linea);
    } else if (linea.trim() !== "") {
      bloques.push([linea]);
    }
  }
  if (actual !== null) bloques.push(actual);

  const esperados = [];
  const inesperados = [];
  for (const b of bloques) {
    const texto = b.join("\n").trimEnd();
    const [primera, ...resto] = b;
    if (RE_RESUMEN.test(primera) && resto.every((l) => l.trim() === "")) continue;
    const rol = RE_ROL.exec(primera)?.[1];
    const esquema = rol === undefined ? undefined : ERRORES_ESPERADOS[rol];
    const cuerpo = resto.join("\n");
    if (esquema !== undefined && cuerpo.startsWith(PREFIJO_COMANDO)) {
      const comando = cuerpo.slice(PREFIJO_COMANDO.length);
      if (comandoEsperado(comando, rol, esquema)) {
        esperados.push({ rol, esquema, comando: comando.trim() });
        continue;
      }
    }
    inesperados.push({ texto });
  }
  return { esperados, inesperados };
}

/** El respaldo completo más reciente (AAAA-MM-DD_HHMMSS); ignora .incompleto y lo demás. */
export function elegirRespaldo(nombres) {
  const completos = nombres.filter((n) => /^\d{4}-\d{2}-\d{2}_\d{6}$/.test(n)).sort();
  return completos.length === 0 ? null : completos[completos.length - 1];
}

/** Diferencias entre lo esperado (respaldo) y lo restaurado, ordenadas por nombre. */
export function compararHuellas(esperadas, restauradas) {
  const nombres = [...new Set([...Object.keys(esperadas), ...Object.keys(restauradas)])].sort();
  const diferencias = [];
  for (const n of nombres) {
    if (!(n in restauradas)) diferencias.push(`${n}: falta en lo restaurado`);
    else if (!(n in esperadas)) diferencias.push(`${n}: no está en el respaldo`);
    else if (esperadas[n] !== restauradas[n]) diferencias.push(`${n}: distinta (esperada ${esperadas[n]}, restaurada ${restauradas[n]})`);
  }
  return diferencias;
}

export function veredicto({ inesperados, diferencias }) {
  const detalle = [];
  for (const e of inesperados) detalle.push("Error inesperado de pg_restore:", e.texto, "");
  for (const d of diferencias) detalle.push(`Diferencia: ${d}`);
  return { palabra: inesperados.length === 0 && diferencias.length === 0 ? "CUADRA" : "NO CUADRA", detalle };
}

// --- Parte con efectos (docker y disco) -------------------------------------

function docker(args, opciones = {}) {
  const r = spawnSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opciones });
  if (r.error) throw new Error("No se encontró docker. Abre Docker Desktop y vuelve a intentar.");
  return r;
}

function exigir(r, accion) {
  if (r.status !== 0) throw new Error(`No se pudo ${accion}: ${(r.stderr || r.stdout).trim().slice(0, 500)}`);
  return r.stdout;
}

function imagenDe(contenedor) {
  const r = docker(["inspect", "-f", "{{.Config.Image}}", contenedor]);
  if (r.status !== 0) throw new Error(`No existe el contenedor ${contenedor}. Ejecuta primero: npm run db:start`);
  return r.stdout.trim();
}

function sha256(archivo) {
  return createHash("sha256").update(readFileSync(archivo)).digest("hex");
}

/** Espera a que la imagen termine de iniciarse (dos respuestas seguidas con sus roles creados). */
function esperarBase(contenedor) {
  let seguidas = 0;
  for (let i = 0; i < 90; i++) {
    const r = docker(["exec", contenedor, "psql", "-U", "supabase_admin", "-d", "postgres", "-t", "-A", "-c", "select count(*) from pg_roles where rolname = 'supabase_storage_admin'"]);
    seguidas = r.status === 0 && r.stdout.trim() === "1" ? seguidas + 1 : 0;
    if (seguidas === 2) return;
    spawnSync(process.execPath, ["-e", "setTimeout(() => {}, 2000)"]);
  }
  throw new Error("La base de prueba no terminó de iniciar en 3 minutos.");
}

function probar(carpeta, proyecto, recursos) {
  const manifiesto = JSON.parse(readFileSync(path.join(carpeta, "manifiesto.json"), "utf8"));
  if (manifiesto.huellasTablas === undefined) {
    return { inesperados: [], diferencias: ["el manifiesto no trae huellas de las tablas (respaldo anterior al Sprint 2b, E9): corre npm run respaldo y vuelve a probar"] };
  }
  const diferencias = [];

  // 1. Integridad de lo que hay en la carpeta del respaldo.
  for (const a of manifiesto.archivos) {
    const ruta = path.join(carpeta, ...a.ruta.split("/"));
    if (!existsSync(ruta)) diferencias.push(`${a.ruta}: falta en la carpeta del respaldo`);
    else if (sha256(ruta) !== a.sha256) diferencias.push(`${a.ruta}: su SHA-256 en la carpeta del respaldo no es el del manifiesto`);
  }

  // 2. Base en un contenedor aparte, sin puertos publicados.
  const imagenDb = imagenDe(`supabase_db_${proyecto}`);
  console.log(`Creando la base de prueba ${recursos.contenedor} (${imagenDb}), sin puertos publicados…`);
  exigir(docker(["run", "-d", "--name", recursos.contenedor, "-e", `POSTGRES_PASSWORD=${randomBytes(18).toString("hex")}`, imagenDb]), "crear el contenedor de prueba");
  recursos.contenedorCreado = true;
  esperarBase(recursos.contenedor);
  exigir(docker(["cp", path.join(carpeta, "base.dump"), `${recursos.contenedor}:/tmp/base.dump`]), "copiar base.dump al contenedor de prueba");
  console.log("Restaurando base.dump…");
  const restauracion = docker(["exec", recursos.contenedor, "pg_restore", "-U", "supabase_admin", "-d", "postgres", "--clean", "--if-exists", "/tmp/base.dump"]);
  const { esperados, inesperados } = clasificarErrores(`${restauracion.stdout}${restauracion.stderr}`);
  console.log(`  errores esperados (roles de realtime y funciones en su esquema): ${esperados.length}; inesperados: ${inesperados.length}`);
  const huellas = leerHuellas(
    exigir(docker(["exec", recursos.contenedor, "psql", "-U", "supabase_admin", "-d", "postgres", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", CONSULTA_HUELLAS]), "calcular las huellas restauradas"),
  );
  diferencias.push(...compararHuellas(manifiesto.huellasTablas, huellas).map((d) => `tabla ${d}`));

  // 3. Almacenamiento en un volumen aparte.
  const imagenStorage = imagenDe(`supabase_storage_${proyecto}`);
  exigir(docker(["volume", "create", recursos.volumen]), "crear el volumen de prueba");
  recursos.volumenCreado = true;
  const origen = path.join(carpeta, "almacenamiento");
  if (existsSync(origen)) {
    console.log("Restaurando almacenamiento/…");
    exigir(docker(["run", "--rm", "--entrypoint", "sh", "-v", `${recursos.volumen}:/mnt`, "-v", `${origen}:/origen:ro`, imagenStorage, "-c", "cp -a /origen/. /mnt/"]), "copiar el almacenamiento al volumen de prueba");
  }
  const lista = exigir(docker(["run", "--rm", "--entrypoint", "sh", "-v", `${recursos.volumen}:/mnt`, imagenStorage, "-c", "cd /mnt && find . -type f -exec sha256sum {} +"]), "leer el volumen de prueba");
  const restaurados = {};
  for (const l of lista.split("\n")) {
    const m = /^([0-9a-f]{64}) {2}\.\/(.+)$/.exec(l.trim());
    if (m !== null) restaurados[`almacenamiento/${m[2]}`] = m[1];
  }
  const esperadosArchivos = Object.fromEntries(manifiesto.archivos.filter((a) => a.ruta.startsWith("almacenamiento/")).map((a) => [a.ruta, a.sha256]));
  diferencias.push(...compararHuellas(esperadosArchivos, restaurados).map((d) => `archivo ${d}`));

  // 4. Cada objeto restaurado en storage.objects tiene su archivo.
  const objetos = exigir(
    docker(["exec", recursos.contenedor, "psql", "-U", "supabase_admin", "-d", "postgres", "-t", "-A", "-c", "select bucket_id || '/' || name || '/' || coalesce(version, '') from storage.objects order by 1"]),
    "leer storage.objects restaurado",
  );
  for (const o of objetos.split("\n").map((l) => l.trim()).filter((l) => l !== "")) {
    if (!(`almacenamiento/stub/stub/${o}` in restaurados)) diferencias.push(`objeto ${o}: está en storage.objects pero no tiene archivo restaurado`);
  }

  console.log(`  tablas comparadas: ${Object.keys(manifiesto.huellasTablas).length}; archivos comparados: ${Object.keys(esperadosArchivos).length}`);
  return { inesperados, diferencias };
}

function limpiar(recursos) {
  const avisos = [];
  if (recursos.contenedorCreado) {
    const r = docker(["rm", "-f", recursos.contenedor]);
    if (r.status !== 0) avisos.push(`No se pudo borrar el contenedor ${recursos.contenedor}: bórralo con docker rm -f ${recursos.contenedor}`);
  }
  if (recursos.volumenCreado) {
    const r = docker(["volume", "rm", "-f", recursos.volumen]);
    if (r.status !== 0) avisos.push(`No se pudo borrar el volumen ${recursos.volumen}: bórralo con docker volume rm ${recursos.volumen}`);
  }
  recursos.contenedorCreado = false;
  recursos.volumenCreado = false;
  return avisos;
}

function principal() {
  const sufijo = randomBytes(4).toString("hex");
  const recursos = { contenedor: `crediflexi_prueba_restauracion_${sufijo}`, volumen: `crediflexi_prueba_restauracion_${sufijo}`, contenedorCreado: false, volumenCreado: false };
  const alInterrumpir = () => {
    for (const a of limpiar(recursos)) console.error(a);
    console.log("NO CUADRA");
    console.log("La prueba se interrumpió antes de terminar.");
    process.exit(1);
  };
  process.on("SIGINT", alInterrumpir);

  let resultado;
  try {
    const { destino } = parsearArgumentos(process.argv.slice(2), process.env);
    if (!existsSync(destino)) throw new Error(`No existe la carpeta de respaldos ${destino}. Corre primero: npm run respaldo`);
    const nombre = elegirRespaldo(readdirSync(destino));
    if (nombre === null) throw new Error(`No hay respaldos completos en ${destino}. Corre primero: npm run respaldo`);
    const carpeta = path.join(destino, nombre);
    console.log(`Probando el respaldo ${carpeta}`);
    const proyecto = leerProjectId(readFileSync(path.join(RAIZ, "supabase", "config.toml"), "utf8"));
    resultado = veredicto(probar(carpeta, proyecto, recursos));
  } catch (e) {
    resultado = { palabra: "NO CUADRA", detalle: [e instanceof Error ? e.message : String(e)] };
  } finally {
    const avisos = limpiar(recursos);
    if (resultado !== undefined) resultado.detalle.push(...avisos);
    console.log(avisos.length === 0 ? "Contenedor y volumen de prueba borrados." : "Atención: no se pudo borrar todo (ver detalle).");
  }

  console.log("");
  console.log(resultado.palabra);
  for (const l of resultado.detalle) console.log(l);
  process.exitCode = resultado.palabra === "CUADRA" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
