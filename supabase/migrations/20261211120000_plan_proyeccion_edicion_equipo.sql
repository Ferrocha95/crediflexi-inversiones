-- =============================================================================
-- Migración: plan_proyeccion_edicion_equipo
-- Rebanada 4, «Gerente y director editan el plan y la proyección de su equipo»
-- (plan: C:\dev\informes\rebanada4_plan_edicion_equipo.md; decisiones del
-- 11/12/2026).
--
-- Antes: solo el DUEÑO escribía; su gerente y el Director Regional solo leían.
-- Desde aquí:
--   - Escriben el dueño y, sobre un ejecutivo ACTIVO con rol EJECUTIVO, su
--     gerente (cadena de mando) y el Director Regional de su organización: el
--     mismo ámbito que la lectura. Una sola regla: privado.puede_editar_semana_de.
--   - Crean la versión del ejecutivo mandando ejecutivo_id; la semana y el
--     número los sigue poniendo la base.
--   - El superior NO envía: enviar_proyeccion y enviar_plan no cambian (solo el
--     dueño). El congelado de versiones enviadas, las fechas, el inversionista
--     (prospecto del dueño de la versión) y el segundo factor tampoco cambian.
--   - Rastro: creado_por y actualizado_por en versiones, filas y bloques. Los
--     pone la base; la app no los escribe. Las fechas ya existían (creado_en,
--     actualizado_en). Sin llave foránea, para no bloquear la limpieza de
--     pruebas; con el administrador (service_role) quedan nulos.
-- No cambia ninguna migración anterior.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Ámbito de escritura
-- security definer: lee usuarios sin depender de RLS. authenticated necesita
-- execute porque las políticas corren con los permisos de quien consulta (igual
-- que subordinados y usuarios_de_mi_organizacion); por la API no se alcanza,
-- porque el esquema privado no está expuesto.
-- -----------------------------------------------------------------------------
create function privado.puede_editar_semana_de(p_ejecutivo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from privado.usuario_actual() yo
    where yo.id = p_ejecutivo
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
  'Quién escribe el plan y la proyección de p_ejecutivo: el dueño; su gerente (cadena de mando) o el Director Regional de su organización, si es un EJECUTIVO activo.';

revoke execute on function privado.puede_editar_semana_de(uuid) from public, anon;
grant  execute on function privado.puede_editar_semana_de(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 2. Rastro: quién creó y quién cambió
-- -----------------------------------------------------------------------------
alter table public.proyeccion_versiones add column creado_por uuid, add column actualizado_por uuid;
alter table public.proyeccion_filas     add column creado_por uuid, add column actualizado_por uuid;
alter table public.plan_versiones       add column creado_por uuid, add column actualizado_por uuid;
alter table public.plan_bloques         add column creado_por uuid, add column actualizado_por uuid;

comment on column public.proyeccion_filas.creado_por is
  'Usuario que agregó la fila (dueño o superior). Lo pone la base; nulo si lo hizo el administrador.';
comment on column public.plan_bloques.creado_por is
  'Usuario que agregó el bloque (dueño o superior). Lo pone la base; nulo si lo hizo el administrador.';

-- security definer: usa privado.usuario_actual_id(), que el administrador no
-- puede llamar directo. Al insertar pone los dos; al actualizar conserva
-- creado_por y cambia actualizado_por.
create function public.fijar_rastro_plan_proyeccion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_yo uuid := privado.usuario_actual_id();
begin
  if tg_op = 'INSERT' then
    new.creado_por := v_yo;
  else
    new.creado_por := old.creado_por;
  end if;
  new.actualizado_por := v_yo;
  return new;
end;
$$;

revoke execute on function public.fijar_rastro_plan_proyeccion() from public, anon, authenticated;

create trigger proyeccion_versiones_rastro
  before insert or update on public.proyeccion_versiones
  for each row execute function public.fijar_rastro_plan_proyeccion();
create trigger proyeccion_filas_rastro
  before insert or update on public.proyeccion_filas
  for each row execute function public.fijar_rastro_plan_proyeccion();
create trigger plan_versiones_rastro
  before insert or update on public.plan_versiones
  for each row execute function public.fijar_rastro_plan_proyeccion();
create trigger plan_bloques_rastro
  before insert or update on public.plan_bloques
  for each row execute function public.fijar_rastro_plan_proyeccion();


-- -----------------------------------------------------------------------------
-- 3. Crear la versión del equipo: permiso de columna sobre ejecutivo_id y
--    política con el ámbito. Si la app no manda ejecutivo_id, el default sigue
--    siendo el usuario actual.
-- -----------------------------------------------------------------------------
grant insert (ejecutivo_id) on table public.proyeccion_versiones to authenticated;
grant insert (ejecutivo_id) on table public.plan_versiones       to authenticated;

drop policy "proyeccion_versiones: crear las propias" on public.proyeccion_versiones;
create policy "proyeccion_versiones: crear las propias o las de mi equipo"
  on public.proyeccion_versiones
  for insert
  to authenticated
  with check ( privado.puede_editar_semana_de(ejecutivo_id) );

drop policy "plan_versiones: crear las propias" on public.plan_versiones;
create policy "plan_versiones: crear las propias o las de mi equipo"
  on public.plan_versiones
  for insert
  to authenticated
  with check ( privado.puede_editar_semana_de(ejecutivo_id) );


-- -----------------------------------------------------------------------------
-- 4. Filas y bloques: agregar, cambiar y borrar con el mismo ámbito
-- -----------------------------------------------------------------------------
drop policy "proyeccion_filas: crear en las versiones propias"  on public.proyeccion_filas;
drop policy "proyeccion_filas: editar en las versiones propias" on public.proyeccion_filas;
drop policy "proyeccion_filas: borrar en las versiones propias" on public.proyeccion_filas;

create policy "proyeccion_filas: crear en las versiones que puedo editar"
  on public.proyeccion_filas
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  );

create policy "proyeccion_filas: editar en las versiones que puedo editar"
  on public.proyeccion_filas
  for update
  to authenticated
  using (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  )
  with check (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  );

create policy "proyeccion_filas: borrar en las versiones que puedo editar"
  on public.proyeccion_filas
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  );

drop policy "plan_bloques: crear en las versiones propias"  on public.plan_bloques;
drop policy "plan_bloques: editar en las versiones propias" on public.plan_bloques;
drop policy "plan_bloques: borrar en las versiones propias" on public.plan_bloques;

create policy "plan_bloques: crear en las versiones que puedo editar"
  on public.plan_bloques
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  );

create policy "plan_bloques: editar en las versiones que puedo editar"
  on public.plan_bloques
  for update
  to authenticated
  using (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  )
  with check (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  );

create policy "plan_bloques: borrar en las versiones que puedo editar"
  on public.plan_bloques
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and privado.puede_editar_semana_de(v.ejecutivo_id)
    )
  );
