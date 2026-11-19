-- =============================================================================
-- Migración: cuentas_bandera_sistemas
-- Plan de la Red de externos (paso 71), R4b: proteger la bandera Sistemas en
-- los cambios de cuenta que R4 dejó sin cubrir.
-- Decisión de Fernando (19/11/2026), opciones a y b:
--   a) La protección que hoy tienen desactivar_cuenta y reactivar_cuenta
--      (a alguien con la bandera Sistemas solo lo administra otra persona con la
--      bandera) se extiende a modificar_cuenta, cambiar_patrocinador y
--      cambiar_a_externo.
--   b) sistemas = true y rol = EXTERNO nunca coexisten, sin importar el camino:
--      lo garantiza una restricción de la tabla, además del mensaje claro en
--      cambiar_a_externo.
-- No se tocan permisos (create or replace conserva los grants de R4) ni la
-- bandera sistemas, que sigue cambiándose solo por SQL.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Opción b: la restricción de la tabla (la garantía de fondo)
-- -----------------------------------------------------------------------------
alter table public.usuarios
  add constraint usuarios_sistemas_no_externo
  check (not (sistemas and rol = 'EXTERNO'));

comment on constraint usuarios_sistemas_no_externo on public.usuarios is
  'R4b (opción b): una cuenta con la bandera Sistemas no puede ser externa, llegue por donde llegue el intento.';


-- -----------------------------------------------------------------------------
-- 2. Opción a: revisión común (hermana de exigir_director_solo_sistemas)
-- A alguien con la bandera solo lo administra otra persona con la bandera.
-- -----------------------------------------------------------------------------
create function privado.exigir_bandera_solo_sistemas(yo public.usuarios, otro public.usuarios)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if otro.sistemas and not yo.sistemas then
    raise exception 'A alguien con la bandera Sistemas solo lo puede administrar otra persona con la bandera Sistemas.'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

revoke execute on function privado.exigir_bandera_solo_sistemas(public.usuarios, public.usuarios) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Las tres funciones, con la protección agregada (lo demás, igual que R4)
-- -----------------------------------------------------------------------------

-- cambiar_a_externo: opción b. Una cuenta con la bandera no puede ser externa;
-- la restricción de la tabla ya lo impide, pero aquí se da el mensaje claro en
-- vez de dejar que salte la restricción. Esto cubre también la opción a: ni un
-- Director ni nadie puede pasarla a externo.
create or replace function public.cambiar_a_externo(p_usuario uuid, p_patrocinador uuid default null)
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
  if otro.sistemas then
    raise exception 'Una cuenta con la bandera Sistemas no puede ser externa.'
      using errcode = 'check_violation',
            hint = 'Quítale la bandera Sistemas (por SQL) antes de pasarla a externo.';
  end if;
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

-- cambiar_patrocinador: opción a.
create or replace function public.cambiar_patrocinador(p_usuario uuid, p_jefe uuid)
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
  perform privado.exigir_bandera_solo_sistemas(yo, otro);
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

-- modificar_cuenta: opción a. (El paso a externo sigue bloqueado como en R4.)
create or replace function public.modificar_cuenta(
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
  perform privado.exigir_bandera_solo_sistemas(yo, otro);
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
