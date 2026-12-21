-- =============================================================================
-- Migración: biblioteca, versiones y vigencias
-- Plan: C:\dev\informes\biblioteca_versiones_plan.md (aprobado por Fernando el
-- 21/12/2026). Decisiones:
--   1  Al subir una versión nueva, la anterior pasa al historial y se conserva.
--      Nadie actualiza ni borra versiones.
--   2  La fecha de vencimiento es del documento (no de la versión).
--   7  La vigencia es opcional; si se captura, debe ser futura (posterior a hoy
--      en la Ciudad de México).
--   9  Un ENLACE no tiene versiones ni vigencia.
--   12 Cada documento es INTERNO por defecto (también los existentes); solo el
--      Director Regional lo marca PUBLICO.
--   12b Interno: lo leen DIRECTOR_REGIONAL, GERENTE y EJECUTIVO; el EXTERNO no.
--      Público: todos los usuarios activos de la organización.
--      DECISIÓN DE SEGURIDAD: antes de esta migración el EXTERNO leía todo lo
--      activo (política «biblioteca: leer los de mi organización» de
--      20261014120000_biblioteca.sql). Desde aquí deja de ver los internos.
--   13 Bitácora no editable: quién subió cada versión, quién cambió la vigencia
--      y quién archivó un documento.
-- Solo se agregan objetos; las migraciones anteriores no se tocan. Las dos
-- políticas de lectura que cambian se reemplazan aquí (drop y create).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Columnas nuevas del documento
-- -----------------------------------------------------------------------------
alter table public.biblioteca
  add column fecha_vencimiento date,
  add column visibilidad text not null default 'INTERNO';

alter table public.biblioteca
  add constraint biblioteca_visibilidad_valida
    check (visibilidad in ('INTERNO', 'PUBLICO')),
  -- Un enlace no lleva vigencia (decisión 9).
  add constraint biblioteca_vigencia_solo_archivos
    check (fecha_vencimiento is null or tipo = 'ARCHIVO');

create index biblioteca_vencimiento_idx
  on public.biblioteca (fecha_vencimiento)
  where fecha_vencimiento is not null and archivado_en is null;

-- La fecha de vencimiento la pueden fijar al crear (Director y Gerente, por la
-- política de insert) y cambiar después (política de update). La visibilidad
-- NO se fija al crear: nace INTERNO; solo el Director la cambia (disparador).
grant insert (fecha_vencimiento) on table public.biblioteca to authenticated;
grant update (fecha_vencimiento, visibilidad) on table public.biblioteca to authenticated;


-- -----------------------------------------------------------------------------
-- 2. Reglas del documento: fecha futura y visibilidad solo del Director
-- -----------------------------------------------------------------------------
create function public.biblioteca_revisar_vigencia_y_visibilidad()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Mexico_City')::date;
  v_rol text;
begin
  if new.fecha_vencimiento is not null
     and (tg_op = 'INSERT' or new.fecha_vencimiento is distinct from old.fecha_vencimiento)
     and new.fecha_vencimiento <= v_hoy then
    raise exception 'La fecha de vencimiento debe ser posterior a hoy.'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' and new.visibilidad is distinct from old.visibilidad then
    select u.rol::text into v_rol from privado.usuario_actual() u;
    -- Sin usuario de sesión es el administrador (service_role): se permite.
    if (select auth.uid()) is not null and coalesce(v_rol, '') <> 'DIRECTOR_REGIONAL' then
      raise exception 'Solo el Director Regional cambia la visibilidad de un documento.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.biblioteca_revisar_vigencia_y_visibilidad() from public, anon, authenticated;

create trigger biblioteca_revisar_vigencia_y_visibilidad
  before insert or update of fecha_vencimiento, visibilidad on public.biblioteca
  for each row execute function public.biblioteca_revisar_vigencia_y_visibilidad();


-- -----------------------------------------------------------------------------
-- 3. Versiones
-- -----------------------------------------------------------------------------
create table public.biblioteca_versiones (
  id              uuid        primary key default gen_random_uuid(),
  organizacion_id uuid        not null default privado.organizacion_actual_id()
                              references public.organizaciones (id) on delete restrict,
  -- Al borrar un documento (solo el administrador, en limpiezas de prueba) se
  -- van sus versiones. Los usuarios no borran: archivar es la única baja.
  elemento_id     uuid        not null references public.biblioteca (id) on delete cascade,
  numero          integer     not null,
  ruta            text        not null unique,
  tipo_mime       text        not null,
  tamano_bytes    bigint      not null,
  nombre_archivo  text        not null,
  subido_por      uuid        not null default privado.usuario_actual_id()
                              references public.usuarios (id) on delete restrict,
  -- Copia del nombre de quien la subió (lo pone la base), como en biblioteca:
  -- el historial lo muestra a quien no puede leer la tabla de usuarios.
  subido_por_nombre text      not null,
  creado_en       timestamptz not null default now(),
  constraint biblioteca_versiones_numero_unico unique (elemento_id, numero),
  constraint biblioteca_versiones_numero_positivo check (numero >= 1),
  constraint biblioteca_versiones_ruta_formato
    check (ruta ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|png|jpg|webp|gif|mp4|webm|docx|xlsx|pptx|txt|csv)$'),
  constraint biblioteca_versiones_ruta_de_su_organizacion
    check (split_part(ruta, '/', 1) = organizacion_id::text),
  constraint biblioteca_versiones_tipo_mime_permitido
    check (tipo_mime in (
      'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif',
      'video/mp4', 'video/webm',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain', 'text/csv'
    )),
  constraint biblioteca_versiones_tamano_maximo check (tamano_bytes between 1 and 26214400),
  constraint biblioteca_versiones_nombre_valido
    check (btrim(nombre_archivo) <> '' and char_length(nombre_archivo) <= 150),
  constraint biblioteca_versiones_sin_datos_sensibles
    check (privado.parece_dato_sensible(nombre_archivo) is null)
);

comment on table public.biblioteca_versiones is
  'Historial de archivos de un documento de la Biblioteca. La mayor es la vigente; nadie actualiza ni borra.';

create index biblioteca_versiones_elemento_idx on public.biblioteca_versiones (elemento_id, numero desc);

-- Número de versión: lo asigna la base (el siguiente del documento), con el
-- documento bloqueado para que dos subidas a la vez no tomen el mismo número.
-- La versión nueva pasa a ser la vigente: el documento copia su archivo.
create function public.biblioteca_versiones_numerar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.biblioteca b where b.id = new.elemento_id for update;
  new.numero := coalesce((select max(v.numero) from public.biblioteca_versiones v where v.elemento_id = new.elemento_id), 0) + 1;
  new.subido_por_nombre := (select u.nombre from public.usuarios u where u.id = new.subido_por);
  return new;
end;
$$;

create function public.biblioteca_versiones_al_subir()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.numero > 1 then
    update public.biblioteca
       set ruta = new.ruta, tipo_mime = new.tipo_mime, tamano_bytes = new.tamano_bytes
     where id = new.elemento_id;
    -- La versión 1 nace con el documento: su alta no es un evento de versión.
    insert into public.bitacora_biblioteca (organizacion_id, elemento_id, evento, usuario_id)
    values (new.organizacion_id, new.elemento_id, 'VERSION', new.subido_por);
  end if;
  return new;
end;
$$;

-- Nadie cambia ni borra una versión (también se niegan los permisos).
create function public.biblioteca_versiones_impedir_cambios()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Las versiones de la Biblioteca no se cambian ni se borran.'
    using errcode = '42501';
end;
$$;

-- Cada documento de tipo ARCHIVO nace con su versión 1.
create function public.biblioteca_crear_version_inicial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tipo = 'ARCHIVO' then
    insert into public.biblioteca_versiones (organizacion_id, elemento_id, ruta, tipo_mime, tamano_bytes, nombre_archivo, subido_por)
    values (new.organizacion_id, new.id, new.ruta, new.tipo_mime, new.tamano_bytes, left(new.nombre, 150), new.subido_por);
  end if;
  return new;
end;
$$;

revoke execute on function public.biblioteca_versiones_numerar()       from public, anon, authenticated;
revoke execute on function public.biblioteca_versiones_al_subir()      from public, anon, authenticated;
revoke execute on function public.biblioteca_versiones_impedir_cambios() from public, anon, authenticated;
revoke execute on function public.biblioteca_crear_version_inicial()   from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 4. Bitácora de Biblioteca (decisión 13)
-- -----------------------------------------------------------------------------
create table public.bitacora_biblioteca (
  id              uuid        primary key default gen_random_uuid(),
  organizacion_id uuid        not null references public.organizaciones (id) on delete restrict,
  elemento_id     uuid        not null references public.biblioteca (id) on delete cascade,
  evento          text        not null,
  -- Quién lo hizo; nulo solo si lo hizo el administrador (service_role).
  usuario_id      uuid        references public.usuarios (id) on delete restrict,
  creado_en       timestamptz not null default clock_timestamp(),
  constraint bitacora_biblioteca_evento_valido check (evento in ('VERSION', 'VIGENCIA', 'ARCHIVO'))
);

comment on table public.bitacora_biblioteca is
  'Bitácora no editable de la Biblioteca: versiones subidas, cambios de vigencia y archivados.';

create index bitacora_biblioteca_elemento_idx on public.bitacora_biblioteca (elemento_id, creado_en);

create function public.bitacora_biblioteca_impedir_cambios()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'La bitácora de la Biblioteca no se edita ni se borra.'
    using errcode = '42501';
end;
$$;

-- Cambio de vigencia y archivado del documento, con quien lo hizo.
create function public.biblioteca_registrar_bitacora()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := privado.usuario_actual_id();
begin
  if new.fecha_vencimiento is distinct from old.fecha_vencimiento then
    insert into public.bitacora_biblioteca (organizacion_id, elemento_id, evento, usuario_id)
    values (new.organizacion_id, new.id, 'VIGENCIA', v_actor);
  end if;
  if old.archivado_en is null and new.archivado_en is not null then
    insert into public.bitacora_biblioteca (organizacion_id, elemento_id, evento, usuario_id)
    values (new.organizacion_id, new.id, 'ARCHIVO', v_actor);
  end if;
  return new;
end;
$$;

revoke execute on function public.bitacora_biblioteca_impedir_cambios() from public, anon, authenticated;
revoke execute on function public.biblioteca_registrar_bitacora()       from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 5. Disparadores
-- -----------------------------------------------------------------------------
create trigger biblioteca_versiones_numerar
  before insert on public.biblioteca_versiones
  for each row execute function public.biblioteca_versiones_numerar();

create trigger biblioteca_versiones_al_subir
  after insert on public.biblioteca_versiones
  for each row execute function public.biblioteca_versiones_al_subir();

create trigger biblioteca_versiones_impedir_cambios
  before update on public.biblioteca_versiones
  for each row execute function public.biblioteca_versiones_impedir_cambios();

create trigger biblioteca_crear_version_inicial
  after insert on public.biblioteca
  for each row execute function public.biblioteca_crear_version_inicial();

create trigger biblioteca_registrar_bitacora
  after update of fecha_vencimiento, archivado_en on public.biblioteca
  for each row execute function public.biblioteca_registrar_bitacora();

create trigger bitacora_biblioteca_impedir_cambios
  before update on public.bitacora_biblioteca
  for each row execute function public.bitacora_biblioteca_impedir_cambios();


-- -----------------------------------------------------------------------------
-- 6. Documentos existentes: versión 1 de cada archivo. Todos quedan INTERNOS
--    (valor por defecto de la columna), por decisión de Fernando.
-- -----------------------------------------------------------------------------
insert into public.biblioteca_versiones (organizacion_id, elemento_id, ruta, tipo_mime, tamano_bytes, nombre_archivo, subido_por)
select b.organizacion_id, b.id, b.ruta, b.tipo_mime, b.tamano_bytes, left(b.nombre, 150), b.subido_por
  from public.biblioteca b
 where b.tipo = 'ARCHIVO'
   and not exists (select 1 from public.biblioteca_versiones v where v.elemento_id = b.id);


-- -----------------------------------------------------------------------------
-- 7. Permisos de tabla
-- -----------------------------------------------------------------------------
revoke all on table public.biblioteca_versiones from anon, authenticated;
grant select on table public.biblioteca_versiones to authenticated;
grant insert (elemento_id, ruta, tipo_mime, tamano_bytes, nombre_archivo)
  on table public.biblioteca_versiones to authenticated;

revoke all on table public.bitacora_biblioteca from anon, authenticated;
grant select on table public.bitacora_biblioteca to authenticated;


-- -----------------------------------------------------------------------------
-- 8. RLS
-- -----------------------------------------------------------------------------
alter table public.biblioteca_versiones enable row level security;
alter table public.bitacora_biblioteca  enable row level security;

-- Lectura del documento: la de antes (organización; lo archivado solo Director
-- y Gerente) más la visibilidad (decisión de seguridad 12b).
drop policy "biblioteca: leer los de mi organización" on public.biblioteca;
create policy "biblioteca: leer los de mi organización"
  on public.biblioteca
  for select
  to authenticated
  using (
    organizacion_id = (select privado.organizacion_actual_id())
    and (
      archivado_en is null
      or exists (
        select 1
        from privado.usuario_actual() yo
        where yo.rol in ('DIRECTOR_REGIONAL', 'GERENTE')
      )
    )
    and (
      visibilidad = 'PUBLICO'
      or exists (
        select 1
        from privado.usuario_actual() yo
        where yo.rol in ('DIRECTOR_REGIONAL', 'GERENTE', 'EJECUTIVO')
      )
    )
  );

-- Versiones: las lee quien ve el documento (la subconsulta pasa por la RLS de
-- biblioteca: organización, archivado y visibilidad).
create policy "biblioteca_versiones: leer las de documentos que veo"
  on public.biblioteca_versiones
  for select
  to authenticated
  using (
    organizacion_id = (select privado.organizacion_actual_id())
    and exists (select 1 from public.biblioteca b where b.id = biblioteca_versiones.elemento_id)
  );

-- Subir versión: Director y Gerente, a su nombre, de un ARCHIVO activo de su
-- organización.
create policy "biblioteca_versiones: subir Director y Gerente"
  on public.biblioteca_versiones
  for insert
  to authenticated
  with check (
    subido_por = (select privado.usuario_actual_id())
    and organizacion_id = (select privado.organizacion_actual_id())
    and exists (
      select 1
      from privado.usuario_actual() yo
      where yo.rol in ('DIRECTOR_REGIONAL', 'GERENTE')
    )
    and exists (
      select 1
      from public.biblioteca b
      where b.id = biblioteca_versiones.elemento_id
        and b.tipo = 'ARCHIVO'
        and b.archivado_en is null
        and b.organizacion_id = (select privado.organizacion_actual_id())
    )
  );

-- Bitácora: la leen Director y Gerente de la organización.
create policy "bitacora_biblioteca: leer Director y Gerente"
  on public.bitacora_biblioteca
  for select
  to authenticated
  using (
    organizacion_id = (select privado.organizacion_actual_id())
    and exists (
      select 1
      from privado.usuario_actual() yo
      where yo.rol in ('DIRECTOR_REGIONAL', 'GERENTE')
    )
  );

create policy "biblioteca_versiones: exigir segundo factor (aal2)"
  on public.biblioteca_versiones
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "bitacora_biblioteca: exigir segundo factor (aal2)"
  on public.bitacora_biblioteca
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );


-- -----------------------------------------------------------------------------
-- 9. Storage: leer el objeto de una versión
-- Director y Gerente leen todo lo de su organización, como antes. Los demás,
-- si ven el documento (vigente) o una versión del historial; ambas consultas
-- pasan por la RLS, que ya aplica la visibilidad.
-- -----------------------------------------------------------------------------
drop policy "biblioteca: leer objetos de mi organización" on storage.objects;
create policy "biblioteca: leer objetos de mi organización"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'biblioteca'
    and (storage.foldername(name))[1] = (select privado.organizacion_actual_id())::text
    and (
      exists (
        select 1
        from privado.usuario_actual() yo
        where yo.rol in ('DIRECTOR_REGIONAL', 'GERENTE')
      )
      or exists (
        select 1
        from public.biblioteca b
        where b.ruta = objects.name
      )
      or exists (
        select 1
        from public.biblioteca_versiones v
        where v.ruta = objects.name
      )
    )
  );
