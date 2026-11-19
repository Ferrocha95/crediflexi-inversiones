-- =============================================================================
-- Migración: cuentas_escritura
-- Plan de la Red de externos (paso 71), R4: primera escritura real de cuentas.
-- Forma A (decisión de Fernando, 18/11/2026): la única puerta son funciones
-- security definer de public; authenticated sigue sin insert ni update en las
-- tablas, y ninguna función toca usuarios.sistemas.
-- Una función security definer se salta RLS, incluidas las políticas
-- restrictivas de aal2: cada función revisa aal2 por su cuenta.
-- Decisiones que aplica: H1, H2, H3, H6, H7, H8, N1, N2, N3, N4 y
-- reactivar_cuenta (plan paso 71, sección 5). Las reglas de R3 (triggers)
-- siguen debajo de todo.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Ajustes a las tablas de R3
-- -----------------------------------------------------------------------------
-- Una solicitud registrada queda COMPLETADA con la cuenta que la usó; para un
-- ascenso, usuario_id es la cuenta desde que se pide.
alter table public.solicitudes_alta_director
  add column usuario_id uuid references public.usuarios (id) on delete restrict;

create index solicitudes_alta_director_usuario_idx
  on public.solicitudes_alta_director (usuario_id);

alter table public.solicitudes_alta_director
  drop constraint solicitudes_alta_director_estado_valido,
  add constraint solicitudes_alta_director_estado_valido
    check (estado in ('PENDIENTE', 'AUTORIZADA', 'RECHAZADA', 'CANCELADA', 'COMPLETADA'));

alter table public.bitacora_cuentas
  drop constraint bitacora_cuentas_accion_valida,
  add constraint bitacora_cuentas_accion_valida check (accion in (
    'ALTA', 'CAMBIO', 'SOLICITUD_DIRECTOR', 'CAMBIO_SOLICITUD_DIRECTOR', 'AUTORIZACION_DIRECTOR', 'PARAMETRO'
  ));


-- -----------------------------------------------------------------------------
-- 2. Parámetros de cuentas (regla 4: nada fijo en el código)
-- Solo inserción: el valor vigente de cada clave es el renglón más reciente.
-- Se cambian por SQL; cada renglón va a la bitácora. Vacíos al empezar:
--   dominio_correo_interno    (pregunta 1): sin él no se registra ningún interno.
--   autorizador_alta_director (H1): sin él nadie firma como AUTORIZADOR.
-- -----------------------------------------------------------------------------
create table public.parametros_cuentas (
  id            bigint      generated always as identity primary key,
  clave         text        not null,
  valor         text,
  vigente_desde timestamptz not null default now(),
  cambiado_por  uuid,
  constraint parametros_cuentas_clave_valida
    check (clave in ('dominio_correo_interno', 'autorizador_alta_director'))
);

comment on table public.parametros_cuentas is
  'Parámetros de cuentas, solo inserción: vale el renglón más reciente de cada clave. Se cambian por SQL.';

create index parametros_cuentas_clave_idx
  on public.parametros_cuentas (clave, vigente_desde desc, id desc);

create function privado.proteger_parametros_cuentas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'Un parámetro de cuentas no se puede editar.'
      using errcode = 'check_violation',
            hint = 'Para cambiar el valor, inserta un renglón nuevo con la misma clave.';
  end if;

  if new.clave = 'dominio_correo_interno' and new.valor is not null
     and new.valor !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then
    raise exception 'El dominio de correo oficial no es válido.'
      using errcode = 'check_violation',
            detail = 'Va sin arroba, en minúsculas, sin espacios y con al menos un punto (por ejemplo, empresa.com.mx).';
  end if;

  if new.clave = 'autorizador_alta_director' and new.valor is not null
     and not exists (select 1 from public.usuarios u where u.id::text = new.valor) then
    raise exception 'El autorizador de altas de Director no es un usuario de la app.'
      using errcode = 'check_violation',
            hint = 'Usa el id de public.usuarios de esa persona.';
  end if;

  new.cambiado_por := privado.actor_actual();
  return new;
end;
$$;

create trigger parametros_cuentas_proteger
  before insert or update on public.parametros_cuentas
  for each row execute function privado.proteger_parametros_cuentas();

revoke execute on function privado.proteger_parametros_cuentas() from public, anon, authenticated;

create function privado.bitacora_parametros_cuentas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.bitacora_cuentas (actor_id, origen, accion, campos)
  values (
    privado.actor_actual(),
    coalesce((select auth.jwt() ->> 'role'), 'sql'),
    'PARAMETRO',
    array[new.clave]
  );
  return null;
end;
$$;

create trigger parametros_cuentas_bitacora
  after insert on public.parametros_cuentas
  for each row execute function privado.bitacora_parametros_cuentas();

revoke execute on function privado.bitacora_parametros_cuentas() from public, anon, authenticated;

alter table public.parametros_cuentas enable row level security;
revoke all on table public.parametros_cuentas from anon, authenticated;

create policy "parametros_cuentas: exigir segundo factor (aal2)"
  on public.parametros_cuentas
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

-- Valor vigente de una clave (nulo si no hay renglón o si el último es nulo).
create function privado.parametro_cuentas(p_clave text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.valor
  from public.parametros_cuentas p
  where p.clave = p_clave
  order by p.vigente_desde desc, p.id desc
  limit 1;
$$;

revoke execute on function privado.parametro_cuentas(text) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Revisiones comunes (solo las llaman las funciones de la sección 4)
-- Permisos: insufficient_privilege (42501). Reglas: check_violation (23514).
-- -----------------------------------------------------------------------------
-- Sesión con aal2 y usuario activo. Devuelve su fila.
create function privado.exigir_sesion_aal2()
returns public.usuarios
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  yo public.usuarios;
begin
  if (select auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'Necesitas tu segundo factor para administrar cuentas.'
      using errcode = 'insufficient_privilege',
            hint = 'Cierra sesión y vuelve a entrar con tu código de la app de autenticación.';
  end if;

  select u.* into yo from privado.usuario_actual() u;
  if not found then
    raise exception 'Tu cuenta no está activa o no está dada de alta en la app.'
      using errcode = 'insufficient_privilege',
            hint = 'Pide a un Director Regional o a Sistemas que revise tu cuenta.';
  end if;
  return yo;
end;
$$;

-- Además, que administre cuentas: Director Regional o bandera Sistemas.
create function privado.exigir_administrador()
returns public.usuarios
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  yo public.usuarios := privado.exigir_sesion_aal2();
begin
  if yo.rol <> 'DIRECTOR_REGIONAL' and not yo.sistemas then
    raise exception 'Solo un Director Regional o alguien con la bandera Sistemas puede administrar cuentas.'
      using errcode = 'insufficient_privilege';
  end if;
  return yo;
end;
$$;

-- H3: un Director solo su organización; quien tiene la bandera, todas.
create function privado.exigir_alcance_sucursal(yo public.usuarios, p_sucursal uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if yo.sistemas or p_sucursal is null then
    return;
  end if;
  if (select s.organizacion_id from public.sucursales s where s.id = p_sucursal)
     is distinct from
     (select s.organizacion_id from public.sucursales s where s.id = yo.sucursal_id) then
    raise exception 'Esa sucursal o cuenta es de otra organización: un Director solo administra cuentas de su organización.'
      using errcode = 'insufficient_privilege',
            hint = 'Pídeselo al Director de esa organización o a alguien con la bandera Sistemas.';
  end if;
end;
$$;

-- La cuenta existe y está en el alcance. Devuelve su fila.
create function privado.exigir_alcance_usuario(yo public.usuarios, p_usuario uuid)
returns public.usuarios
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  otro public.usuarios;
begin
  select u.* into otro from public.usuarios u where u.id = p_usuario;
  if not found then
    raise exception 'La cuenta no existe.'
      using errcode = 'check_violation';
  end if;
  perform privado.exigir_alcance_sucursal(yo, otro.sucursal_id);
  return otro;
end;
$$;

-- N1 y H8: a un Director solo lo cambia Sistemas.
create function privado.exigir_director_solo_sistemas(yo public.usuarios, otro public.usuarios)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if otro.rol = 'DIRECTOR_REGIONAL' and not yo.sistemas then
    raise exception 'A un Director Regional solo lo puede modificar, desactivar o reactivar alguien con la bandera Sistemas.'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Pregunta 1: el correo de un interno es del dominio oficial vigente.
create function privado.exigir_dominio_interno(p_correo text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  dominio text := privado.parametro_cuentas('dominio_correo_interno');
begin
  if dominio is null then
    raise exception 'Falta configurar el dominio de correo oficial; sin él no se puede dar de alta a un interno.'
      using errcode = 'check_violation',
            hint = 'Pídeselo a Sistemas. Las altas de externos sí funcionan.';
  end if;
  if lower(btrim(p_correo)) not like '%@' || dominio then
    raise exception 'El correo de un interno debe ser del dominio oficial (@%).', dominio
      using errcode = 'check_violation',
            hint = 'Usa su correo de la empresa. Un externo puede tener cualquier correo.';
  end if;
end;
$$;

-- Lo que se revisa para dar de alta (o, con p_usuario, ascender a Director).
create function privado.validar_alta(
  yo          public.usuarios,
  p_correo    text,
  p_rol       public.rol_usuario,
  p_sucursal  uuid,
  p_jefe      uuid,
  p_solicitud uuid,
  p_usuario   uuid default null
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform privado.exigir_alcance_sucursal(yo, p_sucursal);
  if p_jefe is not null then
    perform privado.exigir_alcance_usuario(yo, p_jefe);
  end if;

  if p_rol = 'EXTERNO' then
    if p_jefe is null then
      raise exception 'Un externo necesita patrocinador.'
        using errcode = 'check_violation',
              hint = 'Elige al interno, o al externo patrocinado por un interno, que lo reclutó.';
    end if;
  else
    perform privado.exigir_dominio_interno(p_correo);
  end if;

  if p_rol = 'DIRECTOR_REGIONAL' then
    if p_solicitud is null or not exists (
      select 1
      from public.solicitudes_alta_director s
      where s.id = p_solicitud
        and s.estado = 'AUTORIZADA'
        and lower(s.correo) = lower(btrim(p_correo))
        and s.sucursal_id = p_sucursal
        and s.usuario_id is not distinct from p_usuario
    ) then
      raise exception 'Dar de alta o ascender a un Director Regional necesita una solicitud autorizada para ese correo y esa sucursal.'
        using errcode = 'check_violation',
              hint = 'La solicitud necesita la firma de quien autoriza las altas de Director y la de alguien con la bandera Sistemas.';
    end if;
  elsif p_solicitud is not null then
    raise exception 'La solicitud de Director solo aplica para dar de alta o ascender a un Director Regional.'
      using errcode = 'check_violation';
  end if;
end;
$$;

revoke execute on function privado.exigir_sesion_aal2()                                  from public, anon, authenticated;
revoke execute on function privado.exigir_administrador()                                from public, anon, authenticated;
revoke execute on function privado.exigir_alcance_sucursal(public.usuarios, uuid)        from public, anon, authenticated;
revoke execute on function privado.exigir_alcance_usuario(public.usuarios, uuid)         from public, anon, authenticated;
revoke execute on function privado.exigir_director_solo_sistemas(public.usuarios, public.usuarios) from public, anon, authenticated;
revoke execute on function privado.exigir_dominio_interno(text)                          from public, anon, authenticated;
revoke execute on function privado.validar_alta(public.usuarios, text, public.rol_usuario, uuid, uuid, uuid, uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 4. Funciones de escritura (la API las expone como rpc)
-- -----------------------------------------------------------------------------

-- Prueba en seco del alta: lo mismo que registrar_cuenta, sin escribir. La app
-- la llama antes de mandar la invitación (R5).
create function public.validar_alta_cuenta(
  p_correo    text,
  p_rol       public.rol_usuario,
  p_sucursal  uuid,
  p_jefe      uuid default null,
  p_solicitud uuid default null
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform privado.validar_alta(privado.exigir_administrador(), p_correo, p_rol, p_sucursal, p_jefe, p_solicitud);
end;
$$;

-- Registra la fila de una cuenta recién invitada (inviteUserByEmail, R5).
create function public.registrar_cuenta(
  p_auth_id   uuid,
  p_nombre    text,
  p_rol       public.rol_usuario,
  p_sucursal  uuid,
  p_jefe      uuid default null,
  p_nivel     text default null,
  p_solicitud uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo     public.usuarios := privado.exigir_administrador();
  cuenta record;
  nuevo  uuid;
begin
  select a.email, a.invited_at, a.email_confirmed_at
    into cuenta
    from auth.users a
   where a.id = p_auth_id;
  if not found or cuenta.invited_at is null then
    raise exception 'La cuenta de acceso no existe o no fue invitada.'
      using errcode = 'check_violation',
            hint = 'Da de alta a la persona con una invitación desde la app.';
  end if;
  if cuenta.email_confirmed_at is not null then
    raise exception 'La cuenta de acceso ya aceptó la invitación: no se puede registrar como alta nueva.'
      using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.usuarios u where u.auth_id = p_auth_id) then
    raise exception 'Esa cuenta de acceso ya está registrada en la app.'
      using errcode = 'check_violation';
  end if;

  perform privado.validar_alta(yo, cuenta.email, p_rol, p_sucursal, p_jefe, p_solicitud);

  insert into public.usuarios (auth_id, nombre, rol, sucursal_id, jefe_id, nivel_comision, creado_por)
  values (p_auth_id, p_nombre, p_rol, p_sucursal, p_jefe, p_nivel, yo.id)
  returning id into nuevo;

  if p_rol = 'DIRECTOR_REGIONAL' then
    update public.solicitudes_alta_director
       set estado = 'COMPLETADA', usuario_id = nuevo
     where id = p_solicitud;
  end if;

  return nuevo;
end;
$$;

-- Un Ejecutivo pasa a externo desde este momento (R3 abre el periodo). H6:
-- por omisión queda su jefe de hoy como patrocinador. Sus prospectos no cambian.
create function public.cambiar_a_externo(p_usuario uuid, p_patrocinador uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo   public.usuarios := privado.exigir_administrador();
  otro public.usuarios := privado.exigir_alcance_usuario(yo, p_usuario);
  jefe uuid;
begin
  perform privado.exigir_director_solo_sistemas(yo, otro);
  if otro.rol <> 'EJECUTIVO' then
    raise exception 'Solo un Ejecutivo puede pasar a externo.'
      using errcode = 'check_violation';
  end if;
  if not otro.activo then
    raise exception 'La cuenta está desactivada: reactívala antes de cambiarla.'
      using errcode = 'check_violation';
  end if;
  if p_patrocinador is not null then
    perform privado.exigir_alcance_usuario(yo, p_patrocinador);
  end if;
  jefe := coalesce(p_patrocinador, otro.jefe_id);
  if jefe is null then
    raise exception 'Un externo necesita patrocinador.'
      using errcode = 'check_violation',
            hint = 'Esta persona no tiene jefe: elige quién la patrocina.';
  end if;

  update public.usuarios set rol = 'EXTERNO', jefe_id = jefe where id = p_usuario;
end;
$$;

-- Jefe de un interno o patrocinador de un externo (N4: un externo no se queda
-- sin patrocinador). R3 cuida la organización, los ciclos y el nivel único.
create function public.cambiar_patrocinador(p_usuario uuid, p_jefe uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo   public.usuarios := privado.exigir_administrador();
  otro public.usuarios := privado.exigir_alcance_usuario(yo, p_usuario);
begin
  perform privado.exigir_director_solo_sistemas(yo, otro);
  if p_jefe is not null then
    perform privado.exigir_alcance_usuario(yo, p_jefe);
  end if;
  if otro.rol = 'EXTERNO' and p_jefe is null then
    raise exception 'Un externo necesita patrocinador.'
      using errcode = 'check_violation';
  end if;

  update public.usuarios set jefe_id = p_jefe where id = p_usuario;
end;
$$;

-- N2: nombre, nivel, sucursal y rol entre internos. Ascender a Director exige
-- una solicitud autorizada para esa cuenta (las mismas dos firmas).
create function public.modificar_cuenta(
  p_usuario   uuid,
  p_nombre    text,
  p_nivel     text,
  p_sucursal  uuid,
  p_rol       public.rol_usuario,
  p_solicitud uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo      public.usuarios := privado.exigir_administrador();
  otro    public.usuarios := privado.exigir_alcance_usuario(yo, p_usuario);
  asciende boolean;
begin
  perform privado.exigir_director_solo_sistemas(yo, otro);
  perform privado.exigir_alcance_sucursal(yo, p_sucursal);

  if p_rol = 'EXTERNO' and otro.rol <> 'EXTERNO' then
    raise exception 'Para pasar a alguien a externo usa el cambio a externo, no la modificación de la cuenta.'
      using errcode = 'check_violation';
  end if;

  asciende := p_rol = 'DIRECTOR_REGIONAL' and otro.rol <> 'DIRECTOR_REGIONAL';
  if asciende then
    perform privado.validar_alta(
      yo,
      (select a.email from auth.users a where a.id = otro.auth_id),
      p_rol, p_sucursal, otro.jefe_id, p_solicitud, otro.id
    );
  elsif p_solicitud is not null then
    raise exception 'La solicitud de Director solo aplica para dar de alta o ascender a un Director Regional.'
      using errcode = 'check_violation';
  end if;

  update public.usuarios
     set nombre = p_nombre, nivel_comision = p_nivel, sucursal_id = p_sucursal, rol = p_rol
   where id = p_usuario;

  if asciende then
    update public.solicitudes_alta_director set estado = 'COMPLETADA' where id = p_solicitud;
  end if;
end;
$$;

-- H8 y N1: sin borrar; nadie a sí mismo; a un Director o a alguien con la
-- bandera, solo Sistemas.
create function privado.cambiar_activo(p_usuario uuid, p_activo boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo   public.usuarios := privado.exigir_administrador();
  otro public.usuarios := privado.exigir_alcance_usuario(yo, p_usuario);
begin
  if otro.id = yo.id then
    raise exception 'No puedes desactivar tu propia cuenta.'
      using errcode = 'check_violation',
            hint = 'Pídeselo a otro Director Regional o a alguien con la bandera Sistemas.';
  end if;
  perform privado.exigir_director_solo_sistemas(yo, otro);
  if otro.sistemas and not yo.sistemas then
    raise exception 'A alguien con la bandera Sistemas solo lo puede desactivar o reactivar otra persona con la bandera Sistemas.'
      using errcode = 'insufficient_privilege';
  end if;

  update public.usuarios set activo = p_activo where id = p_usuario;
end;
$$;

revoke execute on function privado.cambiar_activo(uuid, boolean) from public, anon, authenticated;

create function public.desactivar_cuenta(p_usuario uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select privado.cambiar_activo(p_usuario, false);
$$;

create function public.reactivar_cuenta(p_usuario uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select privado.cambiar_activo(p_usuario, true);
$$;

-- Pide el alta de un Director (o, con p_usuario, el ascenso de esa cuenta).
create function public.solicitar_alta_director(
  p_nombre   text,
  p_correo   text,
  p_sucursal uuid,
  p_jefe     uuid default null,
  p_usuario  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo    public.usuarios := privado.exigir_administrador();
  otro  public.usuarios;
  nueva uuid;
begin
  perform privado.exigir_alcance_sucursal(yo, p_sucursal);
  if p_jefe is not null then
    perform privado.exigir_alcance_usuario(yo, p_jefe);
  end if;
  perform privado.exigir_dominio_interno(p_correo);

  if p_usuario is null then
    if exists (select 1 from auth.users a where lower(a.email) = lower(btrim(p_correo))) then
      raise exception 'Ya existe una cuenta con ese correo.'
        using errcode = 'check_violation',
              hint = 'Si es para ascender a alguien que ya está en la app, indica su cuenta.';
    end if;
  else
    otro := privado.exigir_alcance_usuario(yo, p_usuario);
    if otro.rol = 'EXTERNO' then
      raise exception 'Un externo no puede volver a ser interno: no se puede ascender a Director.'
        using errcode = 'check_violation';
    end if;
    if otro.rol = 'DIRECTOR_REGIONAL' then
      raise exception 'Esa cuenta ya es Director Regional.'
        using errcode = 'check_violation';
    end if;
    if not exists (
      select 1 from auth.users a where a.id = otro.auth_id and lower(a.email) = lower(btrim(p_correo))
    ) then
      raise exception 'El correo no es el de esa cuenta.'
        using errcode = 'check_violation';
    end if;
  end if;

  if exists (
    select 1 from public.solicitudes_alta_director s
    where lower(s.correo) = lower(btrim(p_correo)) and s.estado in ('PENDIENTE', 'AUTORIZADA')
  ) then
    raise exception 'Ya hay una solicitud abierta para ese correo.'
      using errcode = 'check_violation',
            hint = 'Espera a que se firme o se cierre la que ya existe.';
  end if;

  insert into public.solicitudes_alta_director (nombre, correo, sucursal_id, jefe_id, solicitada_por, usuario_id)
  values (p_nombre, p_correo, p_sucursal, p_jefe, yo.id, p_usuario)
  returning id into nueva;
  return nueva;
end;
$$;

-- Firma una solicitud (H1: AUTORIZADOR es quien dice el parámetro; SISTEMAS,
-- quien tenga la bandera; H2: quien pidió no firma). Con la segunda firma la
-- solicitud queda AUTORIZADA. R3 vuelve a revisar el estado y la bandera, y
-- sus índices únicos impiden dos firmas de la misma persona o calidad.
create function public.autorizar_alta_director(p_solicitud uuid, p_en_calidad_de text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo          public.usuarios := privado.exigir_sesion_aal2();
  pidio       uuid;
  autorizador text;
begin
  select s.solicitada_por into pidio
    from public.solicitudes_alta_director s
   where s.id = p_solicitud
     for update;
  if not found then
    raise exception 'La solicitud no existe.'
      using errcode = 'check_violation';
  end if;

  if p_en_calidad_de = 'AUTORIZADOR' then
    autorizador := privado.parametro_cuentas('autorizador_alta_director');
    if autorizador is null then
      raise exception 'Falta configurar quién autoriza las altas de Director.'
        using errcode = 'insufficient_privilege',
              hint = 'Pídeselo a Sistemas.';
    end if;
    if autorizador <> yo.id::text then
      raise exception 'Solo quien autoriza altas de Director puede firmar como autorizador.'
        using errcode = 'insufficient_privilege';
    end if;
  elsif p_en_calidad_de = 'SISTEMAS' then
    if not yo.sistemas then
      raise exception 'La firma de Sistemas necesita una cuenta activa con la bandera Sistemas.'
        using errcode = 'insufficient_privilege';
    end if;
  else
    raise exception 'La firma debe ser como AUTORIZADOR o como SISTEMAS.'
      using errcode = 'check_violation';
  end if;

  if pidio = yo.id then
    raise exception 'Quien pidió el alta no puede firmarla: las dos firmas son de otras personas.'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.autorizaciones_alta_director (solicitud_id, autorizado_por, en_calidad_de)
  values (p_solicitud, yo.id, p_en_calidad_de);

  if (select count(*) from public.autorizaciones_alta_director a where a.solicitud_id = p_solicitud) = 2 then
    update public.solicitudes_alta_director set estado = 'AUTORIZADA' where id = p_solicitud;
  end if;
end;
$$;

-- N3: quien pidió cancela; quien autoriza altas o Sistemas rechazan.
create function public.cerrar_solicitud_director(p_solicitud uuid, p_estado text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  yo     public.usuarios := privado.exigir_sesion_aal2();
  pidio  uuid;
  estado text;
begin
  select s.solicitada_por, s.estado into pidio, estado
    from public.solicitudes_alta_director s
   where s.id = p_solicitud
     for update;
  if not found then
    raise exception 'La solicitud no existe.'
      using errcode = 'check_violation';
  end if;
  if estado not in ('PENDIENTE', 'AUTORIZADA') then
    raise exception 'Solo se puede cerrar una solicitud pendiente o autorizada.'
      using errcode = 'check_violation';
  end if;

  if p_estado = 'CANCELADA' then
    if pidio <> yo.id then
      raise exception 'Solo quien pidió la solicitud puede cancelarla.'
        using errcode = 'insufficient_privilege';
    end if;
  elsif p_estado = 'RECHAZADA' then
    if not yo.sistemas and privado.parametro_cuentas('autorizador_alta_director') is distinct from yo.id::text then
      raise exception 'Solo quien autoriza altas de Director o alguien con la bandera Sistemas puede rechazar una solicitud.'
        using errcode = 'insufficient_privilege';
    end if;
  else
    raise exception 'El cierre debe ser RECHAZADA o CANCELADA.'
      using errcode = 'check_violation';
  end if;

  update public.solicitudes_alta_director set estado = p_estado where id = p_solicitud;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Permisos de ejecución: solo authenticated (con aal2, revisado adentro)
-- -----------------------------------------------------------------------------
revoke execute on function public.validar_alta_cuenta(text, public.rol_usuario, uuid, uuid, uuid)                    from public, anon;
revoke execute on function public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)           from public, anon;
revoke execute on function public.cambiar_a_externo(uuid, uuid)                                                       from public, anon;
revoke execute on function public.cambiar_patrocinador(uuid, uuid)                                                    from public, anon;
revoke execute on function public.modificar_cuenta(uuid, text, text, uuid, public.rol_usuario, uuid)                 from public, anon;
revoke execute on function public.desactivar_cuenta(uuid)                                                             from public, anon;
revoke execute on function public.reactivar_cuenta(uuid)                                                              from public, anon;
revoke execute on function public.solicitar_alta_director(text, text, uuid, uuid, uuid)                              from public, anon;
revoke execute on function public.autorizar_alta_director(uuid, text)                                                 from public, anon;
revoke execute on function public.cerrar_solicitud_director(uuid, text)                                               from public, anon;

grant execute on function public.validar_alta_cuenta(text, public.rol_usuario, uuid, uuid, uuid)                     to authenticated;
grant execute on function public.registrar_cuenta(uuid, text, public.rol_usuario, uuid, uuid, text, uuid)            to authenticated;
grant execute on function public.cambiar_a_externo(uuid, uuid)                                                        to authenticated;
grant execute on function public.cambiar_patrocinador(uuid, uuid)                                                     to authenticated;
grant execute on function public.modificar_cuenta(uuid, text, text, uuid, public.rol_usuario, uuid)                  to authenticated;
grant execute on function public.desactivar_cuenta(uuid)                                                              to authenticated;
grant execute on function public.reactivar_cuenta(uuid)                                                               to authenticated;
grant execute on function public.solicitar_alta_director(text, text, uuid, uuid, uuid)                               to authenticated;
grant execute on function public.autorizar_alta_director(uuid, text)                                                  to authenticated;
grant execute on function public.cerrar_solicitud_director(uuid, text)                                                to authenticated;
