-- =============================================================================
-- Migración: mfa_aal2
-- Segundo factor obligatorio en la base: sin una sesión aal2 (contraseña más
-- el código TOTP) no se lee ni se escribe nada.
-- Son 7 políticas RESTRICTIVAS, una por tabla (6 en public y storage.objects),
-- para el rol authenticated y para toda operación. Postgres las suma con AND a
-- las 14 políticas permisivas existentes: quien hoy ve o escribe algo lo sigue
-- haciendo, pero solo con aal2. Ninguna de esas 14 políticas cambia.
-- Solo using, sin with check, como la plantilla de la guía oficial de MFA de
-- Supabase (supabase.com/docs/guides/auth/auth-mfa): en una política para
-- todas las operaciones sin with check, Postgres usa el mismo using para
-- revisar insert y update, así que también bloquea las escrituras.
-- =============================================================================

create policy "organizaciones: exigir segundo factor (aal2)"
  on public.organizaciones
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "sucursales: exigir segundo factor (aal2)"
  on public.sucursales
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "usuarios: exigir segundo factor (aal2)"
  on public.usuarios
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "prospectos: exigir segundo factor (aal2)"
  on public.prospectos
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "biblioteca: exigir segundo factor (aal2)"
  on public.biblioteca
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "biblioteca_carpetas: exigir segundo factor (aal2)"
  on public.biblioteca_carpetas
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );

create policy "almacenamiento: exigir segundo factor (aal2)"
  on storage.objects
  as restrictive
  to authenticated
  using ( (select auth.jwt()->>'aal') = 'aal2' );
