-- =============================================================================
-- Migración: plan_semanal
-- Rebanada 2, «Plan semanal guardado»
-- (plan: C:\dev\informes\rebanada2_plan_guardado.md; decisiones de Fernando del
-- 10/12/2026).
--
-- Cada semana de un ejecutivo es una VERSIÓN (borrador o enviada) con sus
-- BLOQUES: fecha de lunes a viernes de esa semana, hora de 9:00 a 18:00 (de hora
-- en hora, sin medias horas), ¿DÓNDE? (SUCURSAL, CAMPO, COMIDA) y QUÉ (GESTION
-- CARTERA, CARTA INVITACION, COMIDA, LLAMADAS). Un bloque vacío no se guarda: no
-- hay fila. Las listas y las horas viven en la semilla (plan_semanal); la base
-- repite la regla, como con el % de cierre de la proyección.
--
-- Mismos candados que la proyección (20261210120000 y 20261210130000):
--   - Solo el DUEÑO escribe. Su gerente (cadena de mando) y el Director Regional
--     de su organización solo LEEN (la edición es la rebanada 4). La bandera
--     Sistemas no da acceso. Todo exige el segundo factor (aal2).
--   - La base pone la semana (la del plan) y el número al crear una versión.
--   - Ningún usuario de la app actualiza una versión: el paso de borrador a
--     enviada solo pasa por public.enviar_plan (Envío del viernes, rebanada 3).
--   - Una versión enviada se congela: sus bloques no se agregan, cambian ni
--     borran (prefijo del error: plan_version_enviada). Para corregirla se crea
--     la versión siguiente.
--   - El administrador (service_role) no tiene esos candados, solo para preparar
--     y limpiar los datos de prueba.
-- Reutiliza privado.es_administrador() y privado.semana_del_plan().
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tablas
-- -----------------------------------------------------------------------------
create table public.plan_versiones (
  id             uuid        primary key default gen_random_uuid(),
  ejecutivo_id   uuid        not null default privado.usuario_actual_id()
                             references public.usuarios (id) on delete restrict,
  -- Lunes de la semana del plan.
  semana         date        not null,
  numero         integer     not null,
  estado         text        not null default 'borrador',
  enviada_en     timestamptz,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint plan_versiones_semana_lunes
    check (extract(isodow from semana) = 1),
  constraint plan_versiones_numero_positivo
    check (numero >= 1),
  constraint plan_versiones_estado_valido
    check (estado in ('borrador', 'enviada')),
  constraint plan_versiones_enviada_con_hora
    check ((estado = 'enviada') = (enviada_en is not null)),
  constraint plan_versiones_numero_unico
    unique (ejecutivo_id, semana, numero)
);

-- A lo más un borrador por persona y semana.
create unique index plan_versiones_un_borrador
  on public.plan_versiones (ejecutivo_id, semana)
  where estado = 'borrador';

comment on table public.plan_versiones is
  'Plan semanal de un ejecutivo, por versión. Una versión enviada no cambia: se crea la siguiente.';

create table public.plan_bloques (
  id             uuid        primary key default gen_random_uuid(),
  version_id     uuid        not null
                             references public.plan_versiones (id) on delete cascade,
  fecha          date        not null,
  hora           time        not null,
  donde          text        not null,
  que            text        not null,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint plan_bloques_hora
    check (hora between time '09:00' and time '18:00' and extract(minute from hora) = 0 and extract(second from hora) = 0),
  constraint plan_bloques_donde
    check (donde in ('SUCURSAL', 'CAMPO', 'COMIDA')),
  constraint plan_bloques_que
    check (que in ('GESTION CARTERA', 'CARTA INVITACION', 'COMIDA', 'LLAMADAS')),
  constraint plan_bloques_uno_por_hora
    unique (version_id, fecha, hora)
);

comment on column public.plan_bloques.donde is
  'Las opciones de la pantalla salen de la semilla (plan_semanal.lugares); este check repite la lista.';
comment on column public.plan_bloques.que is
  'Las opciones de la pantalla salen de la semilla (plan_semanal.tareas); este check repite la lista.';


-- -----------------------------------------------------------------------------
-- 2. Triggers
-- -----------------------------------------------------------------------------
create trigger plan_versiones_fijar_actualizado_en
  before update on public.plan_versiones
  for each row execute function public.fijar_actualizado_en();

create trigger plan_bloques_fijar_actualizado_en
  before update on public.plan_bloques
  for each row execute function public.fijar_actualizado_en();

-- Al crear una versión, la base pone la semana y el número.
-- security definer: lee las versiones de la persona sin depender de RLS y usa
-- funciones de privado, que el administrador no puede llamar directo.
create function public.asignar_plan_version()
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
      raise exception 'plan_semana_fuera_del_plan: solo se crea el plan de la semana del plan.'
        using errcode = 'check_violation',
              hint = 'La semana del plan es la siguiente a la actual.';
    end if;
    new.estado := 'borrador';
    new.enviada_en := null;
    new.numero := null;
  end if;

  if new.numero is null then
    select coalesce(max(v.numero), 0) + 1 into new.numero
    from public.plan_versiones v
    where v.ejecutivo_id = new.ejecutivo_id
      and v.semana = new.semana;
  end if;
  return new;
end;
$$;

create trigger plan_versiones_asignar
  before insert on public.plan_versiones
  for each row execute function public.asignar_plan_version();

-- Versiones: nadie cambia el dueño; para la app (que no tiene UPDATE, salvo por
-- enviar_plan), una enviada no regresa a borrador ni cambia de semana. La hora de
-- envío la pone la base.
create function public.proteger_plan_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ejecutivo_id is distinct from old.ejecutivo_id then
    raise exception 'No se puede cambiar el dueño de un plan.'
      using errcode = 'check_violation';
  end if;
  if not privado.es_administrador() then
    if old.estado = 'enviada' then
      raise exception 'plan_version_enviada: esta versión ya se envió y no se puede cambiar.'
        using errcode = 'check_violation',
              hint = 'Crea la versión siguiente de la misma semana.';
    end if;
    if new.semana is distinct from old.semana then
      raise exception 'No se puede cambiar la semana de un plan.'
        using errcode = 'check_violation';
    end if;
  end if;
  if new.estado = 'enviada' and old.estado = 'borrador' then
    new.enviada_en := now();
  end if;
  return new;
end;
$$;

create trigger plan_versiones_proteger
  before update on public.plan_versiones
  for each row execute function public.proteger_plan_version();

-- Bloques: no se tocan los de una versión enviada; la fecha cae de lunes a
-- viernes de la semana de su versión.
-- security definer: lee la versión sin depender de RLS.
create function public.proteger_plan_bloque()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.plan_versiones%rowtype;
  v_estado_viejo text;
begin
  if tg_op in ('UPDATE', 'DELETE') and not privado.es_administrador() then
    select estado into v_estado_viejo from public.plan_versiones where id = old.version_id;
    if v_estado_viejo = 'enviada' then
      raise exception 'plan_version_enviada: esta versión ya se envió y no se puede cambiar.'
        using errcode = 'check_violation',
              hint = 'Crea la versión siguiente de la misma semana.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select * into v_version from public.plan_versiones where id = new.version_id;
  if not found then
    raise exception 'La versión del plan no existe.'
      using errcode = 'foreign_key_violation';
  end if;

  if v_version.estado = 'enviada' and not privado.es_administrador() then
    raise exception 'plan_version_enviada: esta versión ya se envió y no se puede cambiar.'
      using errcode = 'check_violation',
            hint = 'Crea la versión siguiente de la misma semana.';
  end if;

  if new.fecha < v_version.semana or new.fecha > v_version.semana + 4 then
    raise exception 'La fecha del bloque debe caer de lunes a viernes de la semana del plan.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger plan_bloques_proteger
  before insert or update or delete on public.plan_bloques
  for each row execute function public.proteger_plan_bloque();

revoke execute on function public.asignar_plan_version()  from public, anon, authenticated;
revoke execute on function public.proteger_plan_version() from public, anon, authenticated;
revoke execute on function public.proteger_plan_bloque()  from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Envío: el único camino de borrador a enviada para la app
-- security definer: se salta RLS, así que revisa por su cuenta el segundo
-- factor, el dueño, el estado y la semana. La hora de envío la pone el trigger
-- proteger_plan_version.
-- -----------------------------------------------------------------------------
create function public.enviar_plan(p_version uuid)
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

  update public.plan_versiones
  set estado = 'enviada'
  where id = p_version;
end;
$$;

revoke execute on function public.enviar_plan(uuid) from public, anon;
grant  execute on function public.enviar_plan(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 4. Seguridad: RLS y permisos mínimos, columna por columna
-- ejecutivo_id, estado, enviada_en y las fechas los pone la base. Sin UPDATE ni
-- DELETE de versiones para la app. version_id de un bloque no se cambia.
-- -----------------------------------------------------------------------------
alter table public.plan_versiones enable row level security;
alter table public.plan_bloques   enable row level security;

revoke all on table public.plan_versiones from anon, authenticated;
revoke all on table public.plan_bloques   from anon, authenticated;

grant select on table public.plan_versiones to authenticated;
grant insert (semana, numero) on table public.plan_versiones to authenticated;

grant select on table public.plan_bloques to authenticated;
grant insert (version_id, fecha, hora, donde, que) on table public.plan_bloques to authenticated;
grant update (fecha, hora, donde, que)             on table public.plan_bloques to authenticated;
grant delete on table public.plan_bloques to authenticated;


-- -----------------------------------------------------------------------------
-- 5. Políticas
-- Lectura con el mismo criterio que prospectos y proyecciones: el dueño, su
-- gerente por la cadena de mando y el Director Regional de su organización.
-- -----------------------------------------------------------------------------
create policy "plan_versiones: leer según rol y cadena de mando"
  on public.plan_versiones
  for select
  to authenticated
  using (
    ejecutivo_id = (select privado.usuario_actual_id())
    or ejecutivo_id in (
      select privado.subordinados(yo.id)
      from privado.usuario_actual() yo
      where yo.rol = 'GERENTE'
    )
    or (
      exists (
        select 1
        from privado.usuario_actual() yo
        where yo.rol = 'DIRECTOR_REGIONAL'
      )
      and ejecutivo_id in (select privado.usuarios_de_mi_organizacion())
    )
  );

create policy "plan_versiones: crear las propias"
  on public.plan_versiones
  for insert
  to authenticated
  with check ( ejecutivo_id = (select privado.usuario_actual_id()) );

-- Un bloque se ve si se ve su versión (la política de versiones decide).
create policy "plan_bloques: leer si se ve su versión"
  on public.plan_bloques
  for select
  to authenticated
  using (
    exists (select 1 from public.plan_versiones v where v.id = version_id)
  );

create policy "plan_bloques: crear en las versiones propias"
  on public.plan_bloques
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  );

create policy "plan_bloques: editar en las versiones propias"
  on public.plan_bloques
  for update
  to authenticated
  using (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  )
  with check (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  );

create policy "plan_bloques: borrar en las versiones propias"
  on public.plan_bloques
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.plan_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  );

-- Segundo factor obligatorio, como en mfa_aal2.
create policy "plan_versiones: exigir segundo factor (aal2)"
  on public.plan_versiones
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "plan_bloques: exigir segundo factor (aal2)"
  on public.plan_bloques
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );
