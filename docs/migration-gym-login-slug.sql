-- ============================================================
-- VIKING — MIGRACIÓN: slug público para login de gimnasio
-- ============================================================
-- Agrega un identificador público único y estable a cada gimnasio.
-- Se usa en la URL /g/<slug> para el acceso exclusivo de socios.
--
-- Idempotente. NO borra ni modifica datos existentes: sólo completa
-- `slug` en las filas donde actualmente es NULL.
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

-- Backfill automático y estable para los gimnasios que ya existían.
-- Respeta slugs ya definidos; en caso de colisión agrega sufijo estable
-- derivado del id del gimnasio (idempotente: NO cambia en ejecuciones futuras).
do $$
declare
  g record;
  base text;
  candidate text;
  sufix text;
  n int;
begin
  for g in select id, name from public.gyms where slug is null order by created_at, id loop
    base := lower(regexp_replace(
      translate(
        regexp_replace(coalesce(g.name, 'gimnasio'), '[^a-zA-Z0-9 ]', ' ', 'g'),
        'áéíóúñÁÉÍÓÚÜü', 'aeiounAEIOUUu'
      ),
      ' +', '-', 'g'
    ));
    base := trim(both '-' from base);
    if length(base) < 3 then base := 'gimnasio'; end if;
    base := left(base, 40);
    if base in ('login','dashboard','alumno','admin','api','auth','l','g','politica-de-privacidad','terminos') then
      base := 'gym-' || base;
    end if;

    sufix := substr(replace(g.id::text, '-', ''), 1, 6);
    candidate := base;
    n := 0;
    while exists (select 1 from public.gyms where lower(slug) = candidate and id <> g.id) loop
      n := n + 1;
      candidate := left(base, 36) || '-' || sufix || case when n > 1 then '-' || n::text else '' end;
    end loop;

    update public.gyms set slug = candidate where id = g.id and slug is null;
  end loop;
end $$;
