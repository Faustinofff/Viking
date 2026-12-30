-- ============================================================
-- VIKING — MIGRACIÓN: slug público para login de gimnasio
-- ============================================================
-- Agrega un identificador público único y estable a cada gimnasio.
-- Se usa en la URL /g/<slug> para el acceso exclusivo de socios.
--
-- Idempotente. No modifica datos existentes.
-- ============================================================

alter table public.gyms
  add column if not exists slug text;

-- Único (case-insensitive) cuando está definido. Permite NULL para gyms
-- existentes que aún no configuraron su link.
create unique index if not exists gyms_slug_unique_idx
  on public.gyms (lower(slug))
  where slug is not null;

-- Formato permitido: minúsculas, números y guiones (3-48 chars).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'gyms_slug_format_chk'
  ) then
    alter table public.gyms
      add constraint gyms_slug_format_chk
      check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$');
  end if;
end $$;
