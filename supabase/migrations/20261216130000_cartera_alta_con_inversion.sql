-- =============================================================================
-- Rebanada 7, tramo 3: alta atómica de un cliente con su primera inversión.
-- Decisión de Fernando (16/12/2026): el alta es todo o nada. Si la inversión
-- falla, el cliente tampoco se guarda (ni su historial).
--
-- Con la Data API, dos inserts son dos transacciones, y compensar no sirve
-- (nadie borra; archivar deja al cliente guardado). Esta función hace los dos
-- inserts en una sola llamada, que es una sola transacción: cualquier error
-- deshace el cliente, la inversión y el alta en el historial (que escribe el
-- disparador cartera_clientes_historial_alta).
--
-- security invoker: corre con los permisos del usuario, así que aplican igual
-- que en el insert directo la RLS (solo EJECUTIVO y EXTERNO dan de alta, aal2,
-- usuario activo), los permisos por columna (sin ejecutivo_id ni folio: los
-- pone la base), las restricciones y la guardia de datos sensibles.
-- No modifica la migración 20261216120000_cartera_propia.sql.
-- =============================================================================

create function public.crear_cliente_con_inversion(
  p_nombre            text,
  p_telefono          text,
  p_notas             text,
  p_monto             numeric,
  p_fecha_vencimiento date,
  p_fecha_deposito    date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cliente uuid;
begin
  insert into public.cartera_clientes (nombre, telefono, notas)
  values (p_nombre, p_telefono, coalesce(p_notas, ''))
  returning id into v_cliente;

  insert into public.cartera_inversiones (cliente_id, monto, fecha_vencimiento, fecha_deposito)
  values (v_cliente, p_monto, p_fecha_vencimiento, p_fecha_deposito);

  return v_cliente;
end;
$$;

comment on function public.crear_cliente_con_inversion(text, text, text, numeric, date, date) is
  'Alta atómica de un cliente de la cartera propia con su primera inversión (MXN). security invoker: mismas reglas que el insert directo. Devuelve el id del cliente.';

-- Solo el rol authenticated la llama.
revoke execute on function public.crear_cliente_con_inversion(text, text, text, numeric, date, date)
  from public, anon, service_role;
grant execute on function public.crear_cliente_con_inversion(text, text, text, numeric, date, date)
  to authenticated;
