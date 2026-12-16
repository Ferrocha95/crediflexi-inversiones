-- =============================================================================
-- Migración: solo_ejecutivos_envian
-- Decisiones de Fernando del 15/12/2026, A1 y A2
-- (plan: C:\dev\informes\login_google_plan.md §12 y §13).
--
-- A1. Solo un EJECUTIVO envía su plan y su proyección. El GERENTE y el
--     DIRECTOR_REGIONAL ya no envían su propio plan ni su propia proyección.
-- A2. Un EXTERNO no crea, edita, borra ni envía plan semanal ni proyección.
--
-- Qué cambia:
--   1. privado.puede_editar_semana_de: la rama del DUEÑO pide además un rol
--      interno (lista permitida: EJECUTIVO, GERENTE, DIRECTOR_REGIONAL). Un
--      EXTERNO, o un rol que no esté en la lista, ya no escribe su semana. Es la
--      regla que usan TODAS las políticas de crear, editar y borrar versiones,
--      bloques y filas (20261211120000_plan_proyeccion_edicion_equipo.sql §3 y
--      §4), así que esas políticas no se tocan. La rama del superior (gerente
--      por cadena de mando, director de la organización, sobre un EJECUTIVO
--      activo) queda igual.
--   2. public.enviar_plan y public.enviar_proyeccion: después de revisar que
--      quien llama es el dueño, piden que su rol sea EJECUTIVO; si no,
--      insufficient_privilege (42501).
--
-- Qué NO cambia:
--   - El segundo factor (aal2) en el envío y en las políticas restrictivas.
--   - Usuario activo (privado.usuario_actual_id filtra activo), solo el dueño
--     envía, versión en borrador, semana del plan, el plan con al menos un
--     bloque, y el orden y los textos de esas revisiones.
--   - Las políticas de lectura: quien veía un plan o una proyección lo sigue
--     viendo.
--   - security definer, search_path vacío y los permisos de ejecución.
--
-- No cambia ninguna migración anterior. Los cuerpos de las funciones de envío
-- se copian de su versión vigente (20261210150000_plan_envio_con_bloques.sql y
-- 20261210130000_proyecciones_candados.sql) con la revisión nueva agregada.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Quién escribe el plan y la proyección: el dueño ya no puede ser EXTERNO
-- -----------------------------------------------------------------------------
create or replace function privado.puede_editar_semana_de(p_ejecutivo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from privado.usuario_actual() yo
    where (
         yo.id = p_ejecutivo
         and yo.rol in ('EJECUTIVO', 'GERENTE', 'DIRECTOR_REGIONAL')
       )
       or (
         exists (
           select 1
           from public.usuarios d
           where d.id = p_ejecutivo
             and d.rol = 'EJECUTIVO'
             and d.activo
         )
         and (
           (yo.rol = 'GERENTE' and p_ejecutivo in (select privado.subordinados(yo.id)))
           or (yo.rol = 'DIRECTOR_REGIONAL' and p_ejecutivo in (select privado.usuarios_de_mi_organizacion()))
         )
       )
  );
$$;

comment on function privado.puede_editar_semana_de(uuid) is
  'Quién escribe el plan y la proyección de p_ejecutivo: el dueño, si tiene un rol interno (un EXTERNO no tiene plan ni proyección); su gerente (cadena de mando) o el Director Regional de su organización, si es un EJECUTIVO activo.';

revoke execute on function privado.puede_editar_semana_de(uuid) from public, anon;
grant  execute on function privado.puede_editar_semana_de(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 2. enviar_plan: solo un EJECUTIVO envía su plan
-- -----------------------------------------------------------------------------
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

  -- A1 y A2: solo un EJECUTIVO envía (ni el gerente ni el director su propio
  -- plan, ni un externo).
  if not exists (select 1 from privado.usuario_actual() yo where yo.rol = 'EJECUTIVO') then
    raise exception 'Solo un ejecutivo envía su plan semanal.'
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
$$;

revoke execute on function public.enviar_plan(uuid) from public, anon;
grant  execute on function public.enviar_plan(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 3. enviar_proyeccion: solo un EJECUTIVO envía su proyección
-- -----------------------------------------------------------------------------
create or replace function public.enviar_proyeccion(p_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_yo uuid := privado.usuario_actual_id();
  v_version public.proyeccion_versiones%rowtype;
begin
  if coalesce((select auth.jwt()->>'aal'), '') <> 'aal2' or v_yo is null then
    raise exception 'Para enviar la proyección hace falta una sesión con segundo factor.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_version
  from public.proyeccion_versiones
  where id = p_version
  for update;

  -- No distingue «no existe» de «no es tuya»: no revela versiones ajenas.
  if not found or v_version.ejecutivo_id <> v_yo then
    raise exception 'Solo el dueño puede enviar su proyección.'
      using errcode = 'insufficient_privilege';
  end if;

  -- A1 y A2: solo un EJECUTIVO envía (ni el gerente ni el director su propia
  -- proyección, ni un externo).
  if not exists (select 1 from privado.usuario_actual() yo where yo.rol = 'EJECUTIVO') then
    raise exception 'Solo un ejecutivo envía su proyección.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_version.estado <> 'borrador' then
    raise exception 'proyeccion_version_enviada: esta versión ya se envió y no se puede cambiar.'
      using errcode = 'check_violation',
            hint = 'Crea la versión siguiente de la misma semana.';
  end if;

  if v_version.semana <> privado.semana_del_plan() then
    raise exception 'proyeccion_semana_fuera_del_plan: solo se envía la proyección de la semana del plan.'
      using errcode = 'check_violation';
  end if;

  update public.proyeccion_versiones
  set estado = 'enviada'
  where id = p_version;
end;
$$;

revoke execute on function public.enviar_proyeccion(uuid) from public, anon;
grant  execute on function public.enviar_proyeccion(uuid) to authenticated;
