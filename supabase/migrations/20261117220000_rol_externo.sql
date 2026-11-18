-- =============================================================================
-- Migración: rol_externo
-- Rol de negocio nuevo EXTERNO, junto a DIRECTOR_REGIONAL, GERENTE y EJECUTIVO
-- (plan de la Red de externos, paso 71, R2).
-- Va sola en su archivo: Postgres no deja usar un valor nuevo de un enum en la
-- misma transacción en que se agrega (manual de Postgres 17, ALTER TYPE). Nada
-- aquí lo usa; las reglas de quién puede ser externo, su patrocinador y su
-- historial van en migraciones posteriores (R3).
-- =============================================================================

alter type public.rol_usuario add value 'EXTERNO';
