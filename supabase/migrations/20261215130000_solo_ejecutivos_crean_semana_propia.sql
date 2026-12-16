-- =============================================================================
-- Migración: solo_ejecutivos_crean_semana_propia
-- Decisión 2 de Fernando del 15/12/2026
-- (plan: C:\dev\informes\login_google_plan.md §15).
--
-- El GERENTE y el DIRECTOR_REGIONAL dejan de crear y editar su propio plan y
-- su propia proyección. Siguen creando y editando los de su equipo, como en la
-- rebanada 4.
--
-- Qué cambia: privado.puede_editar_semana_de. La rama del DUEÑO pide ahora
-- rol EJECUTIVO; antes (20261215120000_solo_ejecutivos_envian.sql) aceptaba
-- cualquier rol interno. Esa función es la regla de TODAS las políticas de
-- crear, editar y borrar versiones, bloques y filas, que no se tocan.
--
-- Qué NO cambia:
--   - La rama del SUPERIOR: el gerente (cadena de mando) o el Director
--     Regional de la organización, sobre un EJECUTIVO activo.
--   - Las políticas de lectura, el envío (solo el EJECUTIVO dueño, migración
--     20261215120000) y el segundo factor.
--
-- No cambia ninguna migración anterior.
-- =============================================================================

create or replace function privado.puede_editar_semana_de(p_ejecutivo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from privado.usuario_actual() yo
    where (
         yo.id = p_ejecutivo
         and yo.rol = 'EJECUTIVO'
       )
       or (
         exists (
           select 1
           from public.usuarios d
           where d.id = p_ejecutivo
             and d.rol = 'EJECUTIVO'
             and d.activo
         )
         and (
           (yo.rol = 'GERENTE' and p_ejecutivo in (select privado.subordinados(yo.id)))
           or (yo.rol = 'DIRECTOR_REGIONAL' and p_ejecutivo in (select privado.usuarios_de_mi_organizacion()))
         )
       )
  );
$$;

comment on function privado.puede_editar_semana_de(uuid) is
  'Quién escribe el plan y la proyección de p_ejecutivo: el dueño, si es EJECUTIVO (el gerente, el director y el externo no tienen plan ni proyección propios); su gerente (cadena de mando) o el Director Regional de su organización, si es un EJECUTIVO activo.';

revoke execute on function privado.puede_editar_semana_de(uuid) from public, anon;
grant  execute on function privado.puede_editar_semana_de(uuid) to authenticated;
