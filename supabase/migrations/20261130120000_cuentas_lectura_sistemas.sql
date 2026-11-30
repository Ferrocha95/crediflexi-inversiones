-- =============================================================================
-- Migración: cuentas_lectura_sistemas
-- Plan de la Red de externos (paso 71), R6a: la bandera Sistemas también LEE.
-- Decisión de Fernando (30/11/2026), opción A con alcance «todas las
-- organizaciones»:
--   La política de lectura de public.usuarios (R3, organizacion_rls) contempla
--   al propio usuario, al gerente con sus subordinados y al director con su
--   organización, pero NO la bandera Sistemas. Las funciones de escritura sí dan
--   alcance global a quien tiene la bandera (privado.exigir_alcance_sucursal con
--   yo.sistemas), así que la lista /cuentas (R6) necesita que también LEA. Se
--   agrega una rama: quien tiene la bandera lee todas las cuentas de todas las
--   organizaciones. Las otras tres ramas quedan idénticas.
-- Es RLS, no grants: no se toca ningún permiso ni ninguna otra política. La
-- política nunca consulta public.usuarios directamente (todo pasa por funciones
-- security definer), así que no hay recursión.
-- =============================================================================

alter policy "usuarios: leer según rol y cadena de mando"
  on public.usuarios
  using (
    id in (
      select yo.id
      from privado.usuario_actual() yo
    )
    or id in (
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
      and privado.sucursal_visible(sucursal_id)
    )
    -- ADVERTENCIA: esta rama es un ensanche PERMANENTE. Cualquier SELECT directo
    -- futuro sobre public.usuarios con sesión Sistemas verá todas las
    -- organizaciones, no solo las del contexto. Auditado el 30/11/2026: hoy
    -- ninguna otra política, vista ni función invoker lee usuarios directamente
    -- (todas pasan por funciones privado.* security definer, que no dependen de
    -- esta política), así que no hay fuga de visibilidad en otro lado. Si en el
    -- futuro se agrega una lectura directa de usuarios, reconsidera este alcance.
    or exists (
      select 1
      from privado.usuario_actual() yo
      where yo.sistemas
    )
  );
