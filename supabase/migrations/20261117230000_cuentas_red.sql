-- =============================================================================
-- Migración: cuentas_red
-- Plan de la Red de externos (paso 71), R3. Solo estructura y reglas: nadie
-- fuera del administrador escribe todavía (las funciones de escritura para
-- authenticated llegan en R4).
--   1. Bandera Sistemas en usuarios (independiente del rol).
--   2. Historial de rol y patrocinio (usuarios_historial), desde el momento
--      exacto de cada cambio y sin tocar los periodos anteriores.
--   3. Reglas de rol y de la red: solo un Ejecutivo pasa a externo; un externo
--      no vuelve a interno (pregunta 4 abierta); un externo nunca es jefe de un
--      interno; la red es de un solo nivel (H4-a).
--   4. validar_cadena_de_mando como security definer (pendiente c).
--   5. Bitácora de cuentas: solo nombres de campos, nunca valores.
--   6. Solicitudes y autorizaciones del alta de un Director, con el índice
--      único (solicitud_id, autorizado_por).
--   7. RLS, permisos y la política restrictiva de aal2 en las tablas nuevas.
-- Sin btree_gist (V7 sin confirmar en la nube): los periodos no se enciman por
-- un trigger y un índice único parcial (plan B del informe R1).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Bandera Sistemas
-- Se asigna por SQL (pendiente eeeeeee: pantalla sin prioridad).
-- -----------------------------------------------------------------------------
alter table public.usuarios
  add column sistemas boolean not null default false;

comment on column public.usuarios.sistemas is
  'Bandera Sistemas: administra cuentas igual que un Director Regional. Independiente del rol. Se asigna por SQL.';


-- -----------------------------------------------------------------------------
-- Quién hace el cambio (para el historial y la bitácora).
-- usuarios.id de la sesión, aunque esté inactivo; nulo por SQL o con la llave
-- secreta (sin usuario en el token).
-- -----------------------------------------------------------------------------
create function privado.actor_actual()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from public.usuarios u where u.auth_id = (select auth.uid());
$$;

revoke execute on function privado.actor_actual() from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 2. Historial de rol y patrocinio
-- Un periodo por cada combinación de rol y jefe (el jefe de un externo es su
-- patrocinador). jefe_id y cambiado_por no tienen llave foránea: el historial
-- no debe impedir borrar a nadie ni cambiar cuando se borra a alguien.
-- -----------------------------------------------------------------------------
create table public.usuarios_historial (
  id            uuid        primary key default gen_random_uuid(),
  usuario_id    uuid        not null
                            references public.usuarios (id) on delete cascade,
  rol           public.rol_usuario not null,
  jefe_id       uuid,
  vigente_desde timestamptz not null,
  vigente_hasta timestamptz,
  cambiado_por  uuid,
  constraint usuarios_historial_periodo_valido
    check (vigente_hasta is null or vigente_hasta > vigente_desde)
);

comment on table public.usuarios_historial is
  'Rol y jefe (patrocinador, para un externo) de cada usuario por periodo. Lo escribe solo el trigger de usuarios.';

-- Un solo periodo abierto por usuario.
create unique index usuarios_historial_un_periodo_abierto
  on public.usuarios_historial (usuario_id)
  where vigente_hasta is null;

create index usuarios_historial_usuario_desde_idx
  on public.usuarios_historial (usuario_id, vigente_desde);

-- Un periodo no se edita: solo se cierra una vez (vigente_hasta de nulo a una
-- fecha). Uno nuevo no se encima con los que ya hay.
create function privado.proteger_historial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.vigente_hasta is not null
       or new.vigente_hasta is null
       or (new.id, new.usuario_id, new.rol, new.jefe_id, new.vigente_desde, new.cambiado_por)
          is distinct from
          (old.id, old.usuario_id, old.rol, old.jefe_id, old.vigente_desde, old.cambiado_por) then
      raise exception 'Un periodo del historial de usuarios no se puede editar.'
        using errcode = 'check_violation',
              detail = 'Solo se puede cerrar una vez un periodo abierto; lo demás queda como pasó.',
              hint = 'Para cambiar el rol o el jefe, cambia la fila del usuario: el historial se actualiza solo.';
    end if;
    return new;
  end if;

  if exists (
    select 1
    from public.usuarios_historial h
    where h.usuario_id = new.usuario_id
      and h.id <> new.id
      and h.vigente_desde < coalesce(new.vigente_hasta, 'infinity')
      and coalesce(h.vigente_hasta, 'infinity') > new.vigente_desde
  ) then
    raise exception 'El periodo se encima con otro del historial de usuarios.'
      using errcode = 'check_violation',
            hint = 'Cada usuario tiene periodos sin huecos encimados y un solo periodo abierto.';
  end if;
  return new;
end;
$$;

create trigger usuarios_historial_proteger
  before insert or update on public.usuarios_historial
  for each row execute function privado.proteger_historial();

revoke execute on function privado.proteger_historial() from public, anon, authenticated;

-- Abre el periodo al dar de alta y, si cambia el rol o el jefe, cierra el
-- vigente en el momento exacto (now(), el mismo de toda la transacción) y abre
-- otro. Si el periodo vigente empezó en esta misma transacción, se reemplaza:
-- un periodo de duración cero no es historia.
create function privado.historial_usuarios()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.rol is not distinct from old.rol and new.jefe_id is not distinct from old.jefe_id then
      return null;
    end if;
    delete from public.usuarios_historial
     where usuario_id = new.id and vigente_hasta is null and vigente_desde = now();
    update public.usuarios_historial
       set vigente_hasta = now()
     where usuario_id = new.id and vigente_hasta is null;
  end if;

  insert into public.usuarios_historial (usuario_id, rol, jefe_id, vigente_desde, cambiado_por)
  values (new.id, new.rol, new.jefe_id, now(), privado.actor_actual());
  return null;
end;
$$;

create trigger usuarios_historial
  after insert or update of rol, jefe_id on public.usuarios
  for each row execute function privado.historial_usuarios();

revoke execute on function privado.historial_usuarios() from public, anon, authenticated;

-- Periodo inicial de quienes ya existen: su rol y su jefe de hoy desde su
-- creación (antes no había historial).
insert into public.usuarios_historial (usuario_id, rol, jefe_id, vigente_desde)
select u.id, u.rol, u.jefe_id, u.creado_en
from public.usuarios u;


-- -----------------------------------------------------------------------------
-- 3. Reglas de rol y de la red de externos
-- -----------------------------------------------------------------------------
-- Cambios de rol: solo un Ejecutivo pasa a externo; un externo no vuelve a
-- interno mientras la pregunta 4 del plan siga abierta.
create function privado.validar_cambio_de_rol()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rol = 'EXTERNO' and old.rol not in ('EJECUTIVO', 'EXTERNO') then
    raise exception 'Solo un Ejecutivo puede pasar a externo.'
      using errcode = 'check_violation',
            detail = 'Un Gerente o un Director Regional no puede cambiar a externo.',
            hint = 'Si la persona debe ser externa, primero tiene que ser Ejecutivo.';
  end if;

  if old.rol = 'EXTERNO' and new.rol <> 'EXTERNO' then
    raise exception 'Un externo no puede volver a ser interno.'
      using errcode = 'check_violation',
            detail = 'Si un externo puede volver a interno es una decisión pendiente (plan de la Red de externos, pregunta 4).',
            hint = 'Mientras no se decida, el cambio de interno a externo es solo de ida.';
  end if;

  return new;
end;
$$;

create trigger usuarios_validar_cambio_de_rol
  before update of rol on public.usuarios
  for each row execute function privado.validar_cambio_de_rol();

revoke execute on function privado.validar_cambio_de_rol() from public, anon, authenticated;

-- La red alrededor del usuario que cambió (él, su jefe y sus subordinados),
-- ya con el cambio aplicado:
--   - un externo no es jefe de un interno;
--   - no hay tres externos en cadena (H4-a): un externo reclutado por otro
--     externo no puede reclutar.
create function privado.validar_red_externos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Mismo candado que validar_cadena_de_mando: dos cambios simultáneos no
  -- pueden armar entre los dos una cadena que ninguno arma solo.
  perform pg_advisory_xact_lock(hashtext('public.usuarios.jefe_id'));

  if exists (
    select 1
    from public.usuarios u
    join public.usuarios j on j.id = u.jefe_id
    where (u.id = new.id or u.jefe_id = new.id)
      and u.rol <> 'EXTERNO'
      and j.rol = 'EXTERNO'
  ) then
    raise exception 'Un externo no puede ser jefe de un interno.'
      using errcode = 'check_violation',
            detail = 'El jefe de un Ejecutivo, Gerente o Director Regional tiene que ser interno.',
            hint = 'Elige un jefe interno, o cambia primero a quien depende de esta persona.';
  end if;

  if exists (
    select 1
    from public.usuarios u
    join public.usuarios j on j.id = u.jefe_id
    join public.usuarios k on k.id = j.jefe_id
    where new.id in (u.id, j.id, k.id)
      and u.rol = 'EXTERNO'
      and j.rol = 'EXTERNO'
      and k.rol = 'EXTERNO'
  ) then
    raise exception 'Un externo reclutado por otro externo no puede reclutar: la red es de un solo nivel.'
      using errcode = 'check_violation',
            detail = 'Quedarían tres externos en cadena.',
            hint = 'Un externo puede tener como patrocinador a un interno o a un externo patrocinado por un interno.';
  end if;

  return null;
end;
$$;

create trigger usuarios_validar_red_externos
  after insert or update of rol, jefe_id on public.usuarios
  for each row execute function privado.validar_red_externos();

revoke execute on function privado.validar_red_externos() from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 4. validar_cadena_de_mando como security definer (pendiente c)
-- Cuando authenticated pueda escribir, la validación tiene que ver a todos los
-- usuarios y sucursales, no solo los que su RLS le deja ver.
-- -----------------------------------------------------------------------------
alter function public.validar_cadena_de_mando() security definer;


-- -----------------------------------------------------------------------------
-- 5. Bitácora de cuentas
-- Solo inserción: nadie la edita. Guarda quién, cuándo, qué acción, sobre qué
-- cuenta o solicitud y los NOMBRES de los campos que cambiaron, nunca valores.
-- Sin llaves foráneas: la bitácora no se borra ni cambia con la cuenta.
-- Borrar renglones solo lo puede el administrador (limpieza de pruebas).
-- -----------------------------------------------------------------------------
create table public.bitacora_cuentas (
  id           bigint      generated always as identity primary key,
  momento      timestamptz not null default now(),
  actor_id     uuid,
  origen       text        not null,
  accion       text        not null,
  usuario_id   uuid,
  solicitud_id uuid,
  campos       text[]      not null default '{}',
  constraint bitacora_cuentas_accion_valida check (accion in (
    'ALTA', 'CAMBIO', 'SOLICITUD_DIRECTOR', 'CAMBIO_SOLICITUD_DIRECTOR', 'AUTORIZACION_DIRECTOR'
  ))
);

comment on table public.bitacora_cuentas is
  'Bitácora de cuentas, solo inserción. actor_id es usuarios.id (nulo por SQL o llave secreta); origen es el rol del token (sql si no hay token); campos son nombres, nunca valores.';

create index bitacora_cuentas_usuario_idx   on public.bitacora_cuentas (usuario_id);
create index bitacora_cuentas_solicitud_idx on public.bitacora_cuentas (solicitud_id);

create function privado.impedir_editar_bitacora()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'La bitácora de cuentas no se puede editar.'
    using errcode = 'check_violation',
          hint = 'La bitácora es solo de inserción.';
end;
$$;

create trigger bitacora_cuentas_impedir_editar
  before update on public.bitacora_cuentas
  for each row execute function privado.impedir_editar_bitacora();

revoke execute on function privado.impedir_editar_bitacora() from public, anon, authenticated;

-- Alta o cambio de un usuario. Los campos se comparan sin actualizado_en.
create function privado.bitacora_usuarios()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cambiados text[];
begin
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key order by n.key), '{}')
      into cambiados
      from jsonb_each(to_jsonb(new)) n
     where n.key <> 'actualizado_en'
       and n.value is distinct from to_jsonb(old) -> n.key;
    if cambiados = '{}' then
      return null;
    end if;
  end if;

  insert into public.bitacora_cuentas (actor_id, origen, accion, usuario_id, campos)
  values (
    privado.actor_actual(),
    coalesce((select auth.jwt() ->> 'role'), 'sql'),
    case tg_op when 'INSERT' then 'ALTA' else 'CAMBIO' end,
    new.id,
    coalesce(cambiados, '{}')
  );
  return null;
end;
$$;

create trigger usuarios_bitacora
  after insert or update on public.usuarios
  for each row execute function privado.bitacora_usuarios();

revoke execute on function privado.bitacora_usuarios() from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 6. Alta de un Director Regional: solicitud y autorizaciones
-- La cuenta se invita solo con las dos firmas: la de quien autoriza altas de
-- Director (Javi; cómo se identifica es H1, en R4) y la de alguien con la
-- bandera Sistemas. Las reglas de quién puede pedir y firmar van en R4 (H1, H2).
-- -----------------------------------------------------------------------------
create table public.solicitudes_alta_director (
  id             uuid        primary key default gen_random_uuid(),
  nombre         text        not null,
  correo         text        not null,
  sucursal_id    uuid        not null
                             references public.sucursales (id) on delete restrict,
  jefe_id        uuid
                             references public.usuarios (id) on delete restrict,
  solicitada_por uuid        not null
                             references public.usuarios (id) on delete restrict,
  estado         text        not null default 'PENDIENTE',
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint solicitudes_alta_director_nombre_no_vacio check (btrim(nombre) <> ''),
  constraint solicitudes_alta_director_correo_valido
    check (correo = btrim(correo) and correo ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  constraint solicitudes_alta_director_estado_valido
    check (estado in ('PENDIENTE', 'AUTORIZADA', 'RECHAZADA', 'CANCELADA'))
);

create index solicitudes_alta_director_sucursal_idx       on public.solicitudes_alta_director (sucursal_id);
create index solicitudes_alta_director_jefe_idx           on public.solicitudes_alta_director (jefe_id);
create index solicitudes_alta_director_solicitada_por_idx on public.solicitudes_alta_director (solicitada_por);

create trigger solicitudes_alta_director_fijar_actualizado_en
  before update on public.solicitudes_alta_director
  for each row execute function public.fijar_actualizado_en();

create table public.autorizaciones_alta_director (
  id             uuid        primary key default gen_random_uuid(),
  solicitud_id   uuid        not null
                             references public.solicitudes_alta_director (id) on delete restrict,
  autorizado_por uuid        not null
                             references public.usuarios (id) on delete restrict,
  en_calidad_de  text        not null,
  momento        timestamptz not null default now(),
  constraint autorizaciones_alta_director_calidad_valida
    check (en_calidad_de in ('AUTORIZADOR', 'SISTEMAS'))
);

-- La misma persona no cuenta como dos firmas distintas.
create unique index autorizaciones_alta_director_persona_unica
  on public.autorizaciones_alta_director (solicitud_id, autorizado_por);

-- Una firma de cada calidad: la de quien autoriza y la de Sistemas.
create unique index autorizaciones_alta_director_calidad_unica
  on public.autorizaciones_alta_director (solicitud_id, en_calidad_de);

create index autorizaciones_alta_director_autorizado_por_idx
  on public.autorizaciones_alta_director (autorizado_por);

-- Solo se firma una solicitud pendiente, y la firma de Sistemas es de alguien
-- activo con la bandera.
create function privado.validar_autorizacion_alta_director()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.solicitudes_alta_director s
    where s.id = new.solicitud_id and s.estado = 'PENDIENTE'
  ) then
    raise exception 'Solo se puede autorizar una solicitud pendiente.'
      using errcode = 'check_violation',
            hint = 'La solicitud ya fue autorizada, rechazada o cancelada.';
  end if;

  if new.en_calidad_de = 'SISTEMAS' and not exists (
    select 1 from public.usuarios u
    where u.id = new.autorizado_por and u.sistemas and u.activo
  ) then
    raise exception 'La firma de Sistemas necesita una cuenta activa con la bandera Sistemas.'
      using errcode = 'check_violation',
            hint = 'Pide la firma a alguien que tenga la bandera Sistemas.';
  end if;

  return new;
end;
$$;

create trigger autorizaciones_alta_director_validar
  before insert or update on public.autorizaciones_alta_director
  for each row execute function privado.validar_autorizacion_alta_director();

revoke execute on function privado.validar_autorizacion_alta_director() from public, anon, authenticated;

create function privado.bitacora_solicitudes_alta_director()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cambiados text[];
begin
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key order by n.key), '{}')
      into cambiados
      from jsonb_each(to_jsonb(new)) n
     where n.key <> 'actualizado_en'
       and n.value is distinct from to_jsonb(old) -> n.key;
    if cambiados = '{}' then
      return null;
    end if;
  end if;

  insert into public.bitacora_cuentas (actor_id, origen, accion, solicitud_id, campos)
  values (
    privado.actor_actual(),
    coalesce((select auth.jwt() ->> 'role'), 'sql'),
    case tg_op when 'INSERT' then 'SOLICITUD_DIRECTOR' else 'CAMBIO_SOLICITUD_DIRECTOR' end,
    new.id,
    coalesce(cambiados, '{}')
  );
  return null;
end;
$$;

create trigger solicitudes_alta_director_bitacora
  after insert or update on public.solicitudes_alta_director
  for each row execute function privado.bitacora_solicitudes_alta_director();

revoke execute on function privado.bitacora_solicitudes_alta_director() from public, anon, authenticated;

create function privado.bitacora_autorizaciones_alta_director()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.bitacora_cuentas (actor_id, origen, accion, solicitud_id)
  values (
    privado.actor_actual(),
    coalesce((select auth.jwt() ->> 'role'), 'sql'),
    'AUTORIZACION_DIRECTOR',
    new.solicitud_id
  );
  return null;
end;
$$;

create trigger autorizaciones_alta_director_bitacora
  after insert on public.autorizaciones_alta_director
  for each row execute function privado.bitacora_autorizaciones_alta_director();

revoke execute on function privado.bitacora_autorizaciones_alta_director() from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 7. Seguridad de las tablas nuevas
-- RLS sin políticas permisivas y sin permisos para anon ni authenticated: hoy
-- solo el administrador las lee y escribe. La política restrictiva de aal2 es
-- la misma de mfa_aal2, para que siga valiendo cuando R4 abra algo.
-- -----------------------------------------------------------------------------
alter table public.usuarios_historial           enable row level security;
alter table public.bitacora_cuentas             enable row level security;
alter table public.solicitudes_alta_director    enable row level security;
alter table public.autorizaciones_alta_director enable row level security;

revoke all on table public.usuarios_historial           from anon, authenticated;
revoke all on table public.bitacora_cuentas             from anon, authenticated;
revoke all on table public.solicitudes_alta_director    from anon, authenticated;
revoke all on table public.autorizaciones_alta_director from anon, authenticated;

create policy "usuarios_historial: exigir segundo factor (aal2)"
  on public.usuarios_historial
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "bitacora_cuentas: exigir segundo factor (aal2)"
  on public.bitacora_cuentas
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "solicitudes_alta_director: exigir segundo factor (aal2)"
  on public.solicitudes_alta_director
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "autorizaciones_alta_director: exigir segundo factor (aal2)"
  on public.autorizaciones_alta_director
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );
