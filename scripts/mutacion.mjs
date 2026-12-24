// Prueba de mutación de RLS y triggers, SOLO contra la base local.
//
// Para cada mutación: la aplica con `supabase db query --local`, confirma con una
// consulta de solo lectura que quedó aplicada, corre `npm run test:rls`, anota
// qué pruebas fallaron y SIEMPRE corre `npm run db:reset` (try/finally).
// Antes de aplicar nada comprueba que la base esté en su estado normal; al final
// reinicia una vez más y lo vuelve a comprobar.
//
// Los nombres de las pruebas que fallan se imprimen y se agregan a
// ../informes/mutacion-log.md (C:\dev\informes\mutacion-log.md) al terminar
// cada mutación, sin esperar al final.
//
// Uso: node scripts/mutacion.mjs [--solo 1,2,4,4b]
//
// Código de salida: 0 si todas fueron MATADAS y el estado final es normal;
// 1 si hubo errores o alguna quedó INCONCLUSA (aunque además alguna
// sobreviviera); 2 si alguna SOBREVIVIÓ.

import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exigirBaseSeparada, FILTRO_DOCKER_BASE_SEPARADA } from "./barrera-base-separada.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LOG = resolve(RAIZ, "..", "informes", "mutacion-log.md");

const POLITICA_USUARIOS = '"usuarios: leer según rol y cadena de mando"';

// Política de lectura de usuarios tal como está en la migración, con la rama
// de subordinados que se puede alterar.
function politicaUsuarios(ramaSubordinados) {
  return `
alter policy ${POLITICA_USUARIOS} on public.usuarios
  using (
    id in (select yo.id from privado.usuario_actual() yo)
    or id in (${ramaSubordinados})
    or (
      exists (select 1 from privado.usuario_actual() yo where yo.rol = 'DIRECTOR_REGIONAL')
      and privado.sucursal_visible(sucursal_id)
    )
    or exists (select 1 from privado.usuario_actual() yo where yo.sistemas)
  );`;
}

const definicion = (firma) => `pg_get_functiondef('${firma}'::regprocedure)`;

// Vuelve a crear la función con un fragmento de su cuerpo cambiado (el texto
// debe aparecer tal cual en la migración).
const reemplazarEnFuncion = (firma, de, a) => `
do $mutacion$
begin
  execute replace(${definicion(firma)}, $de$${de}$de$, $a$${a}$a$);
end;
$mutacion$;`;

// Nombre, entre comillas, de la política restrictiva de aal2 de una tabla.
const politicaAal2 = (prefijo) => `"${prefijo}: exigir segundo factor (aal2)"`;

const PROSPECTOS_LEER = '"prospectos: leer según rol y cadena de mando"';
const PROSPECTOS_CREAR = '"prospectos: crear los propios"';
const PROSPECTOS_EDITAR = '"prospectos: editar los propios"';

// Ramas de la política de lectura de prospectos tal como está en la migración
// (dueño, gerente por la cadena, director de la organización).
const RAMA_DUENO = "ejecutivo_id = (select privado.usuario_actual_id())";
const RAMA_GERENTE = `ejecutivo_id in (
      select privado.subordinados(yo.id) from privado.usuario_actual() yo where yo.rol = 'GERENTE'
    )`;
const RAMA_DIRECTOR = `(
      exists (select 1 from privado.usuario_actual() yo where yo.rol = 'DIRECTOR_REGIONAL')
      and ejecutivo_id in (select privado.usuarios_de_mi_organizacion())
    )`;
function politicaProspectos(ramas) {
  return `alter policy ${PROSPECTOS_LEER} on public.prospectos using (${ramas.join(" or ")});`;
}

// Filtro de pg_policies para una política de prospectos (nombre sin comillas).
const politicaDeProspectos = (nombre) =>
  `from pg_policies where schemaname = 'public' and tablename = 'prospectos' and policyname = '${nombre}'`;

const BIBLIOTECA_LEER = '"biblioteca: leer los de mi organización"';
const BIBLIOTECA_CREAR = '"biblioteca: crear Director y Gerente"';

// Filtro de pg_policies para una política de biblioteca (nombre sin comillas).
const politicaDeBiblioteca = (nombre) =>
  `from pg_policies where schemaname = 'public' and tablename = 'biblioteca' and policyname = '${nombre}'`;

const CARPETAS_LEER = '"biblioteca_carpetas: leer las de mi organización"';
const CARPETAS_CREAR = '"biblioteca_carpetas: crear Director y Gerente"';

// Filtro de pg_policies para una política de carpetas (nombre sin comillas).
const politicaDeCarpetas = (nombre) =>
  `from pg_policies where schemaname = 'public' and tablename = 'biblioteca_carpetas' and policyname = '${nombre}'`;

// Columnas, en orden, de la llave foránea de biblioteca hacia carpetas.
const COLUMNAS_LLAVE_CARPETA = `(select array_agg(a.attname::text order by k.n)
           from pg_constraint c
           cross join lateral unnest(c.conkey) with ordinality k (attnum, n)
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
           where c.conrelid = 'public.biblioteca'::regclass and c.contype = 'f'
             and c.confrelid = 'public.biblioteca_carpetas'::regclass)`;

// Filtro de pg_policies para una política del bucket (nombre sin comillas).
const politicaDelBucket = (nombre) =>
  `from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = '${nombre}'`;

// Rama de rol de las políticas de biblioteca tal como está en la migración.
const RAMA_DIRECTOR_O_GERENTE = `exists (
      select 1 from privado.usuario_actual() yo where yo.rol in ('DIRECTOR_REGIONAL', 'GERENTE')
    )`;

// Vista de equipo (rebanada 6, T4; C:\dev\informes\vista_equipo_plan.md §4.3):
// la lectura de plan_versiones y proyeccion_versiones tal como está en las
// migraciones 20261210140000 y 20261210120000 (dueño, gerente por la cadena,
// director de la organización), con la rama del gerente alterable. Las
// mutaciones M-1 a M-4 deben hacer caer S1, S2, S4 y S5.
const PLAN_LEER = "plan_versiones: leer según rol y cadena de mando";
const PROYECCION_LEER = "proyeccion_versiones: leer según rol y cadena de mando";
const politicaVersiones = (tabla, nombre, { gerente = RAMA_GERENTE, director = RAMA_DIRECTOR } = {}) =>
  `alter policy "${nombre}" on public.${tabla} using (${[RAMA_DUENO, gerente, director].join(" or ")});`;
const politicaDeVersiones = (tabla, nombre) =>
  `from pg_policies where schemaname = 'public' and tablename = '${tabla}' and policyname = '${nombre}'`;
// M-1 y M-2 abren al EXTERNO la rama del DIRECTOR: subordinados() solo baja por
// jefe_id y un externo no tiene subordinados, así que abrir la del gerente no
// le daría nada que leer (§14, P2).
const RAMA_DIRECTOR_CON_EXTERNO = `(
      exists (select 1 from privado.usuario_actual() yo where yo.rol in ('DIRECTOR_REGIONAL', 'EXTERNO'))
      and ejecutivo_id in (select privado.usuarios_de_mi_organizacion())
    )`;

const MUTACIONES = [
  {
    id: "1",
    nombre: "1. Política de usuarios con using (true)",
    sql: `alter policy ${POLITICA_USUARIOS} on public.usuarios using (true);`,
    comprobar: `select qual = 'true' as ok from pg_policies
                where schemaname = 'public' and tablename = 'usuarios' and policyname = 'usuarios: leer según rol y cadena de mando'`,
  },
  {
    id: "2",
    nombre: "2. usuario_actual() sin 'and u.activo'",
    sql: `
create or replace function privado.usuario_actual()
returns setof public.usuarios
language sql stable security definer set search_path = '' rows 1
as $$
  select u.* from public.usuarios u where u.auth_id = (select auth.uid());
$$;`,
    comprobar: `select position('u.activo' in ${definicion("privado.usuario_actual()")}) = 0 as ok`,
  },
  {
    id: "3",
    nombre: "3. sucursal_visible: director sin límite de organización",
    sql: `
create or replace function privado.sucursal_visible(p_sucursal uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from privado.usuario_actual() yo
    join public.sucursales mia on mia.id = yo.sucursal_id
    join public.sucursales s on s.id = p_sucursal
    where s.id = yo.sucursal_id
       or (yo.rol = 'DIRECTOR_REGIONAL')
       or (yo.rol = 'GERENTE'
           and exists (
             select 1 from public.usuarios sub
             where sub.id in (select privado.subordinados(yo.id))
               and sub.sucursal_id = s.id
           ))
  );
$$;`,
    comprobar: `select position('s.organizacion_id = mia.organizacion_id' in ${definicion("privado.sucursal_visible(uuid)")}) = 0 as ok`,
  },
  {
    id: "4",
    nombre: "4. Escritura en usuarios para authenticated (grant + política for all)",
    sql: [
      `grant insert, update, delete on public.usuarios to authenticated`,
      `create policy "mutacion: escribir todo" on public.usuarios
         for all to authenticated using (true) with check (true)`,
    ],
    comprobar: `select has_table_privilege('authenticated', 'public.usuarios', 'INSERT')
                   and has_table_privilege('authenticated', 'public.usuarios', 'UPDATE')
                   and has_table_privilege('authenticated', 'public.usuarios', 'DELETE')
                   and exists (select 1 from pg_policies where tablename = 'usuarios' and policyname = 'mutacion: escribir todo') as ok`,
  },
  {
    id: "4b",
    nombre: "4b. Escritura en usuarios para authenticated (grant + políticas separadas de insert, update y delete)",
    sql: [
      `grant insert, update, delete on public.usuarios to authenticated`,
      `create policy "mutacion: insertar" on public.usuarios
         for insert to authenticated with check (true)`,
      `create policy "mutacion: actualizar" on public.usuarios
         for update to authenticated using (true) with check (true)`,
      `create policy "mutacion: borrar" on public.usuarios
         for delete to authenticated using (true)`,
    ],
    // Además de las tres políticas nuevas, la de lectura sigue intacta.
    comprobar: `select has_table_privilege('authenticated', 'public.usuarios', 'INSERT')
                   and has_table_privilege('authenticated', 'public.usuarios', 'UPDATE')
                   and has_table_privilege('authenticated', 'public.usuarios', 'DELETE')
                   and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'usuarios'
                          and (policyname, cmd) in (('mutacion: insertar', 'INSERT'),
                                                    ('mutacion: actualizar', 'UPDATE'),
                                                    ('mutacion: borrar', 'DELETE'))) = 3
                   and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'usuarios'
                          and cmd = 'SELECT' and policyname = 'usuarios: leer según rol y cadena de mando'
                          and position('GERENTE' in qual) > 0) = 1 as ok`,
  },
  {
    id: "5",
    nombre: "5. Lectura de usuarios para anon (grant + política)",
    sql: [
      `grant select on public.usuarios to anon`,
      `create policy "mutacion: anon lee todo" on public.usuarios
         for select to anon using (true)`,
    ],
    comprobar: `select has_table_privilege('anon', 'public.usuarios', 'SELECT')
                   and exists (select 1 from pg_policies where tablename = 'usuarios' and policyname = 'mutacion: anon lee todo') as ok`,
  },
  {
    id: "6",
    nombre: "6. Sin trigger usuarios_validar_cadena_de_mando",
    sql: `drop trigger usuarios_validar_cadena_de_mando on public.usuarios;`,
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'usuarios_validar_cadena_de_mando') as ok`,
  },
  {
    id: "7",
    nombre: "7. Sin trigger sucursales_impedir_cambio_organizacion",
    sql: `drop trigger sucursales_impedir_cambio_organizacion on public.sucursales;`,
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'sucursales_impedir_cambio_organizacion') as ok`,
  },
  {
    id: "8",
    nombre: "8. subordinados solo devuelve subordinados directos",
    sql: `
create or replace function privado.subordinados(p_jefe uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  with
  org_jefe as (
    select s.organizacion_id
    from public.usuarios u
    join public.sucursales s on s.id = u.sucursal_id
    where u.id = p_jefe
  ),
  abajo (id) as (
    select u.id
    from public.usuarios u
    join public.sucursales s on s.id = u.sucursal_id
    join org_jefe o on o.organizacion_id = s.organizacion_id
    where u.jefe_id = p_jefe
  )
  select a.id
  from abajo a
  where exists (
    select 1
    from privado.usuario_actual() yo
    join public.sucursales mia on mia.id = yo.sucursal_id
    join org_jefe o on o.organizacion_id = mia.organizacion_id
  );
$$;`,
    comprobar: `select position('join abajo' in ${definicion("privado.subordinados(uuid)")}) = 0 as ok`,
  },
  {
    id: "9",
    nombre: "9. Política de usuarios sin 'where yo.rol = GERENTE' en subordinados",
    sql: politicaUsuarios("select privado.subordinados(yo.id) from privado.usuario_actual() yo"),
    comprobar: `select position('GERENTE' in qual) = 0 as ok from pg_policies
                where schemaname = 'public' and tablename = 'usuarios' and policyname = 'usuarios: leer según rol y cadena de mando'`,
  },
  {
    id: "10",
    nombre: "10. Lectura de prospectos con using (true)",
    sql: `alter policy ${PROSPECTOS_LEER} on public.prospectos using (true);`,
    comprobar: `select qual = 'true' as ok ${politicaDeProspectos("prospectos: leer según rol y cadena de mando")}`,
  },
  {
    id: "11",
    nombre: "11. Lectura de prospectos sin la rama de subordinados (gerentes)",
    sql: politicaProspectos([RAMA_DUENO, RAMA_DIRECTOR]),
    comprobar: `select position('subordinados' in qual) = 0 as ok ${politicaDeProspectos("prospectos: leer según rol y cadena de mando")}`,
  },
  {
    id: "12",
    nombre: "12. Lectura de prospectos: rama de director sin el filtro de rol",
    sql: politicaProspectos([RAMA_DUENO, RAMA_GERENTE, "ejecutivo_id in (select privado.usuarios_de_mi_organizacion())"]),
    comprobar: `select position('DIRECTOR_REGIONAL' in qual) = 0 as ok ${politicaDeProspectos("prospectos: leer según rol y cadena de mando")}`,
  },
  {
    id: "13",
    nombre: "13. usuarios_de_mi_organizacion() sin el corte por organización",
    sql: `
create or replace function privado.usuarios_de_mi_organizacion()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select u.id
  from privado.usuario_actual() yo
  cross join public.usuarios u;
$$;`,
    comprobar: `select position('mia.organizacion_id' in ${definicion("privado.usuarios_de_mi_organizacion()")}) = 0 as ok`,
  },
  {
    id: "14",
    nombre: "14. Insertar prospectos a nombre de otro (grant insert (ejecutivo_id) + with check (true))",
    sql: [
      `grant insert (ejecutivo_id) on public.prospectos to authenticated`,
      `alter policy ${PROSPECTOS_CREAR} on public.prospectos with check (true)`,
    ],
    comprobar: `select has_column_privilege('authenticated', 'public.prospectos', 'ejecutivo_id', 'INSERT')
                   and (select with_check = 'true' ${politicaDeProspectos("prospectos: crear los propios")}) as ok`,
  },
  {
    id: "15",
    nombre: "15. Editar prospectos con using (true) with check (true)",
    sql: `alter policy ${PROSPECTOS_EDITAR} on public.prospectos using (true) with check (true);`,
    comprobar: `select qual = 'true' and with_check = 'true' as ok ${politicaDeProspectos("prospectos: editar los propios")}`,
  },
  {
    id: "16",
    nombre: "16. Reasignar prospectos (sin trigger prospectos_impedir_reasignar + grant update (ejecutivo_id))",
    sql: [
      `drop trigger prospectos_impedir_reasignar on public.prospectos`,
      `grant update (ejecutivo_id) on public.prospectos to authenticated`,
    ],
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'prospectos_impedir_reasignar')
                   and has_column_privilege('authenticated', 'public.prospectos', 'ejecutivo_id', 'UPDATE') as ok`,
  },
  {
    id: "17",
    nombre: "17. Borrar prospectos (grant delete + política for delete using (true))",
    sql: [
      `grant delete on public.prospectos to authenticated`,
      `create policy "mutacion: borrar prospectos" on public.prospectos
         for delete to authenticated using (true)`,
    ],
    comprobar: `select has_table_privilege('authenticated', 'public.prospectos', 'DELETE')
                   and exists (select 1 ${politicaDeProspectos("mutacion: borrar prospectos")}) as ok`,
  },
  {
    id: "18",
    nombre: "18. parece_dato_sensible() devuelve siempre null",
    sql: `
create or replace function privado.parece_dato_sensible(p_texto text)
returns text
language sql immutable set search_path = ''
as $$
  select null::text;
$$;`,
    comprobar: `select position('CLABE' in ${definicion("privado.parece_dato_sensible(text)")}) = 0 as ok`,
  },
  {
    id: "19",
    nombre: "19. Lectura de biblioteca sin el filtro de organización",
    sql: `alter policy ${BIBLIOTECA_LEER} on public.biblioteca using (archivado_en is null or ${RAMA_DIRECTOR_O_GERENTE});`,
    comprobar: `select position('organizacion_actual_id' in qual) = 0 as ok ${politicaDeBiblioteca("biblioteca: leer los de mi organización")}`,
  },
  {
    id: "20",
    nombre: "20. Insertar en biblioteca sin comprobar el rol",
    sql: `alter policy ${BIBLIOTECA_CREAR} on public.biblioteca
            with check (
              subido_por = (select privado.usuario_actual_id())
              and organizacion_id = (select privado.organizacion_actual_id())
            );`,
    comprobar: `select position('GERENTE' in with_check) = 0 as ok ${politicaDeBiblioteca("biblioteca: crear Director y Gerente")}`,
  },
  {
    id: "21",
    nombre: "21. Borrar en biblioteca (grant delete + política for delete using (true))",
    sql: [
      `grant delete on public.biblioteca to authenticated`,
      `create policy "mutacion: borrar biblioteca" on public.biblioteca
         for delete to authenticated using (true)`,
    ],
    comprobar: `select has_table_privilege('authenticated', 'public.biblioteca', 'DELETE')
                   and exists (select 1 ${politicaDeBiblioteca("mutacion: borrar biblioteca")}) as ok`,
  },
  {
    id: "22",
    nombre: "22. Lectura de carpetas sin el filtro de organización",
    sql: `alter policy ${CARPETAS_LEER} on public.biblioteca_carpetas using (archivado_en is null or ${RAMA_DIRECTOR_O_GERENTE});`,
    comprobar: `select position('organizacion_actual_id' in qual) = 0 as ok ${politicaDeCarpetas("biblioteca_carpetas: leer las de mi organización")}`,
  },
  {
    id: "23",
    nombre: "23. Crear carpeta sin comprobar el rol",
    sql: `alter policy ${CARPETAS_CREAR} on public.biblioteca_carpetas
            with check (
              creado_por = (select privado.usuario_actual_id())
              and organizacion_id = (select privado.organizacion_actual_id())
            );`,
    comprobar: `select position('GERENTE' in with_check) = 0 as ok ${politicaDeCarpetas("biblioteca_carpetas: crear Director y Gerente")}`,
  },
  {
    id: "24",
    nombre: "24. Llave de biblioteca a carpetas sin la categoría (carpeta_id, organizacion_id)",
    sql: [
      `alter table public.biblioteca drop constraint biblioteca_carpeta_misma_seccion_y_organizacion`,
      `alter table public.biblioteca_carpetas add constraint mutacion_carpetas_id_organizacion_unico unique (id, organizacion_id)`,
      `alter table public.biblioteca add constraint mutacion_carpeta_sin_categoria
         foreign key (carpeta_id, organizacion_id)
         references public.biblioteca_carpetas (id, organizacion_id) on delete restrict`,
    ],
    comprobar: `select ${COLUMNAS_LLAVE_CARPETA} = array['carpeta_id', 'organizacion_id'] as ok`,
  },
  // Segundo factor (migración mfa_aal2, E14). No estaban en la corrida de E14.
  {
    id: "25",
    nombre: "25. prospectos sin la política restrictiva de aal2",
    sql: `drop policy ${politicaAal2("prospectos")} on public.prospectos`,
    comprobar: `select not exists (select 1 ${politicaDeProspectos("prospectos: exigir segundo factor (aal2)")}) as ok`,
  },
  {
    id: "26",
    nombre: "26. storage.objects sin la política restrictiva de aal2",
    sql: `drop policy ${politicaAal2("almacenamiento")} on storage.objects`,
    comprobar: `select not exists (select 1 ${politicaDelBucket("almacenamiento: exigir segundo factor (aal2)")}) as ok`,
  },
  // Cuentas y Red de externos (migración cuentas_red, R3 del plan paso 71).
  {
    id: "27",
    nombre: "27. validar_cadena_de_mando sin security definer",
    sql: `alter function public.validar_cadena_de_mando() security invoker`,
    comprobar: `select not prosecdef as ok from pg_proc where oid = 'public.validar_cadena_de_mando()'::regprocedure`,
  },
  {
    id: "28",
    nombre: "28. Sin el índice único de autorizaciones por solicitud y persona",
    sql: `drop index public.autorizaciones_alta_director_persona_unica`,
    comprobar: `select to_regclass('public.autorizaciones_alta_director_persona_unica') is null as ok`,
  },
  {
    id: "29",
    nombre: "29. Un Gerente o un Director puede pasar a externo",
    sql: reemplazarEnFuncion("privado.validar_cambio_de_rol()", "old.rol not in ('EJECUTIVO', 'EXTERNO')", "false"),
    comprobar: `select position('not in (''EJECUTIVO''' in ${definicion("privado.validar_cambio_de_rol()")}) = 0 as ok`,
  },
  {
    id: "30",
    nombre: "30. Un externo puede volver a interno",
    sql: reemplazarEnFuncion("privado.validar_cambio_de_rol()", "old.rol = 'EXTERNO' and new.rol <> 'EXTERNO'", "false"),
    comprobar: `select position('old.rol = ''EXTERNO''' in ${definicion("privado.validar_cambio_de_rol()")}) = 0 as ok`,
  },
  {
    id: "31",
    nombre: "31. Un externo puede ser jefe de un interno",
    sql: reemplazarEnFuncion("privado.validar_red_externos()", "and u.rol <> 'EXTERNO'", "and false"),
    comprobar: `select position('u.rol <> ''EXTERNO''' in ${definicion("privado.validar_red_externos()")}) = 0 as ok`,
  },
  {
    id: "32",
    nombre: "32. La red de externos sin el límite de un solo nivel",
    sql: reemplazarEnFuncion("privado.validar_red_externos()", "and k.rol = 'EXTERNO'", "and false"),
    comprobar: `select position('k.rol = ''EXTERNO''' in ${definicion("privado.validar_red_externos()")}) = 0 as ok`,
  },
  {
    id: "33",
    nombre: "33. Sin el trigger del historial de usuarios",
    sql: `drop trigger usuarios_historial on public.usuarios`,
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'usuarios_historial') as ok`,
  },
  {
    id: "34",
    nombre: "34. Historial sin el chequeo de periodos encimados",
    sql: reemplazarEnFuncion("privado.proteger_historial()", "where h.usuario_id = new.usuario_id", "where false and h.usuario_id = new.usuario_id"),
    comprobar: `select position('where false and' in ${definicion("privado.proteger_historial()")}) > 0 as ok`,
  },
  {
    id: "35",
    nombre: "35. Bitácora editable (sin el trigger que lo impide)",
    sql: `drop trigger bitacora_cuentas_impedir_editar on public.bitacora_cuentas`,
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'bitacora_cuentas_impedir_editar') as ok`,
  },
  {
    id: "36",
    nombre: "36. authenticated lee la bitácora",
    sql: `grant select on public.bitacora_cuentas to authenticated`,
    comprobar: `select has_table_privilege('authenticated', 'public.bitacora_cuentas', 'SELECT') as ok`,
  },
  {
    id: "37",
    nombre: "37. usuarios_historial sin la política restrictiva de aal2",
    sql: `drop policy ${politicaAal2("usuarios_historial")} on public.usuarios_historial`,
    comprobar: `select not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'usuarios_historial') as ok`,
  },
  {
    id: "38",
    nombre: "38. La firma de Sistemas sin exigir la bandera",
    sql: reemplazarEnFuncion("privado.validar_autorizacion_alta_director()", "u.sistemas and u.activo", "true"),
    comprobar: `select position('u.sistemas' in ${definicion("privado.validar_autorizacion_alta_director()")}) = 0 as ok`,
  },
  // Escritura de cuentas (migración cuentas_escritura, R4 del plan paso 71).
  {
    id: "39",
    nombre: "39. Las funciones de cuentas sin revisar aal2",
    sql: reemplazarEnFuncion("privado.exigir_sesion_aal2()", "if (select auth.jwt() ->> 'aal') is distinct from 'aal2' then", "if false then"),
    comprobar: `select position('is distinct from ''aal2''' in ${definicion("privado.exigir_sesion_aal2()")}) = 0 as ok`,
  },
  {
    id: "40",
    nombre: "40. Cualquiera administra cuentas (sin exigir Director o bandera Sistemas)",
    sql: reemplazarEnFuncion("privado.exigir_administrador()", "yo.rol <> 'DIRECTOR_REGIONAL' and not yo.sistemas", "false"),
    comprobar: `select position('not yo.sistemas' in ${definicion("privado.exigir_administrador()")}) = 0 as ok`,
  },
  {
    id: "41",
    nombre: "41. Un Director administra cuentas de cualquier organización (sin alcance)",
    sql: reemplazarEnFuncion("privado.exigir_alcance_sucursal(public.usuarios, uuid)", "if yo.sistemas or p_sucursal is null then", "if true then"),
    comprobar: `select position('if true then' in ${definicion("privado.exigir_alcance_sucursal(public.usuarios, uuid)")}) > 0 as ok`,
  },
  {
    id: "42",
    nombre: "42. Un interno con cualquier dominio de correo",
    sql: reemplazarEnFuncion("privado.exigir_dominio_interno(text)", "lower(btrim(p_correo)) not like '%@' || dominio", "false"),
    comprobar: `select position('not like' in ${definicion("privado.exigir_dominio_interno(text)")}) = 0 as ok`,
  },
  {
    id: "43",
    nombre: "43. Quien pidió el alta de un Director también la firma",
    sql: reemplazarEnFuncion("public.autorizar_alta_director(uuid, text)", "if pidio = yo.id then", "if false then"),
    comprobar: `select position('if pidio = yo.id' in ${definicion("public.autorizar_alta_director(uuid, text)")}) = 0 as ok`,
  },
  {
    id: "44",
    nombre: "44. registrar_cuenta sin revisar que la cuenta de acceso ya tenga fila",
    sql: reemplazarEnFuncion(
      "public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)",
      "if exists (select 1 from public.usuarios u where u.auth_id = p_auth_id) then",
      "if false then",
    ),
    comprobar: `select position('u.auth_id = p_auth_id' in ${definicion("public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)")}) = 0 as ok`,
  },
  {
    id: "45",
    nombre: "45. anon puede ejecutar registrar_cuenta",
    sql: `grant execute on function public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid) to anon`,
    comprobar: `select has_function_privilege('anon', 'public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)', 'EXECUTE') as ok`,
  },
  {
    id: "46",
    nombre: "46. authenticated puede actualizar usuarios.sistemas",
    sql: `grant update (sistemas) on public.usuarios to authenticated`,
    comprobar: `select has_column_privilege('authenticated', 'public.usuarios', 'sistemas', 'UPDATE') as ok`,
  },
  {
    id: "47",
    nombre: "47. Un Director cambia a otro Director (sin N1)",
    sql: reemplazarEnFuncion("privado.exigir_director_solo_sistemas(public.usuarios, public.usuarios)", "otro.rol = 'DIRECTOR_REGIONAL' and not yo.sistemas", "false"),
    comprobar: `select position('not yo.sistemas' in ${definicion("privado.exigir_director_solo_sistemas(public.usuarios, public.usuarios)")}) = 0 as ok`,
  },
  {
    id: "48",
    nombre: "48. Un Director desactiva a alguien con la bandera Sistemas (sin H8)",
    sql: reemplazarEnFuncion("privado.cambiar_activo(uuid, boolean)", "otro.sistemas and not yo.sistemas", "false"),
    comprobar: `select position('otro.sistemas' in ${definicion("privado.cambiar_activo(uuid, boolean)")}) = 0 as ok`,
  },
  {
    id: "49",
    nombre: "49. Alguien se desactiva a sí mismo",
    sql: reemplazarEnFuncion("privado.cambiar_activo(uuid, boolean)", "if otro.id = yo.id then", "if false then"),
    comprobar: `select position('otro.id = yo.id' in ${definicion("privado.cambiar_activo(uuid, boolean)")}) = 0 as ok`,
  },
  {
    id: "50",
    nombre: "50. Un externo se queda sin patrocinador (sin N4 en cambiar_patrocinador)",
    sql: reemplazarEnFuncion("public.cambiar_patrocinador(uuid, uuid)", "otro.rol = 'EXTERNO' and p_jefe is null", "false"),
    comprobar: `select position('p_jefe is null' in ${definicion("public.cambiar_patrocinador(uuid, uuid)")}) = 0 as ok`,
  },
  {
    id: "51",
    nombre: "51. Alta o ascenso de Director con una solicitud solo pendiente",
    sql: reemplazarEnFuncion(
      "privado.validar_alta(public.usuarios, text, public.rol_usuario, uuid, uuid, uuid, uuid)",
      "and s.estado = 'AUTORIZADA'",
      "and s.estado in ('AUTORIZADA', 'PENDIENTE')",
    ),
    comprobar: `select position('''PENDIENTE''' in ${definicion("privado.validar_alta(public.usuarios, text, public.rol_usuario, uuid, uuid, uuid, uuid)")}) > 0 as ok`,
  },
  {
    id: "52",
    nombre: "52. Cualquiera firma como AUTORIZADOR (sin revisar el parámetro)",
    sql: reemplazarEnFuncion("public.autorizar_alta_director(uuid, text)", "if autorizador <> yo.id::text then", "if false then"),
    comprobar: `select position('autorizador <> yo.id' in ${definicion("public.autorizar_alta_director(uuid, text)")}) = 0 as ok`,
  },
  {
    id: "53",
    nombre: "53. Un parámetro de cuentas se puede editar",
    sql: reemplazarEnFuncion("privado.proteger_parametros_cuentas()", "if tg_op = 'UPDATE' then", "if false then"),
    comprobar: `select position('tg_op = ''UPDATE''' in ${definicion("privado.proteger_parametros_cuentas()")}) = 0 as ok`,
  },
  {
    id: "54",
    nombre: "54. registrar_cuenta acepta una cuenta de acceso que no fue invitada",
    sql: reemplazarEnFuncion(
      "public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)",
      "or cuenta.invited_at is null",
      "or false",
    ),
    comprobar: `select position('invited_at is null' in ${definicion("public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)")}) = 0 as ok`,
  },
  // Lectura de cuentas por la bandera Sistemas (migración cuentas_lectura_sistemas, R6a).
  {
    id: "55",
    nombre: "55. La política de usuarios sin la rama de la bandera Sistemas (Sistemas no lee todas las cuentas)",
    sql: `alter policy ${POLITICA_USUARIOS} on public.usuarios
            using (
              id in (select yo.id from privado.usuario_actual() yo)
              or id in (
                select privado.subordinados(yo.id) from privado.usuario_actual() yo where yo.rol = 'GERENTE'
              )
              or (
                exists (select 1 from privado.usuario_actual() yo where yo.rol = 'DIRECTOR_REGIONAL')
                and privado.sucursal_visible(sucursal_id)
              )
            );`,
    // La rama se reconoce por la referencia 'yo.sistemas' en su WHERE; la columna
    // 'sistemas' sola aparece en la lista de columnas de usuario_actual() de cada rama.
    comprobar: `select position('yo.sistemas' in qual) = 0 as ok from pg_policies
                where schemaname = 'public' and tablename = 'usuarios' and policyname = 'usuarios: leer según rol y cadena de mando'`,
  },
  // Selector de sucursales del alta por la bandera Sistemas (R6b, sub-paso 1).
  // Se reemplaza la función entera por una sin la rama Sistemas, en vez de un
  // fragmento, porque pg_get_functiondef reimprime el cuerpo de una función SQL.
  {
    id: "56",
    nombre: "56. sucursales_para_alta sin la rama Sistemas (Sistemas no ve sucursales de otras organizaciones)",
    sql: `create or replace function public.sucursales_para_alta()
            returns table (id uuid, nombre text, organizacion_id uuid)
            language sql stable security definer set search_path = ''
            as $cuerpo$
              select s.id, s.nombre, s.organizacion_id
              from privado.exigir_administrador() yo
              join public.sucursales mia on mia.id = yo.sucursal_id
              cross join public.sucursales s
              where s.organizacion_id = mia.organizacion_id
              order by s.nombre;
            $cuerpo$;`,
    comprobar: `select position('yo.sistemas' in ${definicion("public.sucursales_para_alta()")}) = 0 as ok`,
  },
  {
    id: "M1",
    detectan: ["vista de equipo: quién más ve el plan (rebanada 6) S1:", "vista de equipo: quién más ve el plan (rebanada 6) S2:"],
    nombre: "M-1. plan_versiones: la rama del director también abre la lectura al EXTERNO de la organización",
    sql: politicaVersiones("plan_versiones", PLAN_LEER, { director: RAMA_DIRECTOR_CON_EXTERNO }),
    comprobar: `select position('EXTERNO' in qual) > 0 as ok ${politicaDeVersiones("plan_versiones", PLAN_LEER)}`,
  },
  {
    id: "M2",
    detectan: ["vista de equipo: quién más ve la proyección (rebanada 6) S1:", "vista de equipo: quién más ve la proyección (rebanada 6) S2:"],
    nombre: "M-2. proyeccion_versiones: la rama del director también abre la lectura al EXTERNO de la organización",
    sql: politicaVersiones("proyeccion_versiones", PROYECCION_LEER, { director: RAMA_DIRECTOR_CON_EXTERNO }),
    comprobar: `select position('EXTERNO' in qual) > 0 as ok ${politicaDeVersiones("proyeccion_versiones", PROYECCION_LEER)}`,
  },
  {
    id: "M3",
    detectan: ["vista de equipo: quién más ve el plan (rebanada 6) S4:"],
    // Como la mutación 2: subordinados() vuelve a exigir usuario_actual(), así
    // que quitar el filtro solo en la rama del gerente no cambiaría nada (§14, P3).
    nombre: "M-3. privado.usuario_actual() sin 'and u.activo' (el gerente inactivo vuelve a ver a su equipo)",
    sql: `
create or replace function privado.usuario_actual()
returns setof public.usuarios
language sql stable security definer set search_path = '' rows 1
as $$
  select u.* from public.usuarios u where u.auth_id = (select auth.uid());
$$;`,
    comprobar: `select position('u.activo' in ${definicion("privado.usuario_actual()")}) = 0 as ok`,
  },
  {
    id: "M4",
    detectan: ["vista de equipo: quién más ve el plan (rebanada 6) S5:"],
    nombre: "M-4. plan_versiones: la rama del gerente usa «los usuarios de mi sucursal» en vez de la cadena de mando",
    sql: politicaVersiones("plan_versiones", PLAN_LEER, {
      gerente: `ejecutivo_id in (
      select u.id from public.usuarios u join privado.usuario_actual() yo on u.sucursal_id = yo.sucursal_id where yo.rol = 'GERENTE'
    )`,
    }),
    comprobar: `select position('subordinados' in qual) = 0 as ok ${politicaDeVersiones("plan_versiones", PLAN_LEER)}`,
  },
  {
    id: "M5",
    detectan: ["solo el ejecutivo envía su plan; el externo no tiene plan (A1, A2) A1: un gerente no envía su propio plan"],
    // Decisión 4 de Fernando del 15/12/2026: la regla de envío de A1
    // (20261215120000_solo_ejecutivos_envian.sql). Es enviar_plan vigente sin
    // la revisión de rol; todo lo demás, igual.
    nombre: "M-5. public.enviar_plan sin la revisión de rol (un gerente vuelve a enviar su propio plan)",
    sql: `
create or replace function public.enviar_plan(p_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_yo uuid := privado.usuario_actual_id();
  v_version public.plan_versiones%rowtype;
begin
  if coalesce((select auth.jwt()->>'aal'), '') <> 'aal2' or v_yo is null then
    raise exception 'Para enviar el plan hace falta una sesión con segundo factor.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_version
  from public.plan_versiones
  where id = p_version
  for update;

  -- No distingue «no existe» de «no es tuya»: no revela versiones ajenas.
  if not found or v_version.ejecutivo_id <> v_yo then
    raise exception 'Solo el dueño puede enviar su plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_version.estado <> 'borrador' then
    raise exception 'plan_version_enviada: esta versión ya se envió y no se puede cambiar.'
      using errcode = 'check_violation',
            hint = 'Crea la versión siguiente de la misma semana.';
  end if;

  if v_version.semana <> privado.semana_del_plan() then
    raise exception 'plan_semana_fuera_del_plan: solo se envía el plan de la semana del plan.'
      using errcode = 'check_violation';
  end if;

  -- Al menos un bloque (lo pide la regla de la pregunta 4 del plan de la rebanada 3).
  if not exists (select 1 from public.plan_bloques b where b.version_id = p_version) then
    raise exception 'plan_sin_bloques: el plan no tiene ningún bloque; llena al menos un bloque antes de enviarlo.'
      using errcode = 'check_violation';
  end if;

  update public.plan_versiones
  set estado = 'enviada'
  where id = p_version;
end;
$$;`,
    comprobar: `select position('Solo un ejecutivo' in ${definicion("public.enviar_plan(uuid)")}) = 0 as ok`,
  },
];

// Cartera propia (rebanada 7, tramo 6; §2.3 de C:\dev\informes\cartera_propia_tramo6_plan.md).
// Las pruebas que detectan cada mutación están en tests/rls/cartera_propia.rls.test.ts
// (`detectan`: describe + código R-n). C-15 a C-17 (lectura de inversiones e
// historial y su aal2) esperan R-25 y R-26, con aprobación aparte.
const CARTERA_DUENOS = "dueños: el ejecutivo y el externo leen y escriben solo sus clientes";
const CARTERA_HISTORIAL = "historial: ningún cliente cambia de ejecutivo por escritura directa";
const CARTERA_BORRAR = "nadie borra: eliminar es archivar, y solo lo hace el dueño";
const CARTERA_DATOS = "datos del cliente: folio, teléfono y guardia de datos sensibles";
const CARTERA_INVERSIONES = "inversiones: monto, dueño del cliente y archivo";
const CARTERA_SESION = "sesión y estado de la cuenta";
const CARTERA_SUPERIORES_LEEN = "gerente y director: leen los clientes de su cadena de mando (jefe_id)";
const CARTERA_SUPERIORES_NO_ESCRIBEN = "gerente y director: no crean, no editan ni eliminan clientes";

const CARTERA_LEER_FUNCION = "privado.puede_leer_cartera_de(uuid)";
const CARTERA_ESCRIBIR_FUNCION = "privado.puede_escribir_cartera()";
const CLIENTES_CREAR = "cartera_clientes: crear los propios";
const CLIENTES_EDITAR = "cartera_clientes: editar los propios";
const INVERSIONES_CREAR = "cartera_inversiones: crear en los clientes propios activos";
const politicaDeCartera = (tabla, nombre) =>
  `from pg_policies where schemaname = 'public' and tablename = '${tabla}' and policyname = '${nombre}'`;
const DUENO_CARTERA = "ejecutivo_id = (select privado.usuario_actual_id())";
/** Política de alta de inversiones con las condiciones dadas sobre el cliente. */
const politicaInversionesCrear = (condiciones) => [
  `drop policy "${INVERSIONES_CREAR}" on public.cartera_inversiones`,
  `create policy "${INVERSIONES_CREAR}" on public.cartera_inversiones
     for insert to authenticated
     with check (
       (select privado.puede_escribir_cartera())
       and exists (select 1 from public.cartera_clientes c where c.id = cliente_id ${condiciones})
     )`,
];

const MUTACIONES_CARTERA = [
  {
    id: "C1",
    detectan: [`${CARTERA_DUENOS} R-3:`, `${CARTERA_SUPERIORES_LEEN} R-19:`],
    nombre: "C-1. puede_leer_cartera_de: cualquiera lee la cartera de toda su organización (sin dueño ni cadena)",
    sql: reemplazarEnFuncion(
      CARTERA_LEER_FUNCION,
      "where (yo.id = p_ejecutivo and yo.rol in ('EJECUTIVO', 'EXTERNO'))",
      "where (p_ejecutivo in (select privado.usuarios_de_mi_organizacion()))",
    ),
    comprobar: `select position('usuarios_de_mi_organizacion' in ${definicion(CARTERA_LEER_FUNCION)}) > 0
                   and position('yo.id = p_ejecutivo' in ${definicion(CARTERA_LEER_FUNCION)}) = 0 as ok`,
  },
  {
    id: "C2",
    detectan: [`${CARTERA_SUPERIORES_LEEN} R-20:`],
    nombre: "C-2. puede_leer_cartera_de: el director lee toda su organización, no solo su cadena",
    sql: reemplazarEnFuncion(
      CARTERA_LEER_FUNCION,
      "and p_ejecutivo in (select privado.subordinados(yo.id)))",
      "and (p_ejecutivo in (select privado.subordinados(yo.id)) or (yo.rol = 'DIRECTOR_REGIONAL' and p_ejecutivo in (select privado.usuarios_de_mi_organizacion()))))",
    ),
    comprobar: `select position('usuarios_de_mi_organizacion' in ${definicion(CARTERA_LEER_FUNCION)}) > 0
                   and position('yo.id = p_ejecutivo' in ${definicion(CARTERA_LEER_FUNCION)}) > 0 as ok`,
  },
  {
    id: "C3",
    detectan: [`${CARTERA_DUENOS} R-4:`],
    nombre: "C-3. puede_leer_cartera_de: la rama de superior también se abre al EXTERNO (lee su red)",
    sql: reemplazarEnFuncion(CARTERA_LEER_FUNCION, "or (yo.rol in ('GERENTE', 'DIRECTOR_REGIONAL')", "or (yo.rol in ('GERENTE', 'DIRECTOR_REGIONAL', 'EXTERNO')"),
    comprobar: `select position('''DIRECTOR_REGIONAL'', ''EXTERNO''' in ${definicion(CARTERA_LEER_FUNCION)}) > 0 as ok`,
  },
  {
    id: "C4",
    detectan: [`${CARTERA_DUENOS} R-6:`],
    nombre: "C-4. cartera_clientes: crear sin exigir que el cliente sea propio",
    sql: [
      `drop policy "${CLIENTES_CREAR}" on public.cartera_clientes`,
      `create policy "${CLIENTES_CREAR}" on public.cartera_clientes
         for insert to authenticated
         with check ((select privado.puede_escribir_cartera()))`,
    ],
    comprobar: `select position('usuario_actual_id' in with_check) = 0 as ok ${politicaDeCartera("cartera_clientes", CLIENTES_CREAR)}`,
  },
  {
    id: "C5",
    detectan: [`${CARTERA_DUENOS} R-8:`, `${CARTERA_SUPERIORES_NO_ESCRIBEN} R-21:`],
    nombre: "C-5. cartera_clientes: editar sin la condición de dueño",
    sql: [
      `drop policy "${CLIENTES_EDITAR}" on public.cartera_clientes`,
      `create policy "${CLIENTES_EDITAR}" on public.cartera_clientes
         for update to authenticated
         using ((select privado.puede_escribir_cartera()))
         with check ((select privado.puede_escribir_cartera()))`,
    ],
    comprobar: `select position('usuario_actual_id' in qual) = 0 and position('usuario_actual_id' in with_check) = 0 as ok
                ${politicaDeCartera("cartera_clientes", CLIENTES_EDITAR)}`,
  },
  {
    id: "C6",
    detectan: [`${CARTERA_SUPERIORES_NO_ESCRIBEN} R-22:`],
    nombre: "C-6. puede_escribir_cartera: también GERENTE y DIRECTOR_REGIONAL tienen cartera propia",
    sql: reemplazarEnFuncion(CARTERA_ESCRIBIR_FUNCION, "where yo.rol in ('EJECUTIVO', 'EXTERNO')", "where yo.rol in ('EJECUTIVO', 'EXTERNO', 'GERENTE', 'DIRECTOR_REGIONAL')"),
    comprobar: `select position('GERENTE' in ${definicion(CARTERA_ESCRIBIR_FUNCION)}) > 0 as ok`,
  },
  {
    id: "C7",
    detectan: [`${CARTERA_INVERSIONES} R-15:`],
    nombre: "C-7. cartera_inversiones: crear sin exigir que el cliente esté activo",
    sql: politicaInversionesCrear(`and c.${DUENO_CARTERA}`),
    comprobar: `select position('archivado_en' in with_check) = 0 and position('usuario_actual_id' in with_check) > 0 as ok
                ${politicaDeCartera("cartera_inversiones", INVERSIONES_CREAR)}`,
  },
  {
    id: "C8",
    detectan: [`${CARTERA_INVERSIONES} R-13:`],
    nombre: "C-8. cartera_inversiones: crear sin exigir que el cliente sea propio",
    sql: politicaInversionesCrear("and c.archivado_en is null"),
    comprobar: `select position('usuario_actual_id' in with_check) = 0 and position('archivado_en' in with_check) > 0 as ok
                ${politicaDeCartera("cartera_inversiones", INVERSIONES_CREAR)}`,
  },
  {
    id: "C9",
    detectan: [`${CARTERA_HISTORIAL} R-7:`],
    nombre: "C-9. Reasignar clientes (sin trigger cartera_clientes_impedir_reasignar + grant update (ejecutivo_id))",
    sql: [
      `drop trigger cartera_clientes_impedir_reasignar on public.cartera_clientes`,
      `grant update (ejecutivo_id) on public.cartera_clientes to authenticated`,
    ],
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'cartera_clientes_impedir_reasignar')
                   and has_column_privilege('authenticated', 'public.cartera_clientes', 'ejecutivo_id', 'UPDATE') as ok`,
  },
  {
    id: "C10",
    detectan: [`${CARTERA_INVERSIONES} R-14:`],
    nombre: "C-10. Mover inversiones (sin trigger cartera_inversiones_impedir_mover + grant update (cliente_id))",
    sql: [
      `drop trigger cartera_inversiones_impedir_mover on public.cartera_inversiones`,
      `grant update (cliente_id) on public.cartera_inversiones to authenticated`,
    ],
    comprobar: `select not exists (select 1 from pg_trigger where tgname = 'cartera_inversiones_impedir_mover')
                   and has_column_privilege('authenticated', 'public.cartera_inversiones', 'cliente_id', 'UPDATE') as ok`,
  },
  {
    id: "C11",
    detectan: [`${CARTERA_BORRAR} R-9:`],
    nombre: "C-11. Borrar clientes e inversiones (grant delete + política for delete using (true))",
    sql: [
      `grant delete on public.cartera_clientes, public.cartera_inversiones to authenticated`,
      `create policy "mutacion: borrar clientes" on public.cartera_clientes for delete to authenticated using (true)`,
      `create policy "mutacion: borrar inversiones" on public.cartera_inversiones for delete to authenticated using (true)`,
    ],
    comprobar: `select has_table_privilege('authenticated', 'public.cartera_inversiones', 'DELETE')
                   and exists (select 1 ${politicaDeCartera("cartera_inversiones", "mutacion: borrar inversiones")}) as ok`,
  },
  {
    id: "C12",
    detectan: [`${CARTERA_DATOS} R-10:`],
    nombre: "C-12. cartera_clientes sin la restricción cartera_clientes_sin_dato_sensible",
    sql: `alter table public.cartera_clientes drop constraint cartera_clientes_sin_dato_sensible`,
    comprobar: `select not exists (select 1 from pg_constraint where conname = 'cartera_clientes_sin_dato_sensible') as ok`,
  },
  {
    id: "C13",
    detectan: [`${CARTERA_SESION} R-16:`],
    nombre: "C-13. cartera_clientes sin la política restrictiva de aal2",
    sql: `drop policy ${politicaAal2("cartera_clientes")} on public.cartera_clientes`,
    comprobar: `select not exists (select 1 ${politicaDeCartera("cartera_clientes", "cartera_clientes: exigir segundo factor (aal2)")}) as ok`,
  },
  {
    // Como la mutación 2 y M-3, vista desde la cartera: el usuario inactivo
    // vuelve a tener fila y lee y escribe sus clientes.
    id: "C14",
    detectan: [`${CARTERA_SESION} R-17:`],
    nombre: "C-14. privado.usuario_actual() sin 'and u.activo' (el inactivo vuelve a leer y escribir su cartera)",
    sql: `
create or replace function privado.usuario_actual()
returns setof public.usuarios
language sql stable security definer set search_path = '' rows 1
as $$
  select u.* from public.usuarios u where u.auth_id = (select auth.uid());
$$;`,
    comprobar: `select position('u.activo' in ${definicion("privado.usuario_actual()")}) = 0 as ok`,
  },
];
MUTACIONES.push(...MUTACIONES_CARTERA);

// Tablas de plan y proyección (rebanadas 1 a 4), para las cuentas de políticas.
const TABLAS_SEMANA = "'plan_versiones', 'plan_bloques', 'proyeccion_versiones', 'proyeccion_filas'";

// Tablas de la cartera propia (rebanada 7), para las cuentas de políticas.
const TABLAS_CARTERA = "'cartera_clientes', 'cartera_inversiones', 'cartera_historial_ejecutivo'";

// Tablas de versiones de la biblioteca (20261221120000_biblioteca_versiones.sql), para las cuentas de políticas.
const TABLAS_BIBLIOTECA_VERSIONES = "'biblioteca_versiones', 'bitacora_biblioteca'";

// Estado normal esperado después de db:reset. Al día con las 27 migraciones de
// la rama hasta 20261222120000 (rebanada 6, T4, P1 del §14 del plan; rebanada 7,
// tramo 6: cartera propia; Biblioteca: versiones, vigencias y visibilidad;
// decisión h: conversión, folio por organización y cliente_tiene_origen).
const COMPROBACIONES_FINALES = [
  {
    nombre: "34 políticas permisivas en public: 1 de lectura en cada tabla de organización; 3 en prospectos, biblioteca y biblioteca_carpetas (leer, crear, editar o archivar); 2 en plan_versiones y proyeccion_versiones (leer y crear); 4 en plan_bloques y proyeccion_filas (leer, crear, editar y borrar); 3 en cartera_clientes y cartera_inversiones (leer, crear, editar), 1 en cartera_historial_ejecutivo (leer); 2 en biblioteca_versiones (leer y subir) y 1 en bitacora_biblioteca (leer)",
    sql: `select count(*) = 34
                 and count(*) filter (where tablename not in ('prospectos', 'biblioteca', 'biblioteca_carpetas', ${TABLAS_SEMANA}, ${TABLAS_CARTERA}, ${TABLAS_BIBLIOTECA_VERSIONES}) and cmd = 'SELECT') = 3
                 and count(distinct tablename) filter (where tablename not in ('prospectos', 'biblioteca', 'biblioteca_carpetas', ${TABLAS_SEMANA}, ${TABLAS_CARTERA}, ${TABLAS_BIBLIOTECA_VERSIONES})) = 3
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'cartera_clientes')
                     = array['INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'cartera_inversiones')
                     = array['INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'cartera_historial_ejecutivo')
                     = array['SELECT']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'plan_versiones')
                     = array['INSERT', 'SELECT']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'plan_bloques')
                     = array['DELETE', 'INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'proyeccion_versiones')
                     = array['INSERT', 'SELECT']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'proyeccion_filas')
                     = array['DELETE', 'INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'prospectos')
                     = array['INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'biblioteca')
                     = array['INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'biblioteca_carpetas')
                     = array['INSERT', 'SELECT', 'UPDATE']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'biblioteca_versiones')
                     = array['INSERT', 'SELECT']
                 and array_agg(cmd::text order by cmd::text) filter (where tablename = 'bitacora_biblioteca')
                     = array['SELECT']
                 and bool_and(roles = '{authenticated}') filter (where tablename = 'biblioteca_carpetas')
                 and bool_and(permissive = 'PERMISSIVE') as ok
          from pg_policies where schemaname = 'public' and permissive = 'PERMISSIVE'`,
  },
  {
    nombre: "authenticated solo tiene SELECT y anon nada en las tres tablas de organización",
    sql: `select bool_and(has_table_privilege('authenticated', t, 'SELECT'))
                 and not bool_or(has_table_privilege('authenticated', t, 'INSERT')
                              or has_table_privilege('authenticated', t, 'UPDATE')
                              or has_table_privilege('authenticated', t, 'DELETE'))
                 and not bool_or(has_table_privilege('anon', t, 'SELECT')) as ok
          from unnest(array['public.organizaciones', 'public.sucursales', 'public.usuarios']) t`,
  },
  {
    nombre: "prospectos: authenticated lee e inserta y edita solo las columnas permitidas, sin borrar; anon nada",
    sql: `select has_table_privilege('authenticated', 'public.prospectos', 'SELECT')
                 and not has_table_privilege('authenticated', 'public.prospectos', 'INSERT')
                 and not has_table_privilege('authenticated', 'public.prospectos', 'UPDATE')
                 and not has_table_privilege('authenticated', 'public.prospectos', 'DELETE')
                 and array_agg(a.attname::text order by a.attname)
                       filter (where has_column_privilege('authenticated', 'public.prospectos', a.attname, 'INSERT'))
                     = array['comentarios', 'contacto', 'estatus', 'nombre', 'seguimiento']
                 and array_agg(a.attname::text order by a.attname)
                       filter (where has_column_privilege('authenticated', 'public.prospectos', a.attname, 'UPDATE'))
                     = array['archivado_en', 'comentarios', 'contacto', 'estatus', 'nombre', 'seguimiento']
                 and not has_any_column_privilege('anon', 'public.prospectos', 'SELECT, INSERT, UPDATE')
                 and not has_table_privilege('anon', 'public.prospectos', 'DELETE') as ok
          from pg_attribute a
          where a.attrelid = 'public.prospectos'::regclass and a.attnum > 0 and not a.attisdropped`,
  },
  {
    nombre: "biblioteca: authenticated lee, inserta solo las columnas de contenido, carpeta_id y fecha_vencimiento y actualiza solo archivado_en, carpeta_id, fecha_vencimiento y visibilidad, sin borrar; anon nada",
    sql: `select has_table_privilege('authenticated', 'public.biblioteca', 'SELECT')
                 and not has_table_privilege('authenticated', 'public.biblioteca', 'INSERT')
                 and not has_table_privilege('authenticated', 'public.biblioteca', 'UPDATE')
                 and not has_table_privilege('authenticated', 'public.biblioteca', 'DELETE')
                 and array_agg(a.attname::text order by a.attname)
                       filter (where has_column_privilege('authenticated', 'public.biblioteca', a.attname, 'INSERT'))
                     = array['carpeta_id', 'categoria', 'descripcion', 'enlace', 'fecha_vencimiento', 'nombre', 'ruta', 'tamano_bytes', 'tipo', 'tipo_mime']
                 and array_agg(a.attname::text order by a.attname)
                       filter (where has_column_privilege('authenticated', 'public.biblioteca', a.attname, 'UPDATE'))
                     = array['archivado_en', 'carpeta_id', 'fecha_vencimiento', 'visibilidad']
                 and not has_any_column_privilege('anon', 'public.biblioteca', 'SELECT, INSERT, UPDATE')
                 and not has_table_privilege('anon', 'public.biblioteca', 'DELETE')
                 and (select relrowsecurity from pg_class where oid = 'public.biblioteca'::regclass) as ok
          from pg_attribute a
          where a.attrelid = 'public.biblioteca'::regclass and a.attnum > 0 and not a.attisdropped`,
  },
  {
    nombre: "biblioteca_carpetas: authenticated lee, inserta solo categoria y nombre y actualiza solo archivado_en, sin borrar; anon nada",
    sql: `select has_table_privilege('authenticated', 'public.biblioteca_carpetas', 'SELECT')
                 and not has_table_privilege('authenticated', 'public.biblioteca_carpetas', 'INSERT')
                 and not has_table_privilege('authenticated', 'public.biblioteca_carpetas', 'UPDATE')
                 and not has_table_privilege('authenticated', 'public.biblioteca_carpetas', 'DELETE')
                 and array_agg(a.attname::text order by a.attname)
                       filter (where has_column_privilege('authenticated', 'public.biblioteca_carpetas', a.attname, 'INSERT'))
                     = array['categoria', 'nombre']
                 and array_agg(a.attname::text order by a.attname)
                       filter (where has_column_privilege('authenticated', 'public.biblioteca_carpetas', a.attname, 'UPDATE'))
                     = array['archivado_en']
                 and not has_any_column_privilege('anon', 'public.biblioteca_carpetas', 'SELECT, INSERT, UPDATE')
                 and not has_table_privilege('anon', 'public.biblioteca_carpetas', 'DELETE')
                 and (select relrowsecurity from pg_class where oid = 'public.biblioteca_carpetas'::regclass) as ok
          from pg_attribute a
          where a.attrelid = 'public.biblioteca_carpetas'::regclass and a.attnum > 0 and not a.attisdropped`,
  },
  {
    nombre: "la llave de biblioteca a carpetas es compuesta (carpeta_id, categoria, organizacion_id) y el nombre es único entre las activas",
    sql: `select ${COLUMNAS_LLAVE_CARPETA} = array['carpeta_id', 'categoria', 'organizacion_id']
                 and (select count(*) = 1 from pg_constraint
                      where conrelid = 'public.biblioteca'::regclass and contype = 'f'
                        and confrelid = 'public.biblioteca_carpetas'::regclass
                        and conname = 'biblioteca_carpeta_misma_seccion_y_organizacion')
                 and (select array_agg(conname::text order by conname) from pg_constraint
                      where conrelid = 'public.biblioteca_carpetas'::regclass and contype = 'u')
                     = array['biblioteca_carpetas_id_categoria_organizacion_unico']
                 and (select indisunique and position('lower(nombre)' in pg_get_indexdef(indexrelid)) > 0
                             and position('archivado_en IS NULL' in pg_get_expr(indpred, indrelid)) > 0
                      from pg_index where indexrelid = 'public.biblioteca_carpetas_nombre_unico_activas'::regclass) as ok`,
  },
  {
    nombre: "bucket biblioteca privado, 26,214,400 bytes y 12 tipos; storage.objects solo con 2 políticas permisivas (leer y subir)",
    sql: `select (select count(*) = 1 from storage.buckets
                  where id = 'biblioteca' and not public and file_size_limit = 26214400
                    and cardinality(allowed_mime_types) = 12
                    and not ('text/html' = any (allowed_mime_types))
                    and not ('image/svg+xml' = any (allowed_mime_types)))
                 and (select array_agg(policyname::text || ':' || cmd::text order by policyname::text)
                      from pg_policies where schemaname = 'storage' and tablename = 'objects' and permissive = 'PERMISSIVE')
                     = array['biblioteca: leer objetos de mi organización:SELECT',
                             'biblioteca: subir objetos Director y Gerente:INSERT']
                 and (select bool_and(roles = '{authenticated}')
                      from pg_policies where schemaname = 'storage' and tablename = 'objects') as ok`,
  },
  {
    nombre: "21 políticas restrictivas de aal2, una por tabla con RLS en public (20, con las 3 de cartera y las 2 de versiones de biblioteca) y en storage.objects, iguales a las de mfa_aal2",
    sql: `select count(*) = 21
                 and count(distinct schemaname || '.' || tablename) = 21
                 and bool_and(roles = '{authenticated}' and cmd = 'ALL' and with_check is null
                              and (policyname = tablename || ': exigir segundo factor (aal2)'
                                   or policyname = 'almacenamiento: exigir segundo factor (aal2)'))
                 and bool_and(replace(qual, ' ', '') = $q$((SELECT(auth.jwt()->>'aal'::text))='aal2'::text)$q$)
                 and (select count(*) = 20 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity) as ok
          from pg_policies where permissive = 'RESTRICTIVE'`,
  },
  {
    nombre: "tablas de cuentas (historial, bitácora, solicitudes y autorizaciones de Director, parámetros): RLS, sin políticas permisivas y sin permisos para anon ni authenticated",
    sql: `select bool_and(c.relrowsecurity
                          and not has_table_privilege('anon', c.oid, 'select,insert,update,delete')
                          and not has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')
                          and not exists (select 1 from pg_policies p where p.schemaname = 'public'
                                          and p.tablename = c.relname and p.permissive = 'PERMISSIVE'))
                 and count(*) = 5 as ok
          from pg_class c
          where c.oid in ('public.usuarios_historial'::regclass, 'public.bitacora_cuentas'::regclass,
                          'public.solicitudes_alta_director'::regclass, 'public.autorizaciones_alta_director'::regclass,
                          'public.parametros_cuentas'::regclass)`,
  },
  {
    // Excepción documentada (decisión de Fernando, 17/12/2026): crear_cliente_con_inversion
    // es security invoker a propósito (la RLS se aplica al usuario que llama). Pendiente
    // de revisión por quien escribió la migración antes de producción. Las demás, definer.
    nombre: "escritura de cuentas y funciones de public: las 18 funciones de public que no son de trigger (las 10 de cuentas, enviar_plan, enviar_proyeccion, sucursales_para_alta, puede_cancelar_invitacion, puede_reenviar_invitacion, crear_cliente_con_inversion, pasar_prospecto_a_cliente y cliente_tiene_origen) son security definer salvo la excepción crear_cliente_con_inversion (security invoker), con search_path vacío, execute solo para authenticated, y las de cuentas conservan sus reglas originales; authenticated sin escritura directa en usuarios",
    sql: `select count(*) = 18
                 and bool_and(p.prosecdef = (p.proname not in ('crear_cliente_con_inversion'))
                              and p.proconfig = array['search_path=""']
                              and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                              and not has_function_privilege('anon', p.oid, 'EXECUTE'))
                 and position('is distinct from ''aal2''' in ${definicion("privado.exigir_sesion_aal2()")}) > 0
                 and position('yo.rol <> ''DIRECTOR_REGIONAL'' and not yo.sistemas' in ${definicion("privado.exigir_administrador()")}) > 0
                 and position('if yo.sistemas or p_sucursal is null then' in ${definicion("privado.exigir_alcance_sucursal(public.usuarios, uuid)")}) > 0
                 and position('not like' in ${definicion("privado.exigir_dominio_interno(text)")}) > 0
                 and position('otro.rol = ''DIRECTOR_REGIONAL'' and not yo.sistemas' in ${definicion("privado.exigir_director_solo_sistemas(public.usuarios, public.usuarios)")}) > 0
                 and position('otro.sistemas and not yo.sistemas' in ${definicion("privado.cambiar_activo(uuid, boolean)")}) > 0
                 and position('if otro.id = yo.id then' in ${definicion("privado.cambiar_activo(uuid, boolean)")}) > 0
                 and position('and s.estado = ''AUTORIZADA''' in ${definicion("privado.validar_alta(public.usuarios, text, public.rol_usuario, uuid, uuid, uuid, uuid)")}) > 0
                 and position('if tg_op = ''UPDATE'' then' in ${definicion("privado.proteger_parametros_cuentas()")}) > 0
                 and position('if pidio = yo.id then' in ${definicion("public.autorizar_alta_director(uuid, text)")}) > 0
                 and position('if autorizador <> yo.id::text then' in ${definicion("public.autorizar_alta_director(uuid, text)")}) > 0
                 and position('otro.rol = ''EXTERNO'' and p_jefe is null' in ${definicion("public.cambiar_patrocinador(uuid, uuid)")}) > 0
                 and position('u.auth_id = p_auth_id' in ${definicion("public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)")}) > 0
                 and position('or invitado is null' in ${definicion("public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)")}) > 0
                 and not exists (select 1 from information_schema.column_privileges c
                                 where c.grantee = 'authenticated' and c.table_schema = 'public' and c.table_name = 'usuarios'
                                   and c.privilege_type in ('INSERT', 'UPDATE')) as ok
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype`,
  },
  {
    // Enmienda del 17/12/2026 (aprobada por Fernando): count(*) de 12 a 16 con las 4 de trigger
    // de privado de 20261216120000_cartera_propia.sql: impedir_reasignar_cliente_cartera (línea 184),
    // impedir_mover_inversion_cartera (209), historial_alta_cliente_cartera (231) e
    // impedir_editar_historial_cartera (256).
    // Decisión h: de 16 a 19 con las 3 de trigger de privado de
    // 20261221130000_cartera_conversion_folio.sql: asignar_organizacion_y_folio_cartera
    // (línea 100), impedir_cambiar_organizacion_cartera (143) y proteger_conversion_prospecto (183).
    nombre: "funciones de cuentas: validar_cadena_de_mando y las de trigger de privado son security definer, con search_path vacío y sin ejecución para anon ni authenticated; el índice único de autorizaciones existe; las reglas son las originales",
    sql: `select bool_and(p.prosecdef and p.proconfig = array['search_path=""']
                          and not has_function_privilege('anon', p.oid, 'EXECUTE')
                          and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                 and count(*) = 19
                 and to_regclass('public.autorizaciones_alta_director_persona_unica') is not null
                 and position('not in (''EJECUTIVO'', ''EXTERNO'')' in ${definicion("privado.validar_cambio_de_rol()")}) > 0
                 and position('old.rol = ''EXTERNO'' and new.rol <> ''EXTERNO''' in ${definicion("privado.validar_cambio_de_rol()")}) > 0
                 and position('and u.rol <> ''EXTERNO''' in ${definicion("privado.validar_red_externos()")}) > 0
                 and position('and k.rol = ''EXTERNO''' in ${definicion("privado.validar_red_externos()")}) > 0
                 and position('where h.usuario_id = new.usuario_id' in ${definicion("privado.proteger_historial()")}) > 0
                 and position('u.sistemas and u.activo' in ${definicion("privado.validar_autorizacion_alta_director()")}) > 0
                 and exists (select 1 from pg_trigger where tgname = 'bitacora_cuentas_impedir_editar') as ok
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where p.oid = 'public.validar_cadena_de_mando()'::regprocedure
             or (n.nspname = 'privado' and p.prorettype = 'trigger'::regtype)`,
  },
  {
    // Decisión h: de 39 a 43 con asignar_organizacion_y_folio_cartera,
    // cliente_tiene_origen, impedir_cambiar_organizacion_cartera y proteger_conversion_prospecto.
    nombre: "las cuarenta y tres funciones de privado",
    sql: `select array_agg(p.proname::text order by p.proname)
                 = array['actor_actual', 'asignar_organizacion_y_folio_cartera', 'bitacora_autorizaciones_alta_director',
                         'bitacora_parametros_cuentas', 'bitacora_solicitudes_alta_director', 'bitacora_usuarios',
                         'cambiar_activo', 'cliente_tiene_origen', 'es_administrador', 'exigir_administrador', 'exigir_alcance_sucursal', 'exigir_alcance_usuario',
                         'exigir_bandera_solo_sistemas', 'exigir_director_solo_sistemas', 'exigir_dominio_interno',
                         'exigir_sesion_aal2', 'historial_alta_cliente_cartera', 'historial_usuarios',
                         'impedir_cambiar_organizacion_cartera', 'impedir_editar_bitacora', 'impedir_editar_historial_cartera', 'impedir_mover_inversion_cartera',
                         'impedir_reasignar_cliente_cartera', 'organizacion_actual_id',
                         'parametro_cuentas', 'parece_dato_sensible', 'proteger_conversion_prospecto', 'proteger_historial',
                         'proteger_parametros_cuentas', 'puede_editar_semana_de', 'puede_escribir_cartera',
                         'puede_leer_cartera_de', 'semana_del_plan', 'subordinados',
                         'sucursal_visible', 'tiene_autoridad_sobre_invitacion', 'usuario_actual',
                         'usuario_actual_id', 'usuarios_de_mi_organizacion', 'validar_alta',
                         'validar_autorizacion_alta_director', 'validar_cambio_de_rol', 'validar_red_externos'] as ok
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'privado'`,
  },
  {
    nombre: "las definiciones de privado, las funciones de trigger de la biblioteca y las políticas de prospectos, biblioteca, carpetas y el bucket son las originales",
    sql: `select position('u.activo' in ${definicion("privado.usuario_actual()")}) > 0
                 and position('s.organizacion_id = mia.organizacion_id' in ${definicion("privado.sucursal_visible(uuid)")}) > 0
                 and position('join abajo' in ${definicion("privado.subordinados(uuid)")}) > 0
                 and position('mia.organizacion_id' in ${definicion("privado.usuarios_de_mi_organizacion()")}) > 0
                 and position('CLABE' in ${definicion("privado.parece_dato_sensible(text)")}) > 0
                 and (select position('subordinados' in qual) > 0 and position('DIRECTOR_REGIONAL' in qual) > 0
                      ${politicaDeProspectos("prospectos: leer según rol y cadena de mando")})
                 and (select position('usuario_actual_id' in with_check) > 0
                      ${politicaDeProspectos("prospectos: crear los propios")})
                 and (select position('usuario_actual_id' in qual) > 0 and position('usuario_actual_id' in with_check) > 0
                      ${politicaDeProspectos("prospectos: editar los propios")})
                 and position('mia.organizacion_id' in ${definicion("privado.organizacion_actual_id()")}) > 0
                 and position('new.subido_por_nombre' in ${definicion("public.fijar_subido_por_nombre()")}) > 0
                 and (select prosecdef from pg_proc where oid = 'public.fijar_subido_por_nombre()'::regprocedure)
                 and not has_function_privilege('authenticated', 'public.fijar_subido_por_nombre()', 'EXECUTE')
                 and (select position('organizacion_actual_id' in qual) > 0 and position('GERENTE' in qual) > 0
                      ${politicaDeBiblioteca("biblioteca: leer los de mi organización")})
                 and (select position('usuario_actual_id' in with_check) > 0
                         and position('organizacion_actual_id' in with_check) > 0 and position('GERENTE' in with_check) > 0
                      ${politicaDeBiblioteca("biblioteca: crear Director y Gerente")})
                 and (select position('organizacion_actual_id' in qual) > 0 and position('GERENTE' in qual) > 0
                         and position('organizacion_actual_id' in with_check) > 0 and position('GERENTE' in with_check) > 0
                      ${politicaDeBiblioteca("biblioteca: archivar Director y Gerente")})
                 and (select position('organizacion_actual_id' in qual) > 0 and position('GERENTE' in qual) > 0
                         and position('biblioteca b' in qual) > 0
                      ${politicaDelBucket("biblioteca: leer objetos de mi organización")})
                 and (select position('organizacion_actual_id' in with_check) > 0 and position('GERENTE' in with_check) > 0
                      ${politicaDelBucket("biblioteca: subir objetos Director y Gerente")})
                 and (select position('organizacion_actual_id' in qual) > 0 and position('GERENTE' in qual) > 0
                      ${politicaDeCarpetas("biblioteca_carpetas: leer las de mi organización")})
                 and (select position('usuario_actual_id' in with_check) > 0
                         and position('organizacion_actual_id' in with_check) > 0 and position('GERENTE' in with_check) > 0
                      ${politicaDeCarpetas("biblioteca_carpetas: crear Director y Gerente")})
                 and (select position('organizacion_actual_id' in qual) > 0 and position('GERENTE' in qual) > 0
                         and position('organizacion_actual_id' in with_check) > 0 and position('GERENTE' in with_check) > 0
                      ${politicaDeCarpetas("biblioteca_carpetas: archivar Director y Gerente")})
                 and position('biblioteca_carpetas_sin_elementos_activos' in ${definicion("public.impedir_archivar_carpeta_con_elementos()")}) > 0
                 and position('for share' in ${definicion("public.exigir_carpeta_activa()")}) > 0
                 and position('c.organizacion_id = new.organizacion_id' in ${definicion("public.exigir_carpeta_activa()")}) > 0
                 and position('c.categoria = new.categoria' in ${definicion("public.exigir_carpeta_activa()")}) > 0
                 and position('biblioteca_restaurar_en_carpeta_archivada' in ${definicion("public.exigir_carpeta_activa()")}) > 0
                 and (select bool_and(prosecdef and proconfig = array['search_path=""'])
                      from pg_proc where oid in ('public.impedir_archivar_carpeta_con_elementos()'::regprocedure,
                                                 'public.exigir_carpeta_activa()'::regprocedure))
                 and not has_function_privilege('authenticated', 'public.impedir_archivar_carpeta_con_elementos()', 'EXECUTE')
                 and not has_function_privilege('authenticated', 'public.exigir_carpeta_activa()', 'EXECUTE')
                 and not has_function_privilege('anon', 'public.impedir_archivar_carpeta_con_elementos()', 'EXECUTE')
                 and not has_function_privilege('anon', 'public.exigir_carpeta_activa()', 'EXECUTE') as ok`,
  },
  {
    // Biblioteca (20261221120000, líneas 84, 278 y 282) y decisión h (20261221130000,
    // líneas 204 y 208): de 17 a 22.
    nombre: "los triggers",
    sql: `select array_agg(tgname::text order by tgname) = array[
                   'biblioteca_carpetas_fijar_archivado_en',
                   'biblioteca_carpetas_impedir_archivar_con_elementos',
                   'biblioteca_crear_version_inicial',
                   'biblioteca_exigir_carpeta_activa',
                   'biblioteca_fijar_archivado_en',
                   'biblioteca_fijar_subido_por_nombre',
                   'biblioteca_registrar_bitacora',
                   'biblioteca_revisar_vigencia_y_visibilidad',
                   'organizaciones_fijar_actualizado_en',
                   'prospectos_fijar_actualizado_en',
                   'prospectos_fijar_archivado_en',
                   'prospectos_impedir_reasignar',
                   'prospectos_proteger_conversion',
                   'prospectos_proteger_conversion_alta',
                   'sucursales_fijar_actualizado_en',
                   'sucursales_impedir_cambio_organizacion',
                   'usuarios_bitacora',
                   'usuarios_fijar_actualizado_en',
                   'usuarios_historial',
                   'usuarios_validar_cadena_de_mando',
                   'usuarios_validar_cambio_de_rol',
                   'usuarios_validar_red_externos'] as ok
          from pg_trigger
          where not tgisinternal
            and tgrelid in ('public.organizaciones'::regclass, 'public.sucursales'::regclass,
                            'public.usuarios'::regclass, 'public.prospectos'::regclass,
                            'public.biblioteca'::regclass, 'public.biblioteca_carpetas'::regclass)`,
  },
  {
    nombre: "las restricciones de prospectos",
    sql: `select array_agg(conname::text order by conname) = array[
                   'prospectos_comentarios_largo_maximo',
                   'prospectos_contacto_10_digitos',
                   'prospectos_nombre_largo_maximo',
                   'prospectos_nombre_no_vacio',
                   'prospectos_sin_datos_sensibles'] as ok
          from pg_constraint
          where conrelid = 'public.prospectos'::regclass and contype = 'c'`,
  },
  {
    nombre: "las restricciones de biblioteca",
    sql: `select array_agg(conname::text order by conname) = array[
                   'biblioteca_coherencia_tipo',
                   'biblioteca_descripcion_largo_maximo',
                   'biblioteca_enlace_https',
                   'biblioteca_nombre_largo_maximo',
                   'biblioteca_nombre_no_vacio',
                   'biblioteca_ruta_de_su_organizacion',
                   'biblioteca_ruta_formato',
                   'biblioteca_sin_datos_sensibles',
                   'biblioteca_tamano_maximo',
                   'biblioteca_tipo_mime_permitido',
                   'biblioteca_vigencia_solo_archivos',
                   'biblioteca_visibilidad_valida'] as ok
          from pg_constraint
          where conrelid = 'public.biblioteca'::regclass and contype = 'c'`,
  },
  {
    nombre: "las restricciones de biblioteca_carpetas",
    sql: `select array_agg(conname::text order by conname) = array[
                   'biblioteca_carpetas_nombre_largo_maximo',
                   'biblioteca_carpetas_nombre_no_vacio',
                   'biblioteca_carpetas_nombre_sin_espacios_extremos',
                   'biblioteca_carpetas_nombre_sin_invisibles',
                   'biblioteca_carpetas_sin_datos_sensibles'] as ok
          from pg_constraint
          where conrelid = 'public.biblioteca_carpetas'::regclass and contype = 'c'`,
  },
];

/**
 * Clasifica una corrida de `npm run test:rls` con una mutación aplicada
 * (rebanada 6, T4; decisión de Fernando del 15/12/2026): la mutación solo
 * cuenta como MATADA si falla alguna de las pruebas que el plan le asigna
 * (`detectan`, texto contenido en el nombre completo de la prueba). Las demás
 * pruebas que fallen son fallos ajenos: se reportan aparte y no cuentan.
 * `faltantes` son las asignadas que no fallaron.
 *
 * Una mutación sin `detectan` (las 1 a 56, anteriores a esta regla) conserva la
 * regla anterior: cualquier prueba con nombre que falle cuenta como detección.
 *
 * Si la corrida sale con error y sin pruebas con nombre (caída de un worker),
 * devuelve REPETIR.
 * @param {{ conNombre: string[], otras: string[], codigo: number | null }} corrida
 * @param {readonly string[] | undefined} detectan
 */
function clasificarCorrida(corrida, detectan) {
  const { conNombre, codigo } = corrida;
  if (conNombre.length === 0 && codigo !== 0) return { estado: "REPETIR", detectoras: [], ajenas: [], faltantes: [] };
  const asignadas = detectan ?? [];
  const esAsignada = (nombre) => asignadas.length === 0 || asignadas.some((a) => nombre.includes(a));
  const detectoras = conNombre.filter(esAsignada);
  const ajenas = conNombre.filter((n) => !esAsignada(n));
  const faltantes = asignadas.filter((a) => !conNombre.some((n) => n.includes(a)));
  return { estado: detectoras.length > 0 ? "MATADA" : "SOBREVIVIÓ", detectoras, ajenas, faltantes };
}

const temporal = mkdtempSync(join(tmpdir(), "mutacion-"));

// Todo corre con spawn asíncrono para que el event loop quede libre y los
// manejadores de SIGINT/SIGTERM se ejecuten de inmediato.
let hijoActual = null;

function correr(comando) {
  return new Promise((listo) => {
    const hijo = spawn(comando, { shell: true });
    hijoActual = hijo;
    let salida = "";
    hijo.stdout.on("data", (d) => (salida += d));
    hijo.stderr.on("data", (d) => (salida += d));
    hijo.on("close", (codigo) => {
      hijoActual = null;
      listo({ codigo, salida });
    });
  });
}

function alInterrumpir(senal) {
  console.error(`\n${senal} recibido. La base local puede estar mutada; corre npm run db:reset`);
  // Corta el comando en curso (en Windows, con todo su árbol de procesos).
  if (hijoActual?.pid) {
    try {
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(hijoActual.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        hijoActual.kill("SIGTERM");
      }
    } catch {
      // Si no se puede cortar, igual salimos: el mensaje ya pide el reset.
    }
  }
  anotar(`\n**Interrumpido por ${senal}.** La base local puede estar mutada; corre npm run db:reset.\n`);
  process.exit(1);
}
process.on("SIGINT", () => alInterrumpir("SIGINT"));
process.on("SIGTERM", () => alInterrumpir("SIGTERM"));

function anotar(texto) {
  try {
    mkdirSync(dirname(LOG), { recursive: true });
    appendFileSync(LOG, texto, "utf8");
  } catch (e) {
    console.error(`  (no se pudo escribir en ${LOG}: ${e.message})`);
  }
}

function abortar(mensaje) {
  console.error(`\nABORTADO: ${mensaje}`);
  anotar(`\n**ABORTADO:** ${mensaje}\n`);
  rmSync(temporal, { recursive: true, force: true });
  process.exit(1);
}

function elegirMutaciones() {
  const i = process.argv.indexOf("--solo");
  if (i < 0) return MUTACIONES;
  const pedidas = (process.argv[i + 1] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const validas = MUTACIONES.map((m) => m.id);
  const desconocidas = pedidas.filter((id) => !validas.includes(id));
  if (pedidas.length === 0 || desconocidas.length > 0) {
    abortar(
      `--solo necesita una lista de mutaciones separadas por comas. ` +
        `Desconocidas: ${desconocidas.join(", ") || "(lista vacía)"}. Válidas: ${validas.join(", ")}.`,
    );
  }
  return MUTACIONES.filter((m) => pedidas.includes(m.id));
}

async function verificarLocal() {
  const { codigo, salida } = await correr("npx supabase status -o json");
  if (codigo !== 0) abortar("supabase status falló. Arranca la base con npm run db:start.");
  const json = JSON.parse(salida.slice(salida.indexOf("{"), salida.lastIndexOf("}") + 1));
  for (const clave of ["API_URL", "DB_URL"]) {
    const host = new URL(json[clave]).hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      abortar(`${clave} apunta a "${host}", no a la base local. No se aplica ninguna mutación.`);
    }
  }
  // Solo la base separada (API 55421, base 55422), nunca la compartida.
  try {
    exigirBaseSeparada(json);
  } catch (e) {
    abortar(e.message);
  }
}

// Ejecuta SQL en la base local desde un archivo y devuelve las filas.
async function consultar(sql, nombre) {
  const archivo = join(temporal, `${nombre}.sql`);
  writeFileSync(archivo, sql, "utf8");
  const { codigo, salida } = await correr(`npx supabase db query --local --output-format json --file "${archivo}"`);
  if (codigo !== 0) throw new Error(`la consulta falló:\n${salida}`);
  const inicio = salida.indexOf("{");
  if (inicio < 0) return [];
  return JSON.parse(salida.slice(inicio, salida.lastIndexOf("}") + 1)).rows ?? [];
}

async function comprobar(sql, nombre) {
  const filas = await consultar(sql, nombre);
  return filas.length === 1 && filas[0].ok === true;
}

async function comprobarEstadoNormal(etapa) {
  const resultados = [];
  for (const [i, c] of COMPROBACIONES_FINALES.entries()) {
    resultados.push({ nombre: c.nombre, ok: await comprobar(c.sql, `${etapa}-${i + 1}`) });
  }
  return resultados;
}

// Una mutación cuenta como MATADA solo si fallaron pruebas con nombre. En
// Windows, un worker de Vitest a veces se cae al arrancar un archivo (código
// 3221226505, 0xC0000409); esa caída no es una prueba que falló. Si la corrida
// sale con error y sin pruebas con nombre fallidas, se repite hasta 2 veces; si
// persiste, la mutación queda INCONCLUSA.
const REPETICIONES_MAXIMAS = 2;

async function correrPruebas(m) {
  for (let repeticiones = 0; ; repeticiones++) {
    const corrida = await correrPruebasUnaVez();
    const { otras, codigo } = corrida;
    // Solo la prueba asignada por el plan cuenta como detección (clasificarCorrida).
    const c = clasificarCorrida(corrida, m.detectan);
    if (c.estado !== "REPETIR") {
      return { estado: c.estado, fallidas: c.detectoras, ajenas: c.ajenas, faltantes: c.faltantes, repeticiones };
    }
    if (repeticiones === REPETICIONES_MAXIMAS) return { estado: "INCONCLUSA", fallidas: otras, ajenas: [], faltantes: [], repeticiones };
    console.log(
      `  npm run test:rls salió con código ${codigo} sin pruebas con nombre fallidas ` +
        `(${otras.join("; ")}); repetición ${repeticiones + 1} de ${REPETICIONES_MAXIMAS}…`,
    );
  }
}

async function correrPruebasUnaVez() {
  const reporte = join(temporal, "reporte.json");
  rmSync(reporte, { force: true });
  const { codigo, salida } = await correr(`npm run test:rls -- --reporter=json --outputFile="${reporte}"`);
  let conNombre = [];
  const otras = [];
  try {
    const json = JSON.parse(readFileSync(reporte, "utf8"));
    conNombre = json.testResults.flatMap((archivo) =>
      archivo.assertionResults.filter((p) => p.status === "failed").map((p) => p.fullName),
    );
    // Archivos que fallaron sin pruebas individuales (p. ej. en un beforeAll).
    for (const archivo of json.testResults) {
      if (archivo.status === "failed" && !archivo.assertionResults.some((p) => p.status === "failed")) {
        otras.push(`(archivo ${archivo.name.split(/[\\/]/).pop()}: ${archivo.message || "falló"})`);
      }
    }
  } catch {
    otras.push(`(sin reporte; código ${codigo}: ${salida.trim().split("\n").slice(-3).join(" ")})`);
  }
  if (/Worker exited unexpectedly/.test(salida)) otras.push("(se cayó un worker de Vitest)");
  if (codigo !== 0 && otras.length === 0 && conNombre.length === 0) otras.push(`(código ${codigo})`);
  return { conNombre, otras, codigo };
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Después de un reset, auth, storage y realtime tardan en volver. Si las
// pruebas arrancan antes, fallarían por eso y no por la mutación.
async function esperarContenedoresSanos() {
  for (let intento = 0; intento < 60; intento++) {
    const { salida } = await correr(`docker ps --filter "${FILTRO_DOCKER_BASE_SEPARADA}" --format "{{.Status}}"`);
    if (salida.trim() !== "" && !/starting|unhealthy|Restarting/i.test(salida)) return;
    await dormir(2000);
  }
  throw new Error("los contenedores de Supabase no quedaron sanos después de 2 minutos");
}

async function reiniciar() {
  let ultimo = "";
  for (let intento = 1; intento <= 3; intento++) {
    await esperarContenedoresSanos();
    const { codigo, salida } = await correr("npm run db:reset");
    if (codigo === 0) {
      await esperarContenedoresSanos();
      return;
    }
    ultimo = salida;
    console.log(`  db:reset falló (intento ${intento} de 3); reintentando…`);
    await dormir(5000);
  }
  throw new Error(`npm run db:reset falló 3 veces:\n${ultimo}`);
}

const elegidas = elegirMutaciones();
await verificarLocal();
await esperarContenedoresSanos();

anotar(
  `\n## Corrida ${new Date().toLocaleString("es-MX")} — --solo ${elegidas.map((m) => m.id).join(",")}\n`,
);

// Antes de aplicar nada, la base debe estar en su estado normal.
const iniciales = await comprobarEstadoNormal("inicial");
const malas = iniciales.filter((c) => !c.ok);
if (malas.length > 0) {
  abortar(
    `la base local no está en su estado normal (${malas.map((c) => c.nombre).join("; ")}). ` +
      "No se aplicó ninguna mutación. Corre npm run db:reset y vuelve a intentarlo.",
  );
}
console.log("Estado inicial normal; empiezan las mutaciones.");

const resultados = [];
for (const m of elegidas) {
  console.log(`\n▶ ${m.nombre}`);
  const resultado = { nombre: m.nombre, estado: "ERROR", fallidas: [], ajenas: [], faltantes: [], repeticiones: 0 };
  try {
    // La CLI no acepta varias sentencias en una consulta: van una por una.
    for (const [j, sentencia] of [m.sql].flat().entries()) await consultar(sentencia, `mutacion-${m.id}-${j + 1}`);
    if (!(await comprobar(m.comprobar, `comprobar-${m.id}`))) {
      throw new Error("la consulta de comprobación dice que la mutación no quedó aplicada");
    }
    console.log("  aplicada y comprobada; corriendo npm run test:rls…");
    Object.assign(resultado, await correrPruebas(m));
  } catch (e) {
    resultado.fallidas = [`(error: ${e.message})`];
  }

  // De inmediato: a la consola y al log.
  console.log(
    `  ${resultado.estado} (${resultado.fallidas.length} pruebas fallaron; ${resultado.repeticiones} repeticiones)`,
  );
  for (const f of resultado.fallidas) console.log(`    - ${f}`);
  if (resultado.faltantes.length > 0) console.log(`  asignadas que NO fallaron: ${resultado.faltantes.join("; ")}`);
  if (resultado.ajenas.length > 0) {
    console.log(`  fallos ajenos (no cuentan como detección): ${resultado.ajenas.length}`);
    for (const f of resultado.ajenas) console.log(`    · ${f}`);
  }
  anotar(
    `\n### ${m.nombre}\n\n**${resultado.estado}** — ${resultado.fallidas.length} pruebas fallaron` +
      ` (${resultado.repeticiones} repeticiones por caída de Vitest)\n\n` +
      resultado.fallidas.map((f) => `- ${f}`).join("\n") +
      (resultado.fallidas.length > 0 ? "\n" : "") +
      (resultado.faltantes.length > 0 ? `\nAsignadas que no fallaron: ${resultado.faltantes.join("; ")}\n` : "") +
      (resultado.ajenas.length > 0
        ? `\nFallos ajenos (no cuentan como detección):\n${resultado.ajenas.map((f) => `- ${f}`).join("\n")}\n`
        : ""),
  );
  resultados.push(resultado);

  console.log("  npm run db:reset…");
  try {
    await reiniciar();
  } catch (e) {
    abortar(`${e.message}\nLa base local puede haber quedado mutada; corre npm run db:reset a mano.`);
  }
}

console.log("\n▶ Reinicio final y comprobación del estado normal");
try {
  await reiniciar();
} catch (e) {
  abortar(`${e.message}\nCorre npm run db:reset a mano.`);
}
const finales = await comprobarEstadoNormal("final");
rmSync(temporal, { recursive: true, force: true });

console.log("\n| Mutación | Resultado | Repeticiones | Pruebas que la detectaron | Fallos ajenos |");
console.log("|---|---|---|---|---|");
for (const r of resultados) {
  const lista = r.fallidas.length > 0 ? `${r.fallidas.length}: ${r.fallidas.join("<br>")}` : "ninguna";
  const ajenas = r.ajenas.length > 0 ? `${r.ajenas.length}: ${r.ajenas.join("<br>")}` : "ninguno";
  console.log(`| ${r.nombre} | ${r.estado} | ${r.repeticiones} | ${lista} | ${ajenas} |`);
}

console.log("\n| Estado final | Resultado |");
console.log("|---|---|");
for (const f of finales) console.log(`| ${f.nombre} | ${f.ok ? "OK" : "FALLA"} |`);

anotar(
  `\n**Estado final:** ${finales.every((f) => f.ok) ? "normal" : "ANORMAL"} ` +
    `(${finales.map((f) => `${f.nombre}: ${f.ok ? "OK" : "FALLA"}`).join("; ")})\n`,
);

const hayErrores =
  resultados.some((r) => r.estado === "ERROR" || r.estado === "INCONCLUSA") || !finales.every((f) => f.ok);
const sobrevivio = resultados.some((r) => r.estado === "SOBREVIVIÓ");
process.exit(hayErrores ? 1 : sobrevivio ? 2 : 0);
