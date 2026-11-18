// Consultas de solo lectura al catálogo de la base local (pg_proc,
// pg_policies, permisos), para lo que la Data API no deja ver: si una función
// es security definer, qué políticas restrictivas hay, qué permisos tiene cada
// rol. Corre psql dentro del contenedor local supabase_db_<project_id>, con la
// sesión en solo lectura (default_transaction_read_only): no puede escribir
// aunque la consulta lo intente. Nunca toca un proyecto en la nube.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

function contenedor(): string {
  const config = readFileSync(path.join(process.cwd(), "supabase", "config.toml"), "utf8");
  const id = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if (!id) throw new Error("No se encontró project_id en supabase/config.toml.");
  return `supabase_db_${id}`;
}

// Devuelve las filas como arreglos de texto (columnas separadas por "|").
export function consultarCatalogo(sql: string): string[][] {
  let salida: string;
  try {
    salida = execFileSync(
      "docker",
      [
        "exec",
        "-e",
        "PGOPTIONS=-c default_transaction_read_only=on",
        contenedor(),
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-X",
        "-A",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (e) {
    const detalle = (e as { stderr?: string }).stderr?.trim() || (e as Error).message;
    throw new Error(`No se pudo consultar el catálogo de la base local (¿corre npm run db:start?): ${detalle}`);
  }
  return salida
    .split(/\r?\n/)
    .filter((l) => l !== "")
    .map((l) => l.split("|"));
}
