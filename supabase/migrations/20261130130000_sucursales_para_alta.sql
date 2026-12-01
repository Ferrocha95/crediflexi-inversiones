-- =============================================================================
-- Migración: sucursales_para_alta
-- Plan de la Red de externos (paso 71), R6b: el selector de sucursales del alta
-- por invitación (/cuentas/nueva).
--
-- La política base de public.sucursales (sucursal_visible) NO contempla la
-- bandera Sistemas: tiene el mismo hueco que tenía usuarios antes de R6a. En vez
-- de ensancharla (lo que daría visibilidad global de sucursales a Sistemas en
-- CUALQUIER lectura directa), se agrega una lectura security definer ACOTADA,
-- solo para poblar el selector del alta, con EXACTAMENTE el mismo alcance que ya
-- aplica dar de alta (privado.exigir_alcance_sucursal):
--   - Sistemas: todas las sucursales, de todas las organizaciones.
--   - Director Regional: solo las de su organización.
--   - Cualquier otro (no administra cuentas): privado.exigir_administrador() lo
--     rechaza con insufficient_privilege, igual que validar_alta_cuenta.
-- Radio cero: no se toca ninguna política, permiso de tabla ni la función
-- sucursal_visible.
--
-- ADVERTENCIA: la condición `yo.sistemas or s.organizacion_id =
-- mia.organizacion_id` es un ESPEJO INLINE de la regla de
-- privado.exigir_alcance_sucursal() (no se llama porque esa función valida una
-- sucursal puntual, no filtra un conjunto). Si la regla de alcance cambia algún
-- día, hay que actualizar los dos lados — esta función no se actualiza sola.
-- =============================================================================

create function public.sucursales_para_alta()
returns table (id uuid, nombre text, organizacion_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.nombre, s.organizacion_id
  from privado.exigir_administrador() yo
  join public.sucursales mia on mia.id = yo.sucursal_id
  cross join public.sucursales s
  where yo.sistemas
     or s.organizacion_id = mia.organizacion_id
  order by s.nombre;
$$;

revoke execute on function public.sucursales_para_alta() from public, anon;
grant execute on function public.sucursales_para_alta() to authenticated;
