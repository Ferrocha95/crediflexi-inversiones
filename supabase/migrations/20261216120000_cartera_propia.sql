-- =============================================================================
-- Rebanada 7, tramo 2: cartera propia (mini CRM de clientes del ejecutivo).
-- Plan: C:\dev\informes\cartera_propia_plan.md §2, §3, §4 y §8.
--
-- Decisiones de Fernando (16/12/2026):
--   - Solo EJECUTIVO y EXTERNO tienen clientes propios: crean, editan y
--     archivan los suyos. GERENTE y DIRECTOR_REGIONAL leen los clientes de su
--     cadena de mando (jefe_id, privado.subordinados); no crean, no editan ni
--     archivan. El director no ve toda la organización: solo su cadena.
--   - Nadie borra: se archiva. Nadie cambia ejecutivo_id de un cliente ni
--     cliente_id de una inversión directamente, ni el dueño ni el administrador:
--     ninguno tiene permiso de update sobre esas columnas (42501). Solo la
--     importación aprobada (tramo 8) cambiará el ejecutivo, con historial. Los
--     disparadores son la segunda barrera.
--   - El folio lo asigna la base con una secuencia, not null y único. Nadie lo
--     manda ni lo edita. Su formato visible está por confirmar: por ahora es el
--     número de la secuencia.
--   - El historial de ejecutivo siempre dice quién (cambiado_por) o por qué
--     (motivo, obligatorio cuando cambiado_por está vacío porque el cambio lo
--     hizo un proceso del sistema, sin usuario de sesión).
--   - Solo datos básicos: nada de RFC, CURP, CLABE, cuentas, tarjetas,
--     identificaciones, domicilio, nacimiento, correo, actividad económica ni
--     PEP. Las notas se quedan en la app y pasan por la misma guardia que los
--     prospectos (privado.parece_dato_sensible).
--   - Moneda: solo MXN (sin columna). La inversión cuenta como captada cuando
--     tiene fecha de depósito.
--   - Todo exige el segundo factor (aal2). Un usuario inactivo no obtiene fila
--     de privado.usuario_actual(): no lee ni escribe.
--
-- Fuera de esta migración (decisiones abiertas o de otros tramos): el catálogo
-- de estatus, «por renovar» como columna, el formato visible del folio, la
-- tabla de correspondencia de ejecutivos y la función de importación.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Folio
-- -----------------------------------------------------------------------------
create sequence public.cartera_folio_seq as bigint;

comment on sequence public.cartera_folio_seq is
  'Folio interno de cartera_clientes. Nunca se reutiliza, ni si el cliente se archiva.';


-- -----------------------------------------------------------------------------
-- 2. Tablas
-- -----------------------------------------------------------------------------
create table public.cartera_clientes (
  id             uuid        primary key default gen_random_uuid(),
  ejecutivo_id   uuid        not null default privado.usuario_actual_id()
                             references public.usuarios (id) on delete restrict,
  folio          text        not null unique
                             default (nextval('public.cartera_folio_seq'::regclass))::text,
  nombre         text        not null,
  telefono       text        not null,
  notas          text        not null default '',
  archivado_en   timestamptz,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),

  constraint cartera_clientes_nombre_no_vacio check (btrim(nombre) <> ''),
  constraint cartera_clientes_nombre_largo    check (char_length(nombre) <= 150),
  constraint cartera_clientes_telefono        check (telefono ~ '^[0-9]{10}$'),
  constraint cartera_clientes_notas_largo     check (char_length(notas) <= 1000),
  -- Igual que en prospectos: nombre y notas se revisan juntos.
  constraint cartera_clientes_sin_dato_sensible
    check (privado.parece_dato_sensible(nombre || ' ' || notas) is null)
);

comment on table public.cartera_clientes is
  'Cartera propia: clientes de cada EJECUTIVO o EXTERNO. Solo nombre, teléfono y notas; sin datos bancarios ni de identidad.';

create index cartera_clientes_ejecutivo_idx on public.cartera_clientes (ejecutivo_id, archivado_en);

create table public.cartera_inversiones (
  id                uuid          primary key default gen_random_uuid(),
  cliente_id        uuid          not null references public.cartera_clientes (id) on delete restrict,
  monto             numeric(14,2) not null,
  fecha_vencimiento date          not null,
  -- Decisión a: la inversión cuenta como captada cuando entra el depósito.
  fecha_deposito    date,
  archivado_en      timestamptz,
  creado_en         timestamptz   not null default now(),
  actualizado_en    timestamptz   not null default now(),

  constraint cartera_inversiones_monto_positivo check (monto > 0)
);

comment on table public.cartera_inversiones is
  'Inversiones de la cartera propia, en MXN. No guarda ejecutivo_id: lo hereda del cliente.';

create index cartera_inversiones_cliente_idx     on public.cartera_inversiones (cliente_id);
create index cartera_inversiones_vencimiento_idx on public.cartera_inversiones (fecha_vencimiento)
  where archivado_en is null;

create table public.cartera_historial_ejecutivo (
  id                    uuid        primary key default gen_random_uuid(),
  cliente_id            uuid        not null references public.cartera_clientes (id) on delete restrict,
  ejecutivo_anterior_id uuid        references public.usuarios (id) on delete restrict,
  ejecutivo_nuevo_id    uuid        not null references public.usuarios (id) on delete restrict,
  origen                text        not null,
  cambiado_por          uuid        references public.usuarios (id) on delete restrict,
  motivo                text,
  cambiado_en           timestamptz not null default now(),

  constraint cartera_historial_origen check (origen in ('ALTA', 'IMPORTACION')),
  -- Siempre dice quién o por qué.
  constraint cartera_historial_quien_o_motivo
    check (cambiado_por is not null or (motivo is not null and btrim(motivo) <> ''))
);

comment on table public.cartera_historial_ejecutivo is
  'Historial de ejecutivo de cada cliente de la cartera propia. Solo inserción, desde la base. cambiado_por vacío solo con motivo de sistema.';

create index cartera_historial_cliente_idx on public.cartera_historial_ejecutivo (cliente_id);


-- -----------------------------------------------------------------------------
-- 3. Funciones de acceso
-- -----------------------------------------------------------------------------

-- ¿El usuario actual lee la cartera de p_ejecutivo? El dueño, si tiene cartera
-- (EJECUTIVO o EXTERNO); o GERENTE y DIRECTOR_REGIONAL, si p_ejecutivo está en
-- su cadena de mando.
create function privado.puede_leer_cartera_de(p_ejecutivo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from privado.usuario_actual() yo
    where (yo.id = p_ejecutivo and yo.rol in ('EJECUTIVO', 'EXTERNO'))
       or (yo.rol in ('GERENTE', 'DIRECTOR_REGIONAL')
           and p_ejecutivo in (select privado.subordinados(yo.id)))
  );
$$;

-- ¿El usuario actual tiene cartera propia? Solo EJECUTIVO y EXTERNO. La
-- bandera Sistemas no concede nada aquí.
create function privado.puede_escribir_cartera()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from privado.usuario_actual() yo
    where yo.rol in ('EJECUTIVO', 'EXTERNO')
  );
$$;

revoke execute on function privado.puede_leer_cartera_de(uuid) from public, anon;
revoke execute on function privado.puede_escribir_cartera()    from public, anon;
grant  execute on function privado.puede_leer_cartera_de(uuid) to authenticated;
grant  execute on function privado.puede_escribir_cartera()    to authenticated;


-- -----------------------------------------------------------------------------
-- 4. Disparadores
-- -----------------------------------------------------------------------------
create trigger cartera_clientes_fijar_actualizado_en
  before update on public.cartera_clientes
  for each row execute function public.fijar_actualizado_en();

create trigger cartera_inversiones_fijar_actualizado_en
  before update on public.cartera_inversiones
  for each row execute function public.fijar_actualizado_en();

create trigger cartera_clientes_fijar_archivado_en
  before update of archivado_en on public.cartera_clientes
  for each row execute function public.fijar_archivado_en();

create trigger cartera_inversiones_fijar_archivado_en
  before update of archivado_en on public.cartera_inversiones
  for each row execute function public.fijar_archivado_en();

-- Segunda barrera: la primera es que nadie tiene update sobre ejecutivo_id ni
-- folio. La importación aprobada (tramo 8) tendrá su propio camino.
create function privado.impedir_reasignar_cliente_cartera()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ejecutivo_id is distinct from old.ejecutivo_id then
    raise exception 'No se puede cambiar el ejecutivo de un cliente.'
      using errcode = 'check_violation',
            hint = 'El ejecutivo de un cliente solo cambia con una importación aprobada.';
  end if;
  if new.folio is distinct from old.folio then
    raise exception 'No se puede cambiar el folio de un cliente.'
      using errcode = 'check_violation',
            hint = 'El folio lo asigna la base al dar de alta al cliente y no cambia.';
  end if;
  return new;
end;
$$;

create trigger cartera_clientes_impedir_reasignar
  before update of ejecutivo_id, folio on public.cartera_clientes
  for each row execute function privado.impedir_reasignar_cliente_cartera();

create function privado.impedir_mover_inversion_cartera()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.cliente_id is distinct from old.cliente_id then
    raise exception 'No se puede mover una inversión a otro cliente.'
      using errcode = 'check_violation',
            hint = 'Archiva la inversión y regístrala en el cliente correcto.';
  end if;
  return new;
end;
$$;

create trigger cartera_inversiones_impedir_mover
  before update of cliente_id on public.cartera_inversiones
  for each row execute function privado.impedir_mover_inversion_cartera();

-- Alta en el historial. Con usuario de sesión, cambiado_por es ese usuario;
-- sin él (llave de servicio o SQL), queda vacío y se anota el motivo.
create function privado.historial_alta_cliente_cartera()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quien uuid := privado.usuario_actual_id();
begin
  insert into public.cartera_historial_ejecutivo
    (cliente_id, ejecutivo_anterior_id, ejecutivo_nuevo_id, origen, cambiado_por, motivo)
  values
    (new.id, null, new.ejecutivo_id, 'ALTA', v_quien,
     case when v_quien is null
          then 'Alta hecha por un proceso del sistema, sin usuario de sesión.'
     end);
  return new;
end;
$$;

create trigger cartera_clientes_historial_alta
  after insert on public.cartera_clientes
  for each row execute function privado.historial_alta_cliente_cartera();

-- El historial es solo de inserción, como la bitácora de cuentas.
create function privado.impedir_editar_historial_cartera()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'El historial de ejecutivo no se puede editar.'
    using errcode = 'check_violation',
          hint = 'El historial es solo de inserción.';
end;
$$;

create trigger cartera_historial_impedir_editar
  before update on public.cartera_historial_ejecutivo
  for each row execute function privado.impedir_editar_historial_cartera();

revoke execute on function privado.impedir_reasignar_cliente_cartera() from public, anon, authenticated;
revoke execute on function privado.impedir_mover_inversion_cartera()   from public, anon, authenticated;
revoke execute on function privado.historial_alta_cliente_cartera()    from public, anon, authenticated;
revoke execute on function privado.impedir_editar_historial_cartera()  from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 5. Permisos mínimos
-- Supabase da todos los permisos a anon, authenticated y service_role en cada
-- tabla nueva: se quitan y se dan solo los necesarios, columna por columna.
--   - Nadie tiene update sobre ejecutivo_id, folio ni cliente_id; nadie manda
--     el folio. id, creado_en y actualizado_en los pone la base.
--   - authenticated no tiene delete: se archiva.
--   - service_role (el administrador) inserta con ejecutivo_id explícito para
--     preparar datos, y borra solo para limpiar pruebas.
-- -----------------------------------------------------------------------------
revoke all on sequence public.cartera_folio_seq from public, anon, authenticated, service_role;
grant usage on sequence public.cartera_folio_seq to authenticated, service_role;

alter table public.cartera_clientes            enable row level security;
alter table public.cartera_inversiones         enable row level security;
alter table public.cartera_historial_ejecutivo enable row level security;

revoke all on table public.cartera_clientes            from anon, authenticated, service_role;
revoke all on table public.cartera_inversiones         from anon, authenticated, service_role;
revoke all on table public.cartera_historial_ejecutivo from anon, authenticated, service_role;

grant select on table public.cartera_clientes to authenticated, service_role;
grant insert (ejecutivo_id, nombre, telefono, notas)
  on table public.cartera_clientes to authenticated;
grant insert (ejecutivo_id, nombre, telefono, notas, archivado_en)
  on table public.cartera_clientes to service_role;
grant update (nombre, telefono, notas, archivado_en)
  on table public.cartera_clientes to authenticated, service_role;
grant delete on table public.cartera_clientes to service_role;

grant select on table public.cartera_inversiones to authenticated, service_role;
grant insert (cliente_id, monto, fecha_vencimiento, fecha_deposito)
  on table public.cartera_inversiones to authenticated;
grant insert (cliente_id, monto, fecha_vencimiento, fecha_deposito, archivado_en)
  on table public.cartera_inversiones to service_role;
grant update (monto, fecha_vencimiento, fecha_deposito, archivado_en)
  on table public.cartera_inversiones to authenticated, service_role;
grant delete on table public.cartera_inversiones to service_role;

grant select on table public.cartera_historial_ejecutivo to authenticated, service_role;
grant delete on table public.cartera_historial_ejecutivo to service_role;


-- -----------------------------------------------------------------------------
-- 6. Políticas
-- -----------------------------------------------------------------------------
create policy "cartera_clientes: leer la propia y la de la cadena"
  on public.cartera_clientes
  for select
  to authenticated
  using ( (select privado.puede_leer_cartera_de(ejecutivo_id)) );

create policy "cartera_clientes: crear los propios"
  on public.cartera_clientes
  for insert
  to authenticated
  with check (
    ejecutivo_id = (select privado.usuario_actual_id())
    and (select privado.puede_escribir_cartera())
  );

create policy "cartera_clientes: editar los propios"
  on public.cartera_clientes
  for update
  to authenticated
  using (
    ejecutivo_id = (select privado.usuario_actual_id())
    and (select privado.puede_escribir_cartera())
  )
  with check (
    ejecutivo_id = (select privado.usuario_actual_id())
    and (select privado.puede_escribir_cartera())
  );

-- La inversión hereda la lectura del cliente (la RLS de cartera_clientes se
-- aplica dentro de la subconsulta).
create policy "cartera_inversiones: leer si se ve su cliente"
  on public.cartera_inversiones
  for select
  to authenticated
  using ( exists (select 1 from public.cartera_clientes c where c.id = cliente_id) );

create policy "cartera_inversiones: crear en los clientes propios activos"
  on public.cartera_inversiones
  for insert
  to authenticated
  with check (
    (select privado.puede_escribir_cartera())
    and exists (
      select 1 from public.cartera_clientes c
      where c.id = cliente_id
        and c.ejecutivo_id = (select privado.usuario_actual_id())
        and c.archivado_en is null
    )
  );

create policy "cartera_inversiones: editar en los clientes propios activos"
  on public.cartera_inversiones
  for update
  to authenticated
  using (
    (select privado.puede_escribir_cartera())
    and exists (
      select 1 from public.cartera_clientes c
      where c.id = cliente_id
        and c.ejecutivo_id = (select privado.usuario_actual_id())
        and c.archivado_en is null
    )
  )
  with check (
    (select privado.puede_escribir_cartera())
    and exists (
      select 1 from public.cartera_clientes c
      where c.id = cliente_id
        and c.ejecutivo_id = (select privado.usuario_actual_id())
        and c.archivado_en is null
    )
  );

create policy "cartera_historial_ejecutivo: leer si se ve el cliente"
  on public.cartera_historial_ejecutivo
  for select
  to authenticated
  using ( exists (select 1 from public.cartera_clientes c where c.id = cliente_id) );

-- Segundo factor obligatorio, como en mfa_aal2.
create policy "cartera_clientes: exigir segundo factor (aal2)"
  on public.cartera_clientes
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "cartera_inversiones: exigir segundo factor (aal2)"
  on public.cartera_inversiones
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "cartera_historial_ejecutivo: exigir segundo factor (aal2)"
  on public.cartera_historial_ejecutivo
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );
