-- =============================================================================
-- Migración: cliente_tiene_origen_publica
-- Decisión h, V-5 (plan C:\dev\informes\cartera_propia_tramo7_v5_plan.md §2).
--
-- La ficha /clientes/[id] necesita distinguir «Origen no visible» de «sin
-- origen». privado.cliente_tiene_origen (migración 20261221130000) responde eso,
-- pero el esquema privado no está expuesto en la API. Esta función envoltorio
-- en public solo la llama: los controles (sesión aal2 y
-- privado.puede_leer_cartera_de) son los de privado, sin copiarlos. No escribe
-- nada ni devuelve datos del prospecto.
--
-- security definer, como las demás funciones de public (inventario en
-- tests/rls/cuentas_escritura.rls.test.ts y scripts/mutacion.mjs). auth.jwt()
-- sigue siendo el de quien llama.
-- =============================================================================

create function public.cliente_tiene_origen(p_cliente uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select privado.cliente_tiene_origen(p_cliente);
$$;

revoke execute on function public.cliente_tiene_origen(uuid) from public, anon, service_role;
grant execute on function public.cliente_tiene_origen(uuid) to authenticated;
