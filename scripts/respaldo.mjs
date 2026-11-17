// Respaldo LOCAL de Supabase (Sprint 2b, etapa E): la base completa y los
// archivos del almacenamiento (bucket biblioteca), con un manifiesto de
// tamaños y huellas SHA-256.
//
//   npm run respaldo                        -> D:\respaldos\crediflexi\AAAA-MM-DD_HHMMSS\
//   npm run respaldo -- --destino E:\copias -> E:\copias\AAAA-MM-DD_HHMMSS\
//   (o la variable RESPALDO_DIR)
//
// SIN CIFRAR: solo sirve mientras haya datos sintéticos. El respaldo de
// producción debe ir cifrado (lista previa a datos reales del README).
//
// Solo usa los contenedores locales de Supabase (supabase_db_<project_id> y
// supabase_storage_<project_id>) con docker; no lee llaves ni el entorno de la
// app, y no imprime secretos. El manifiesto guarda además una huella md5 por
// tabla de la app, de las cuentas y de los objetos del almacenamiento, tomada
// antes y después del volcado (si cambian en medio, el respaldo falla): con ella
// npm run respaldo:probar compara lo restaurado sin depender de la base actual. El destino debe estar fuera del repositorio. Si
// algo falla a medias, la carpeta queda como "<nombre>.incompleto" y no se
// borra nada.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DESTINO_POR_OMISION = "D:\\respaldos\\crediflexi";
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOTA = "Respaldo local SIN CIFRAR: solo para datos sintéticos. El de producción debe ir cifrado (lista previa a datos reales del README).";

/**
 * Una línea "nombre huella" por tabla de public, más auth.users (con la
 * contraseña cifrada) y storage.objects. Es la misma consulta en la base de
 * desarrollo y en la restaurada (npm run respaldo:probar).
 */
export const CONSULTA_HUELLAS = `select n || ' ' || h from (
  select 'public.' || c.relname as n,
    (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as h from public.%I t', chr(10), '', c.relname), false, true, '')))[1]::text as h
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind = 'r'
  union all
  select 'auth.users', md5(coalesce(string_agg(id::text || coalesce(email, '') || coalesce(encrypted_password, ''), ',' order by id), '')) from auth.users
  union all
  select 'storage.objects', md5(coalesce(string_agg(bucket_id || name || coalesce(version, '') || coalesce(metadata::text, ''), ',' order by bucket_id, name), '')) from storage.objects
) x order by 1;`;

/** "nombre huella" por línea -> { nombre: huella }. */
export function leerHuellas(texto) {
  const huellas = {};
  for (const linea of texto.split(/\r?\n/)) {
    const l = linea.trim();
    if (l === "") continue;
    const espacio = l.indexOf(" ");
    huellas[l.slice(0, espacio)] = l.slice(espacio + 1);
  }
  return huellas;
}

export function parsearArgumentos(argv, entorno) {
  let destino = entorno.RESPALDO_DIR || DESTINO_POR_OMISION;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--destino") {
      const valor = argv[i + 1];
      if (valor === undefined || valor.startsWith("--")) throw new Error("--destino necesita una carpeta, por ejemplo: --destino D:\\respaldos\\crediflexi");
      destino = valor;
      i++;
    } else {
      throw new Error(`El argumento ${argv[i]} no se reconoce. Usa solo --destino <carpeta>.`);
    }
  }
  return { destino };
}

/** Carpeta absoluta y fuera del repositorio (en Windows sin distinguir mayúsculas). */
export function validarDestino(destino, raiz) {
  if (!path.isAbsolute(destino)) {
    throw new Error(`El destino "${destino}" debe ser una ruta completa, por ejemplo D:\\respaldos\\crediflexi.`);
  }
  const d = path.resolve(destino);
  const r = path.resolve(raiz);
  const comparar = (s) => (process.platform === "win32" ? s.toLowerCase() : s);
  if (comparar(d) === comparar(r) || comparar(d).startsWith(comparar(r) + path.sep)) {
    throw new Error(`El destino "${destino}" está dentro del repositorio. Elige una carpeta fuera del repositorio (por ejemplo D:\\respaldos\\crediflexi) para que el respaldo nunca termine en git.`);
  }
  return d;
}

const formatoMexico = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Mexico_City",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** AAAA-MM-DD_HHMMSS en la Ciudad de México. */
export function nombreCarpeta(instante) {
  const p = Object.fromEntries(formatoMexico.formatToParts(instante).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}${p.second}`;
}

/** project_id de supabase/config.toml (la línea sin comentar). */
export function leerProjectId(toml) {
  const m = /^project_id\s*=\s*"([A-Za-z0-9_-]+)"\s*$/m.exec(toml);
  if (m === null) throw new Error("No se encontró un project_id válido en supabase/config.toml (solo letras, números, - y _).");
  return m[1];
}

export function armarManifiesto({ creado, commit, proyecto, postgres, huellasTablas, archivos }) {
  const ordenados = [...archivos].sort((a, b) => a.ruta.localeCompare(b.ruta));
  const huellas = Object.fromEntries(Object.keys(huellasTablas).sort().map((k) => [k, huellasTablas[k]]));
  return {
    creado,
    commit,
    proyecto,
    postgres,
    cifrado: false,
    nota: NOTA,
    totalBytes: ordenados.reduce((s, a) => s + a.bytes, 0),
    huellasTablas: huellas,
    archivos: ordenados,
  };
}

// --- Parte con efectos (docker y disco) -------------------------------------

function docker(args) {
  const r = spawnSync("docker", args, { encoding: "utf8" });
  if (r.error) throw new Error("No se encontró docker. Abre Docker Desktop y vuelve a intentar.");
  return r;
}

function huellasDe(contenedor) {
  const r = docker(["exec", contenedor, "psql", "-U", "postgres", "-d", "postgres", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", CONSULTA_HUELLAS]);
  if (r.status !== 0) throw new Error(`No se pudieron calcular las huellas de las tablas: ${r.stderr.trim().slice(0, 300)}`);
  return leerHuellas(r.stdout);
}

function exigirContenedor(nombre) {
  const r = docker(["inspect", "-f", "{{.State.Running}}", nombre]);
  if (r.status !== 0 || r.stdout.trim() !== "true") {
    throw new Error(`El contenedor ${nombre} no está corriendo. Ejecuta primero: npm run db:start`);
  }
}

/** pg_dump completo (formato custom) a un archivo, sin pasar por la consola. */
function volcarBase(contenedor, archivo) {
  return new Promise((resolver, rechazar) => {
    const salida = createWriteStream(archivo);
    const p = spawn("docker", ["exec", contenedor, "pg_dump", "-U", "postgres", "-Fc", "-d", "postgres"]);
    let error = "";
    p.stderr.on("data", (d) => (error += d));
    p.stdout.pipe(salida);
    p.on("error", () => rechazar(new Error("No se pudo ejecutar docker para volcar la base.")));
    p.on("close", (codigo) => {
      salida.close(() => (codigo === 0 ? resolver() : rechazar(new Error(`pg_dump falló (código ${codigo}): ${error.trim().slice(0, 300)}`))));
    });
  });
}

function sha256(archivo) {
  return new Promise((resolver, rechazar) => {
    const h = createHash("sha256");
    createReadStream(archivo)
      .on("data", (d) => h.update(d))
      .on("end", () => resolver(h.digest("hex")))
      .on("error", rechazar);
  });
}

function archivosDe(carpeta) {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.join(d.parentPath, d.name));
}

async function principal() {
  try {
    const { destino } = parsearArgumentos(process.argv.slice(2), process.env);
    const base = validarDestino(destino, RAIZ);
    const proyecto = leerProjectId(readFileSync(path.join(RAIZ, "supabase", "config.toml"), "utf8"));
    const contenedorDb = `supabase_db_${proyecto}`;
    const contenedorStorage = `supabase_storage_${proyecto}`;
    exigirContenedor(contenedorDb);
    exigirContenedor(contenedorStorage);

    const ahora = new Date();
    const nombre = nombreCarpeta(ahora);
    const final = path.join(base, nombre);
    const temporal = `${final}.incompleto`;
    if (existsSync(final) || existsSync(temporal)) throw new Error(`Ya existe ${final}. Espera un segundo y vuelve a intentar.`);
    mkdirSync(temporal, { recursive: true });

    const huellasAntes = huellasDe(contenedorDb);
    console.log(`Volcando la base (${contenedorDb})…`);
    await volcarBase(contenedorDb, path.join(temporal, "base.dump"));
    const huellasTablas = huellasDe(contenedorDb);
    if (JSON.stringify(huellasAntes) !== JSON.stringify(huellasTablas)) {
      throw new Error("La base cambió mientras se respaldaba (alguien guardó algo). Vuelve a correr npm run respaldo con la app sin uso.");
    }

    console.log(`Copiando el almacenamiento (${contenedorStorage})…`);
    const cp = docker(["cp", `${contenedorStorage}:/mnt/.`, path.join(temporal, "almacenamiento")]);
    if (cp.status !== 0) throw new Error(`No se pudo copiar el almacenamiento: ${cp.stderr.trim().slice(0, 300)}`);

    const postgres = docker(["exec", contenedorDb, "psql", "-U", "postgres", "-t", "-A", "-c", "show server_version"]).stdout.trim();
    const git = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: RAIZ, encoding: "utf8" }).stdout.trim();

    const archivos = [];
    for (const f of archivosDe(temporal)) {
      archivos.push({ ruta: path.relative(temporal, f).split(path.sep).join("/"), bytes: statSync(f).size, sha256: await sha256(f) });
    }
    const creado = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "medium" }).format(ahora);
    const manifiesto = armarManifiesto({ creado: `${creado} (Ciudad de México)`, commit: git, proyecto, postgres: `PostgreSQL ${postgres}`, huellasTablas, archivos });
    writeFileSync(path.join(temporal, "manifiesto.json"), `${JSON.stringify(manifiesto, null, 2)}\n`);

    renameSync(temporal, final);
    const almacenamiento = archivos.filter((a) => a.ruta.startsWith("almacenamiento/")).length;
    console.log(`Respaldo listo en ${final}`);
    console.log(`  base.dump: ${archivos.find((a) => a.ruta === "base.dump").bytes} bytes; almacenamiento: ${almacenamiento} archivos; total ${manifiesto.totalBytes} bytes.`);
    console.log(`  ${NOTA}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) principal();
