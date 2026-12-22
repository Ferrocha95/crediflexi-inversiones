-- =============================================================================
-- Decisión h: pasar un prospecto a cliente, y folio por organización.
-- Plan: C:\dev\informes\cartera_propia_tramo7_plan.md (§2) y
-- C:\dev\informes\cartera_propia_tramo7_verde_plan.md (V-2, §3).
-- Decisiones de Fernando del 21/12/2026: P-1, P-1b, P-2, P-3, D-0, D-3, D-4.
--
-- 1. cartera_clientes.organizacion_id: columna nula, relleno desde la
--    organización del ejecutivo, comprobación que se detiene si queda alguna
--    fila sin organización, y solo después not null. La pone la base al dar de
--    alta; nadie la manda ni la cambia.
-- 2. Folio por organización: un contador por organización que arranca en el
--    mayor folio que ya existe en ella y no se reinicia (se admiten huecos).
--    En la base el folio sigue siendo el número como texto; CAR- es solo de
--    pantalla. La secuencia cartera_folio_seq se conserva, ya sin usarse.
--    La unicidad pasa de (folio) a (organizacion_id, folio).
-- 3. prospectos.convertido_en y prospectos.cliente_id: solo los escribe la
--    función de conversión; nadie más, ni la llave de servicio.
-- 4. public.pasar_prospecto_a_cliente: en una transacción crea el cliente con
--    su primera inversión y marca el prospecto.
-- 5. Política de alta «cartera_clientes: crear los propios» reescrita con la
--    organización. Las de lectura, edición y segundo factor no cambian.
-- 6. privado.cliente_tiene_origen: solo lectura, para «Origen no visible».
--
-- No modifica ninguna migración anterior. Datos sintéticos en desarrollo.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. cartera_clientes.organizacion_id, en tres pasos
-- -----------------------------------------------------------------------------

-- Paso 1: la columna nace nula, para poder rellenarla.
alter table public.cartera_clientes add column organizacion_id uuid references public.organizaciones (id) on delete restrict;

comment on column public.cartera_clientes.organizacion_id is
  'Organización del ejecutivo dueño al dar de alta. La pone la base y no cambia.';

-- Paso 2: relleno con la organización de la sucursal del ejecutivo.
update public.cartera_clientes c
set organizacion_id = s.organizacion_id
from public.usuarios u
join public.sucursales s on s.id = u.sucursal_id
where u.id = c.ejecutivo_id;

-- Paso 3: si alguna fila quedó sin organización, se detiene aquí y no aplica
-- nada (la migración es una sola transacción).
do $$
declare
  v_sin_organizacion bigint;
begin
  select count(*) into v_sin_organizacion
  from public.cartera_clientes
  where organizacion_id is null;

  if v_sin_organizacion > 0 then
    raise exception 'No se pudo asignar organización a % cliente(s) de la cartera propia.', v_sin_organizacion
      using errcode = 'check_violation',
            detail = 'Su ejecutivo no tiene sucursal, o su sucursal no tiene organización.',
            hint = 'Revisa la sucursal de los ejecutivos de esos clientes y vuelve a aplicar la migración.';
  end if;
end;
$$;

-- Paso 4: solo después del relleno.
alter table public.cartera_clientes alter column organizacion_id set not null;


-- -----------------------------------------------------------------------------
-- 2. Folio por organización
-- -----------------------------------------------------------------------------

-- Último número usado de cada organización. Solo la usa la base.
create table privado.cartera_folio_contador (
  organizacion_id uuid   primary key references public.organizaciones (id) on delete cascade,
  ultimo_folio    bigint not null check (ultimo_folio >= 0)
);

revoke all on table privado.cartera_folio_contador from public, anon, authenticated, service_role;

-- Arranque: el mayor folio que ya existe en cada organización, para no repetir
-- nunca un número que la secuencia global ya asignó.
insert into privado.cartera_folio_contador (organizacion_id, ultimo_folio)
select organizacion_id, max(folio::bigint)
from public.cartera_clientes
group by organizacion_id;

-- El folio ya no sale de la secuencia global (un valor por omisión no puede
-- leer la organización): lo pone el disparador de alta. La secuencia se
-- conserva y no se reinicia.
alter table public.cartera_clientes alter column folio drop default;

-- Unicidad por organización: dos organizaciones pueden tener el mismo número.
alter table public.cartera_clientes drop constraint cartera_clientes_folio_key;
alter table public.cartera_clientes
  add constraint cartera_clientes_organizacion_folio_key unique (organizacion_id, folio);

-- Alta: la organización sale del ejecutivo y el folio del contador de esa
-- organización. Lo que se mande en esas dos columnas se ignora (además, nadie
-- tiene permiso de mandarlas). Un solo disparador, para que el orden sea fijo.
create function privado.asignar_organizacion_y_folio_cartera()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid;
  v_folio        bigint;
begin
  select s.organizacion_id
  into v_organizacion
  from public.usuarios u
  join public.sucursales s on s.id = u.sucursal_id
  where u.id = new.ejecutivo_id;

  if v_organizacion is null then
    raise exception 'No se puede dar de alta al cliente: tu usuario no está activo o no tiene organización.'
      using errcode = 'insufficient_privilege',
            hint = 'Revisa que tu usuario esté activo y tenga una sucursal asignada, y vuelve a intentar.';
  end if;

  -- La fila del contador queda bloqueada hasta el fin de la transacción: dos
  -- altas de la misma organización se esperan y nunca toman el mismo número.
  insert into privado.cartera_folio_contador as c (organizacion_id, ultimo_folio)
  values (v_organizacion, 1)
  on conflict (organizacion_id) do update set ultimo_folio = c.ultimo_folio + 1
  returning c.ultimo_folio into v_folio;

  new.organizacion_id := v_organizacion;
  new.folio := v_folio::text;
  return new;
end;
$$;

revoke execute on function privado.asignar_organizacion_y_folio_cartera() from public, anon, authenticated, service_role;

create trigger cartera_clientes_asignar_organizacion_y_folio
  before insert on public.cartera_clientes
  for each row execute function privado.asignar_organizacion_y_folio_cartera();

-- Nadie cambia la organización de un cliente, ni el administrador. Se dispara
-- aunque el valor no cambie.
create function privado.impedir_cambiar_organizacion_cartera()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'No se puede cambiar la organización de un cliente.'
    using errcode = 'insufficient_privilege',
          hint = 'La organización la pone la base al dar de alta al cliente y no cambia.';
end;
$$;

revoke execute on function privado.impedir_cambiar_organizacion_cartera() from public, anon, authenticated, service_role;

create trigger cartera_clientes_impedir_cambiar_organizacion
  before update of organizacion_id on public.cartera_clientes
  for each row execute function privado.impedir_cambiar_organizacion_cartera();

-- Sin grant de organizacion_id ni de folio en insert o update: los grants por
-- columna de 20261216120000_cartera_propia.sql no los incluyen, y aquí no se
-- agregan.


-- -----------------------------------------------------------------------------
-- 3. Conversión en prospectos
-- -----------------------------------------------------------------------------

alter table public.prospectos add column convertido_en timestamptz;
alter table public.prospectos add column cliente_id uuid unique references public.cartera_clientes (id) on delete restrict;

comment on column public.prospectos.convertido_en is
  'Nulo = no convertido. Lo pone public.pasar_prospecto_a_cliente y no cambia.';
comment on column public.prospectos.cliente_id is
  'Cliente de la cartera propia que salió de este prospecto. Uno a lo más.';

-- Solo public.pasar_prospecto_a_cliente escribe estas columnas: activa el
-- permiso local de su transacción (crediflexi.conversion) antes del update.
-- Nadie más, ni la llave de servicio (que tiene permisos de tabla sobre
-- prospectos). El disparador de update se dispara aunque el valor no cambie.
create function privado.proteger_conversion_prospecto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('crediflexi.conversion', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' and new.convertido_en is null and new.cliente_id is null then
    return new;
  end if;
  raise exception 'No se puede marcar ni desmarcar a mano un prospecto como convertido.'
    using errcode = 'insufficient_privilege',
          hint = 'Usa «Pasar a cliente» en el Pipeline.';
end;
$$;

revoke execute on function privado.proteger_conversion_prospecto() from public, anon, authenticated, service_role;

create trigger prospectos_proteger_conversion_alta
  before insert on public.prospectos
  for each row execute function privado.proteger_conversion_prospecto();

create trigger prospectos_proteger_conversion
  before update of convertido_en, cliente_id on public.prospectos
  for each row execute function privado.proteger_conversion_prospecto();

-- authenticated conserva sus grants por columna de 20261005120000_prospectos.sql
-- (sin las dos columnas nuevas); su select de tabla le deja leerlas.


-- -----------------------------------------------------------------------------
-- 4. Pasar un prospecto a cliente
-- -----------------------------------------------------------------------------

-- security definer: la RLS no aplica dentro, así que la función revisa todo:
-- segundo factor, usuario activo, rol con cartera, dueño del prospecto, y que
-- no esté archivado ni convertido. Todo o nada: cualquier error deshace el
-- cliente, la inversión, el historial y la marca.
create function public.pasar_prospecto_a_cliente(
  p_prospecto         uuid,
  p_monto             numeric,
  p_fecha_vencimiento date,
  p_fecha_deposito    date default null
)
returns table (cliente_id uuid, folio text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_yo        public.usuarios;
  v_prospecto public.prospectos;
  v_cliente   uuid;
  v_folio     text;
begin
  if coalesce((select auth.jwt()->>'aal'), '') <> 'aal2' then
    raise exception 'Para pasar un prospecto a cliente necesitas entrar con tu segundo factor.'
      using errcode = 'insufficient_privilege',
            hint = 'Cierra sesión y vuelve a entrar con tu código de verificación.';
  end if;

  select * into v_yo from privado.usuario_actual();
  if not found then
    raise exception 'Tu sesión no es válida o tu usuario no está activo.'
      using errcode = 'insufficient_privilege',
            hint = 'Vuelve a entrar; si sigue igual, avisa a quien administra el sistema.';
  end if;

  if not (select privado.puede_escribir_cartera()) then
    raise exception 'Solo los ejecutivos y los externos tienen clientes propios.'
      using errcode = 'insufficient_privilege',
            hint = 'Pide al ejecutivo dueño del prospecto que lo pase a cliente.';
  end if;

  select * into v_prospecto
  from public.prospectos p
  where p.id = p_prospecto
  for update;

  -- Mismo mensaje si no existe o no es suyo: no revela prospectos ajenos.
  if not found or v_prospecto.ejecutivo_id <> v_yo.id then
    raise exception 'Solo el dueño puede pasar este prospecto a cliente.'
      using errcode = 'insufficient_privilege',
            hint = 'Revisa que el prospecto sea tuyo y recarga la página.';
  end if;

  if v_prospecto.archivado_en is not null then
    raise exception 'El prospecto está archivado: restáuralo antes de pasarlo a cliente.'
      using errcode = 'check_violation';
  end if;

  if v_prospecto.convertido_en is not null then
    raise exception 'Este prospecto ya fue convertido en cliente.'
      using errcode = 'check_violation',
            hint = 'Búscalo en el filtro Convertidos del Pipeline o en Clientes.';
  end if;

  -- Copia el nombre y el contacto (como teléfono); nada más. La organización y
  -- el folio los pone su disparador; el historial ALTA, el suyo.
  insert into public.cartera_clientes (ejecutivo_id, nombre, telefono, notas)
  values (v_yo.id, v_prospecto.nombre, v_prospecto.contacto, '')
  returning id, folio into v_cliente, v_folio;

  insert into public.cartera_inversiones (cliente_id, monto, fecha_vencimiento, fecha_deposito)
  values (v_cliente, p_monto, p_fecha_vencimiento, p_fecha_deposito);

  perform set_config('crediflexi.conversion', 'on', true);
  update public.prospectos
  set convertido_en = now(),
      cliente_id = v_cliente
  where id = p_prospecto;
  perform set_config('crediflexi.conversion', 'off', true);

  cliente_id := v_cliente;
  folio := v_folio;
  return next;
end;
$$;

comment on function public.pasar_prospecto_a_cliente(uuid, numeric, date, date) is
  'Decisión h: pasa un prospecto propio a cliente de la cartera propia con su primera inversión (MXN), en una transacción. Devuelve el id y el folio del cliente.';

revoke execute on function public.pasar_prospecto_a_cliente(uuid, numeric, date, date)
  from public, anon, service_role;
grant execute on function public.pasar_prospecto_a_cliente(uuid, numeric, date, date)
  to authenticated;


-- -----------------------------------------------------------------------------
-- 5. Política de alta reescrita (antes en 20261216120000_cartera_propia.sql:331)
-- -----------------------------------------------------------------------------

-- Con check se revisa después de los disparadores before insert: la
-- organización ya es la del ejecutivo. Segunda barrera: debe ser la del usuario.
drop policy "cartera_clientes: crear los propios" on public.cartera_clientes;

create policy "cartera_clientes: crear los propios"
  on public.cartera_clientes
  for insert
  to authenticated
  with check (
    ejecutivo_id = (select privado.usuario_actual_id())
    and (select privado.puede_escribir_cartera())
    and organizacion_id = (select privado.organizacion_actual_id())
  );


-- -----------------------------------------------------------------------------
-- 6. ¿El cliente viene de un prospecto? (decisión D-4)
-- -----------------------------------------------------------------------------

-- Solo responde sobre un cliente que quien consulta puede leer, con segundo
-- factor, como la RLS de cartera_clientes; para los demás responde false. No revela ningún dato del prospecto.
create function privado.cliente_tiene_origen(p_cliente uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.cartera_clientes c
    join public.prospectos p on p.cliente_id = c.id
    where c.id = p_cliente
      and (select auth.jwt()->>'aal') = 'aal2'
      and privado.puede_leer_cartera_de(c.ejecutivo_id)
  );
$$;

revoke execute on function privado.cliente_tiene_origen(uuid) from public, anon, service_role;
grant execute on function privado.cliente_tiene_origen(uuid) to authenticated;
