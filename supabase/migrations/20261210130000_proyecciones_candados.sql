-- =============================================================================
-- Migración: proyecciones_candados
-- Corrige un hueco de 20261210120000_proyecciones (revisión de seguridad del
-- 10/12/2026). Llamando directo a la base, el dueño podía marcar su borrador
-- como enviada, crear versiones de cualquier lunes y elegir el número de versión.
--
-- Desde aquí:
--   - Ningún usuario de la app actualiza una versión: sin permiso de UPDATE ni
--     política de edición. El estado solo cambia por public.enviar_proyeccion.
--   - La semana y el número los pone la base al crear la versión: la semana es
--     la del plan (el lunes siguiente, en hora de la Ciudad de México) y otra se
--     rechaza; el número es el último de esa persona y semana más 1, sin
--     importar lo que mande el cliente.
--   - public.enviar_proyeccion(p_version): pasa de borrador a enviada solo si
--     quien llama es el dueño, con segundo factor, y la versión es de la semana
--     del plan. La app la usará en el Envío del viernes (rebanada 3).
--   - El administrador (service_role) conserva su paso libre, solo para preparar
--     y limpiar los datos de prueba.
-- La lectura y la escritura de filas no cambian.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Semana del plan: el lunes siguiente al de la semana de hoy en la Ciudad de
--    México. Sábado y domingo cuentan como la semana que termina (semana ISO),
--    igual que semanaDelPlan en src/aplicacion/planSemanal/proyeccion.ts.
-- -----------------------------------------------------------------------------
create function privado.semana_del_plan()
returns date
language sql
stable
set search_path = ''
as $$
  select (date_trunc('week', (now() at time zone 'America/Mexico_City'))::date + 7);
$$;

revoke execute on function privado.semana_del_plan() from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 2. Sin UPDATE de versiones para la app
-- -----------------------------------------------------------------------------
drop policy "proyeccion_versiones: editar las propias" on public.proyeccion_versiones;
revoke update on table public.proyeccion_versiones from authenticated;


-- -----------------------------------------------------------------------------
-- 3. Al crear una versión, la base pone la semana y el número
-- security definer: lee las versiones de la persona sin depender de RLS y usa
-- funciones de privado, que el administrador no puede llamar directo.
-- -----------------------------------------------------------------------------
create function public.asignar_proyeccion_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan date := privado.semana_del_plan();
begin
  if privado.es_administrador() then
    -- Preparación y limpieza de pruebas: respeta lo que mande, pero llena lo que falte.
    new.semana := coalesce(new.semana, v_plan);
  else
    if new.semana is null then
      new.semana := v_plan;
    elsif new.semana <> v_plan then
      raise exception 'proyeccion_semana_fuera_del_plan: solo se crea la proyección de la semana del plan.'
        using errcode = 'check_violation',
              hint = 'La semana del plan es la siguiente a la actual.';
    end if;
    new.estado := 'borrador';
    new.enviada_en := null;
    new.numero := null;
  end if;

  if new.numero is null then
    select coalesce(max(v.numero), 0) + 1 into new.numero
    from public.proyeccion_versiones v
    where v.ejecutivo_id = new.ejecutivo_id
      and v.semana = new.semana;
  end if;
  return new;
end;
$$;

create trigger proyeccion_versiones_asignar
  before insert on public.proyeccion_versiones
  for each row execute function public.asignar_proyeccion_version();

revoke execute on function public.asignar_proyeccion_version() from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 4. Envío: el único camino de borrador a enviada para la app
-- security definer: se salta RLS, así que revisa por su cuenta el segundo
-- factor, el dueño, el estado y la semana. La hora de envío la pone el trigger
-- proteger_proyeccion_version.
-- -----------------------------------------------------------------------------
create function public.enviar_proyeccion(p_version uuid)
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
