-- =============================================================================
-- Migración: proyecciones
-- Rebanada 1, «Proyección guardada» del plan semanal
-- (plan: C:\dev\informes\rebanada1_proyeccion_guardada.md; decisiones de
-- Fernando del 10/12/2026).
--
-- Cada semana de un ejecutivo es una VERSIÓN (borrador o enviada) con sus
-- FILAS: inversionista (un prospecto del pipeline del dueño), fecha de lunes a
-- viernes de esa semana, cantidad > 0 y % de cierre de 0 a 100 de 10 en 10.
--
-- Quién hace qué:
--   - Solo el DUEÑO escribe (crea versiones y agrega, edita o borra filas).
--   - Su gerente (cadena de mando) y el Director Regional de su organización
--     solo LEEN. La edición del gerente y del director es la rebanada 4.
--   - La bandera Sistemas no da acceso.
--   - Todo exige el segundo factor (aal2), como las demás tablas.
-- Una versión enviada se congela para los usuarios de la app: no se le agregan,
-- editan ni borran filas, no regresa a borrador y no cambia de semana. Para
-- cambiarla se crea la versión siguiente. El administrador (service_role) no
-- tiene ese candado, solo para poder borrar los datos de prueba.
-- En esta rebanada nada marca una versión como enviada; eso llega con el Envío
-- del viernes (rebanada 3).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tablas
-- -----------------------------------------------------------------------------
create table public.proyeccion_versiones (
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
  constraint proyeccion_versiones_semana_lunes
    check (extract(isodow from semana) = 1),
  constraint proyeccion_versiones_numero_positivo
    check (numero >= 1),
  constraint proyeccion_versiones_estado_valido
    check (estado in ('borrador', 'enviada')),
  constraint proyeccion_versiones_enviada_con_hora
    check ((estado = 'enviada') = (enviada_en is not null)),
  constraint proyeccion_versiones_numero_unico
    unique (ejecutivo_id, semana, numero)
);

-- A lo más un borrador por persona y semana.
create unique index proyeccion_versiones_un_borrador
  on public.proyeccion_versiones (ejecutivo_id, semana)
  where estado = 'borrador';

comment on table public.proyeccion_versiones is
  'Proyección semanal de un ejecutivo, por versión. Una versión enviada no cambia: se crea la siguiente.';

create table public.proyeccion_filas (
  id             uuid          primary key default gen_random_uuid(),
  version_id     uuid          not null
                               references public.proyeccion_versiones (id) on delete cascade,
  -- El inversionista: un prospecto del dueño. No hay columna de nombre.
  prospecto_id   uuid          not null
                               references public.prospectos (id) on delete restrict,
  fecha          date          not null,
  -- Sin mínimo ni máximo de negocio; 12 dígitos enteros es el límite técnico.
  cantidad       numeric(14,2) not null,
  -- En puntos: 40 = 40%.
  cierre         numeric(5,2)  not null,
  creado_en      timestamptz   not null default now(),
  actualizado_en timestamptz   not null default now(),
  constraint proyeccion_filas_cantidad_positiva
    check (cantidad > 0),
  constraint proyeccion_filas_cierre_de_10_en_10
    check (cierre between 0 and 100 and mod(cierre, 10) = 0)
);

create index proyeccion_filas_version_idx   on public.proyeccion_filas (version_id);
create index proyeccion_filas_prospecto_idx on public.proyeccion_filas (prospecto_id);

comment on column public.proyeccion_filas.cierre is
  'Porcentaje de cierre en puntos (40 = 40%). Las opciones de la pantalla salen de la semilla (plan_semanal).';


-- -----------------------------------------------------------------------------
-- 2. Triggers
-- -----------------------------------------------------------------------------
create trigger proyeccion_versiones_fijar_actualizado_en
  before update on public.proyeccion_versiones
  for each row execute function public.fijar_actualizado_en();

create trigger proyeccion_filas_fijar_actualizado_en
  before update on public.proyeccion_filas
  for each row execute function public.fijar_actualizado_en();

-- ¿La petición viene del administrador (service_role)? Solo él se salta el
-- congelado, para limpiar los datos de prueba. Se lee del JWT de la petición,
-- que no cambia dentro de un borrado en cascada.
create function privado.es_administrador()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()->>'role'), '') = 'service_role';
$$;

-- Versiones: una enviada no regresa a borrador ni cambia de semana; nadie la
-- cambia de dueño. La hora de envío la pone la base.
-- security definer: el administrador (service_role) no tiene uso del esquema
-- privado, y este trigger también corre cuando él actualiza una versión.
create function public.proteger_proyeccion_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ejecutivo_id is distinct from old.ejecutivo_id then
    raise exception 'No se puede cambiar el dueño de una proyección.'
      using errcode = 'check_violation';
  end if;
  if not privado.es_administrador() then
    if old.estado = 'enviada' then
      raise exception 'proyeccion_version_enviada: esta versión ya se envió y no se puede cambiar.'
        using errcode = 'check_violation',
              hint = 'Crea la versión siguiente de la misma semana.';
    end if;
    if new.semana is distinct from old.semana then
      raise exception 'No se puede cambiar la semana de una proyección.'
        using errcode = 'check_violation';
    end if;
  end if;
  if new.estado = 'enviada' and old.estado = 'borrador' then
    new.enviada_en := now();
  end if;
  return new;
end;
$$;

create trigger proyeccion_versiones_proteger
  before update on public.proyeccion_versiones
  for each row execute function public.proteger_proyeccion_version();

-- Filas: no se tocan las de una versión enviada; la fecha cae de lunes a
-- viernes de la semana de su versión; el inversionista es un prospecto ACTIVO
-- del dueño de la versión (NO_INTERESADO y repetidos se aceptan). Un prospecto
-- que se archiva después deja su fila en paz: solo se revisa al elegirlo.
-- security definer: lee la versión y el prospecto sin depender de RLS.
create function public.proteger_proyeccion_fila()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.proyeccion_versiones%rowtype;
  v_estado_viejo text;
begin
  if tg_op in ('UPDATE', 'DELETE') and not privado.es_administrador() then
    select estado into v_estado_viejo from public.proyeccion_versiones where id = old.version_id;
    if v_estado_viejo = 'enviada' then
      raise exception 'proyeccion_version_enviada: esta versión ya se envió y no se puede cambiar.'
        using errcode = 'check_violation',
              hint = 'Crea la versión siguiente de la misma semana.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  select * into v_version from public.proyeccion_versiones where id = new.version_id;
  if not found then
    raise exception 'La versión de la proyección no existe.'
      using errcode = 'foreign_key_violation';
  end if;

  if v_version.estado = 'enviada' and not privado.es_administrador() then
    raise exception 'proyeccion_version_enviada: esta versión ya se envió y no se puede cambiar.'
      using errcode = 'check_violation',
            hint = 'Crea la versión siguiente de la misma semana.';
  end if;

  if new.fecha < v_version.semana or new.fecha > v_version.semana + 4 then
    raise exception 'La fecha debe caer de lunes a viernes de la semana de la proyección.'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' or new.prospecto_id is distinct from old.prospecto_id then
    if not exists (
      select 1
      from public.prospectos p
      where p.id = new.prospecto_id
        and p.ejecutivo_id = v_version.ejecutivo_id
        and p.archivado_en is null
    ) then
      raise exception 'El inversionista debe ser un prospecto activo del pipeline del dueño de la proyección.'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

create trigger proyeccion_filas_proteger
  before insert or update or delete on public.proyeccion_filas
  for each row execute function public.proteger_proyeccion_fila();

revoke execute on function public.proteger_proyeccion_version() from public, anon, authenticated;
revoke execute on function public.proteger_proyeccion_fila()    from public, anon, authenticated;
-- Solo la usan los dos triggers (security definer).
revoke execute on function privado.es_administrador()           from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Seguridad: RLS y permisos mínimos, columna por columna
-- ejecutivo_id, estado (al crear), enviada_en y las fechas las pone la base.
-- Sin DELETE de versiones para la app. version_id de una fila no se cambia.
-- -----------------------------------------------------------------------------
alter table public.proyeccion_versiones enable row level security;
alter table public.proyeccion_filas     enable row level security;

revoke all on table public.proyeccion_versiones from anon, authenticated;
revoke all on table public.proyeccion_filas     from anon, authenticated;

grant select on table public.proyeccion_versiones to authenticated;
grant insert (semana, numero) on table public.proyeccion_versiones to authenticated;
grant update (semana, estado) on table public.proyeccion_versiones to authenticated;

grant select on table public.proyeccion_filas to authenticated;
grant insert (version_id, prospecto_id, fecha, cantidad, cierre) on table public.proyeccion_filas to authenticated;
grant update (prospecto_id, fecha, cantidad, cierre)             on table public.proyeccion_filas to authenticated;
grant delete on table public.proyeccion_filas to authenticated;


-- -----------------------------------------------------------------------------
-- 4. Políticas
-- Lectura con el mismo criterio que prospectos: el dueño, su gerente por la
-- cadena de mando y el Director Regional de su organización.
-- -----------------------------------------------------------------------------
create policy "proyeccion_versiones: leer según rol y cadena de mando"
  on public.proyeccion_versiones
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

create policy "proyeccion_versiones: crear las propias"
  on public.proyeccion_versiones
  for insert
  to authenticated
  with check ( ejecutivo_id = (select privado.usuario_actual_id()) );

create policy "proyeccion_versiones: editar las propias"
  on public.proyeccion_versiones
  for update
  to authenticated
  using      ( ejecutivo_id = (select privado.usuario_actual_id()) )
  with check ( ejecutivo_id = (select privado.usuario_actual_id()) );

-- Una fila se ve si se ve su versión (la política de versiones decide).
create policy "proyeccion_filas: leer si se ve su versión"
  on public.proyeccion_filas
  for select
  to authenticated
  using (
    exists (select 1 from public.proyeccion_versiones v where v.id = version_id)
  );

create policy "proyeccion_filas: crear en las versiones propias"
  on public.proyeccion_filas
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  );

create policy "proyeccion_filas: editar en las versiones propias"
  on public.proyeccion_filas
  for update
  to authenticated
  using (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  )
  with check (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  );

create policy "proyeccion_filas: borrar en las versiones propias"
  on public.proyeccion_filas
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.proyeccion_versiones v
      where v.id = version_id
        and v.ejecutivo_id = (select privado.usuario_actual_id())
    )
  );

-- Segundo factor obligatorio, como en mfa_aal2.
create policy "proyeccion_versiones: exigir segundo factor (aal2)"
  on public.proyeccion_versiones
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "proyeccion_filas: exigir segundo factor (aal2)"
  on public.proyeccion_filas
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );
