-- =============================================================================
-- Migración: cuentas_amarre_invitacion
-- Plan de la Red de externos (paso 71), R5a: atar la invitación a quien la manda.
-- Decisión de Fernando (19/11/2026): al invitar, el módulo del servidor (con la
-- llave secreta) guarda en app_metadata.alta quién invitó (usuarios.id), la
-- organización y la sucursal; app_metadata solo lo escribe el administrador,
-- nunca el propio usuario. registrar_cuenta exige que las tres coincidan con
-- esta alta antes de crear la fila. Así una cuenta invitada por un alta no se
-- puede registrar desde otra (aunque su auth_id, un uuid aleatorio, se filtrara).
--
-- Solo cambia registrar_cuenta (create or replace conserva sus grants de R4).
-- validar_alta_cuenta (prueba en seco, antes de invitar) no mira app_metadata:
-- la cuenta todavía no existe.
-- =============================================================================

create or replace function public.registrar_cuenta(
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
  yo         public.usuarios := privado.exigir_administrador();
  correo     text;
  invitado   timestamptz;
  confirmado timestamptz;
  alta       jsonb;
  nuevo      uuid;
begin
  select a.email, a.invited_at, a.email_confirmed_at, a.raw_app_meta_data -> 'alta'
    into correo, invitado, confirmado, alta
    from auth.users a
   where a.id = p_auth_id;
  if not found or invitado is null then
    raise exception 'La cuenta de acceso no existe o no fue invitada.'
      using errcode = 'check_violation',
            hint = 'Da de alta a la persona con una invitación desde la app.';
  end if;
  if confirmado is not null then
    raise exception 'La cuenta de acceso ya aceptó la invitación: no se puede registrar como alta nueva.'
      using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.usuarios u where u.auth_id = p_auth_id) then
    raise exception 'Esa cuenta de acceso ya está registrada en la app.'
      using errcode = 'check_violation';
  end if;

  perform privado.validar_alta(yo, correo, p_rol, p_sucursal, p_jefe, p_solicitud);

  -- Amarre (R5a): la invitación trae quién la mandó, a qué organización y a qué
  -- sucursal; las tres tienen que coincidir con esta alta.
  if alta is null
     or (alta ->> 'invitado_por') is distinct from yo.id::text
     or (alta ->> 'sucursal_id') is distinct from p_sucursal::text
     or (alta ->> 'organizacion_id') is distinct from
        (select s.organizacion_id::text from public.sucursales s where s.id = p_sucursal) then
    raise exception 'Esta invitación no corresponde a esta alta: quién invitó, la organización y la sucursal deben coincidir.'
      using errcode = 'check_violation',
            hint = 'Registra la cuenta desde la misma alta con la que se mandó la invitación.';
  end if;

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
