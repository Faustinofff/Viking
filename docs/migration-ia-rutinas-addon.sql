-- ============================================================
-- Viking — MIGRACIÓN: adicional "Viking IA — Rutinas"
-- ============================================================
-- Agrega el adicional opcional de generación de rutinas con IA:
--   $10.000 ARS por período · 20 generaciones exitosas por período.
--
-- SEGURIDAD
--   · Todo el estado vive en tablas server-only con RLS habilitado y SIN policies.
--   · El frontend NO puede leer ni escribir estas tablas.
--   · Solo el backend (service_role) ejecuta las funciones RPC.
--   · `profiles.avatar_url` NUNCA autoriza IA: el usuario puede editarlo.
--
-- CÓMO APLICAR
--   1. Abrir Supabase → SQL Editor.
--   2. Pegar TODO este archivo y ejecutar (Run).
--   3. Verificar que las 3 tablas y las 8 funciones existan (queries al final).
--   4. Reiniciar el deploy de la app (o esperar el redeploy) para que el
--      backend encuentre las funciones nuevas.
--
-- La migración es idempotente: se puede volver a ejecutar sin duplicar datos.
-- ============================================================

create extension if not exists pgcrypto;

-- ── 1) Acceso al adicional (una fila por coach) ─────────────
create table if not exists public.ai_routine_access (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  fuente     text not null default 'manual'
             check (fuente in ('suscripcion', 'manual', 'legacy')),
  activo     boolean not null default true,
  notas      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── 2) Créditos del período actual (una fila por coach) ─────
create table if not exists public.ai_routine_credits (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  fuente         text not null default 'manual'
                 check (fuente in ('suscripcion', 'manual', 'legacy')),
  periodo_inicio timestamptz not null,
  periodo_fin    timestamptz not null,
  total          integer not null default 20 check (total >= 0),
  usadas         integer not null default 0 check (usadas >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ── 3) Reservas atómicas (una por generación en curso) ──────
create table if not exists public.ai_routine_reservations (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  generacion_id text,
  estado        text not null default 'reservada'
                check (estado in ('reservada', 'usada', 'liberada')),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '15 minutes'),
  resolved_at   timestamptz
);

create index if not exists ai_routine_reservations_user_estado_idx
  on public.ai_routine_reservations (user_id, estado, expires_at);

-- ── RLS: habilitado, sin policies → solo service_role ───────
alter table public.ai_routine_access        enable row level security;
alter table public.ai_routine_credits       enable row level security;
alter table public.ai_routine_reservations  enable row level security;

-- ── 4) Estado actual del coach ──────────────────────────────
create or replace function public.ai_routine_estado(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acc  public.ai_routine_access%rowtype;
  v_cred public.ai_routine_credits%rowtype;
  v_reservadas int := 0;
  v_ahora timestamptz := now();
begin
  select * into v_acc from public.ai_routine_access where user_id = p_user;
  if not found then
    return jsonb_build_object('acceso', false, 'motivo', 'sin_acceso');
  end if;
  if not v_acc.activo then
    return jsonb_build_object(
      'acceso', false,
      'fuente', v_acc.fuente,
      'motivo', 'desactivado'
    );
  end if;

  select * into v_cred from public.ai_routine_credits where user_id = p_user;
  if not found or v_cred.periodo_fin <= v_ahora then
    return jsonb_build_object(
      'acceso', false,
      'fuente', coalesce(v_cred.fuente, v_acc.fuente),
      'motivo', 'periodo_vencido',
      'periodo_fin', v_cred.periodo_fin
    );
  end if;

  select count(*) into v_reservadas
    from public.ai_routine_reservations
   where user_id = p_user
     and estado = 'reservada'
     and expires_at > v_ahora;

  return jsonb_build_object(
    'acceso', true,
    'fuente', v_cred.fuente,
    'total', v_cred.total,
    'usadas', v_cred.usadas,
    'reservadas', v_reservadas,
    'disponibles', greatest(v_cred.total - v_cred.usadas - v_reservadas, 0),
    'periodo_inicio', v_cred.periodo_inicio,
    'periodo_fin', v_cred.periodo_fin,
    'renovacion', v_cred.periodo_fin
  );
end;
$$;

-- ── 5) Acceso legacy de prueba (allowlist de emails) ────────
-- Crea un período manual de 30 días SOLO si el coach no tiene créditos
-- vigentes. No pisa una suscripción paga ni reactiva un acceso desactivado.
create or replace function public.ai_routine_legacy(p_user uuid, p_total integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acc  public.ai_routine_access%rowtype;
  v_cred public.ai_routine_credits%rowtype;
  v_ahora timestamptz := now();
begin
  select * into v_acc from public.ai_routine_access where user_id = p_user;
  if not found then
    insert into public.ai_routine_access (user_id, fuente, activo, notas)
    values (p_user, 'legacy', true, 'Acceso legacy de prueba');
  elsif v_acc.activo = false then
    -- Un admin lo desactivó: no lo reactivamos automáticamente.
    return public.ai_routine_estado(p_user);
  end if;

  select * into v_cred from public.ai_routine_credits where user_id = p_user for update;
  if not found or v_cred.periodo_fin <= v_ahora then
    insert into public.ai_routine_credits
      (user_id, fuente, periodo_inicio, periodo_fin, total, usadas)
    values
      (p_user, 'legacy', v_ahora, v_ahora + interval '30 days', greatest(p_total, 1), 0)
    on conflict (user_id) do update
      set fuente = 'legacy',
          periodo_inicio = v_ahora,
          periodo_fin = v_ahora + interval '30 days',
          total = greatest(p_total, 1),
          usadas = 0,
          updated_at = v_ahora;
  end if;

  return public.ai_routine_estado(p_user);
end;
$$;

-- ── 6) Reservar una generación (atómico) ────────────────────
create or replace function public.ai_routine_reservar(
  p_user uuid,
  p_reserva uuid,
  p_generacion text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acc  public.ai_routine_access%rowtype;
  v_cred public.ai_routine_credits%rowtype;
  v_reservadas int := 0;
  v_ahora timestamptz := now();
begin
  select * into v_acc from public.ai_routine_access where user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'sin_acceso');
  end if;
  if not v_acc.activo then
    return jsonb_build_object('ok', false, 'motivo', 'desactivado', 'fuente', v_acc.fuente);
  end if;

  select * into v_cred from public.ai_routine_credits where user_id = p_user for update;
  if not found or v_cred.periodo_fin <= v_ahora then
    return jsonb_build_object(
      'ok', false,
      'motivo', 'periodo_vencido',
      'fuente', coalesce(v_cred.fuente, v_acc.fuente),
      'periodo_fin', v_cred.periodo_fin
    );
  end if;

  -- Las reservas vencidas (proceso caído) no bloquean créditos.
  update public.ai_routine_reservations
     set estado = 'liberada', resolved_at = v_ahora
   where user_id = p_user
     and estado = 'reservada'
     and expires_at <= v_ahora;

  select count(*) into v_reservadas
    from public.ai_routine_reservations
   where user_id = p_user
     and estado = 'reservada'
     and expires_at > v_ahora;

  if v_cred.usadas + v_reservadas >= v_cred.total then
    return jsonb_build_object(
      'ok', false,
      'motivo', 'sin_creditos',
      'fuente', v_cred.fuente,
      'total', v_cred.total,
      'usadas', v_cred.usadas,
      'reservadas', v_reservadas,
      'periodo_fin', v_cred.periodo_fin
    );
  end if;

  insert into public.ai_routine_reservations (id, user_id, generacion_id)
  values (p_reserva, p_user, p_generacion)
  on conflict (id) do nothing;

  return jsonb_build_object(
    'ok', true,
    'fuente', v_cred.fuente,
    'total', v_cred.total,
    'usadas', v_cred.usadas,
    'reservadas', v_reservadas + 1,
    'periodo_fin', v_cred.periodo_fin
  );
end;
$$;

-- ── 7) Consumir la reserva (generación exitosa) ─────────────
create or replace function public.ai_routine_consumir(p_user uuid, p_reserva uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res  public.ai_routine_reservations%rowtype;
  v_cred public.ai_routine_credits%rowtype;
  v_ahora timestamptz := now();
begin
  select * into v_res
    from public.ai_routine_reservations
   where id = p_reserva and user_id = p_user
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'reserva_inexistente');
  end if;

  -- Idempotente: un reintento no descuenta dos veces.
  if v_res.estado = 'usada' then
    select * into v_cred from public.ai_routine_credits where user_id = p_user;
    return jsonb_build_object(
      'ok', true,
      'duplicado', true,
      'fuente', v_cred.fuente,
      'total', v_cred.total,
      'usadas', v_cred.usadas,
      'periodo_fin', v_cred.periodo_fin
    );
  end if;

  if v_res.estado = 'liberada' then
    return jsonb_build_object('ok', false, 'motivo', 'reserva_liberada');
  end if;

  update public.ai_routine_reservations
     set estado = 'usada', resolved_at = v_ahora
   where id = p_reserva;

  update public.ai_routine_credits
     set usadas = usadas + 1, updated_at = v_ahora
   where user_id = p_user
   returning * into v_cred;

  return jsonb_build_object(
    'ok', true,
    'fuente', v_cred.fuente,
    'total', v_cred.total,
    'usadas', v_cred.usadas,
    'periodo_fin', v_cred.periodo_fin
  );
end;
$$;

-- ── 8) Liberar la reserva (generación fallida) ──────────────
create or replace function public.ai_routine_liberar(p_user uuid, p_reserva uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_routine_reservations
     set estado = 'liberada', resolved_at = now()
   where id = p_reserva
     and user_id = p_user
     and estado = 'reservada';

  return jsonb_build_object('ok', true);
end;
$$;

-- ── 9) Renovar período (idempotente) ────────────────────────
-- Solo reinicia `usadas` cuando el nuevo período termina MÁS ADELANTE que el
-- actual (margen de 1 hora). Webhooks/eventos duplicados no reinician créditos.
create or replace function public.ai_routine_renovar(
  p_user uuid,
  p_fuente text,
  p_periodo_inicio timestamptz,
  p_periodo_fin timestamptz,
  p_total integer default 20
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acc  public.ai_routine_access%rowtype;
  v_cred public.ai_routine_credits%rowtype;
  v_existe boolean := false;
  v_fuente text := p_fuente;
  v_total integer := greatest(coalesce(p_total, 20), 1);
  v_ahora timestamptz := now();
begin
  if v_fuente not in ('suscripcion', 'manual', 'legacy') then
    v_fuente := 'manual';
  end if;

  select * into v_cred
    from public.ai_routine_credits
   where user_id = p_user
   for update;
  v_existe := found;

  -- Sin avance real del período: se mantiene el consumo actual.
  if v_existe and v_cred.periodo_fin >= p_periodo_fin - interval '1 hour' then
    -- Solo aseguramos que el acceso esté activo; no cambiamos la fuente.
    insert into public.ai_routine_access (user_id, fuente, activo, updated_at)
    values (p_user, v_fuente, true, v_ahora)
    on conflict (user_id) do update
      set activo = true, updated_at = v_ahora;

    return jsonb_build_object(
      'ok', true,
      'renovado', false,
      'fuente', v_cred.fuente,
      'total', v_cred.total,
      'usadas', v_cred.usadas,
      'periodo_fin', v_cred.periodo_fin
    );
  end if;

  insert into public.ai_routine_access (user_id, fuente, activo, updated_at)
  values (p_user, v_fuente, true, v_ahora)
  on conflict (user_id) do update
    set fuente = excluded.fuente, activo = true, updated_at = v_ahora;

  if v_existe then
    update public.ai_routine_credits
       set fuente = v_fuente,
           periodo_inicio = p_periodo_inicio,
           periodo_fin = p_periodo_fin,
           total = v_total,
           usadas = 0,
           updated_at = v_ahora
     where user_id = p_user;
  else
    insert into public.ai_routine_credits
      (user_id, fuente, periodo_inicio, periodo_fin, total, usadas)
    values
      (p_user, v_fuente, p_periodo_inicio, p_periodo_fin, v_total, 0);
  end if;

  return jsonb_build_object(
    'ok', true,
    'renovado', true,
    'fuente', v_fuente,
    'total', v_total,
    'usadas', 0,
    'periodo_fin', p_periodo_fin
  );
end;
$$;

-- ── 10) Desactivar acceso (admin / renovación sin IA) ───────
create or replace function public.ai_routine_desactivar(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_routine_access
     set activo = false, updated_at = now()
   where user_id = p_user;

  return jsonb_build_object('ok', true);
end;
$$;

-- Igual que la anterior, pero SOLO si el acceso vino de la suscripción.
-- Un permiso manual del admin no se retira al renovar un plan sin IA.
create or replace function public.ai_routine_desactivar_suscripcion(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_routine_access
     set activo = false, updated_at = now()
   where user_id = p_user
     and fuente = 'suscripcion';

  return jsonb_build_object('ok', true);
end;
$$;

-- ── Permisos: solo el backend (service_role) ────────────────
revoke all on function public.ai_routine_estado(uuid) from public, anon, authenticated;
revoke all on function public.ai_routine_legacy(uuid, integer) from public, anon, authenticated;
revoke all on function public.ai_routine_reservar(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.ai_routine_consumir(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_routine_liberar(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_routine_renovar(uuid, text, timestamptz, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.ai_routine_desactivar(uuid) from public, anon, authenticated;
revoke all on function public.ai_routine_desactivar_suscripcion(uuid) from public, anon, authenticated;

grant execute on function public.ai_routine_estado(uuid) to service_role;
grant execute on function public.ai_routine_legacy(uuid, integer) to service_role;
grant execute on function public.ai_routine_reservar(uuid, uuid, text) to service_role;
grant execute on function public.ai_routine_consumir(uuid, uuid) to service_role;
grant execute on function public.ai_routine_liberar(uuid, uuid) to service_role;
grant execute on function public.ai_routine_renovar(uuid, text, timestamptz, timestamptz, integer) to service_role;
grant execute on function public.ai_routine_desactivar(uuid) to service_role;
grant execute on function public.ai_routine_desactivar_suscripcion(uuid) to service_role;

-- ============================================================
-- VERIFICACIÓN (ejecutar después de la migración)
-- ============================================================
-- select table_name from information_schema.tables
--  where table_schema = 'public' and table_name like 'ai_routine_%';
--
-- select routine_name from information_schema.routines
--  where routine_schema = 'public' and routine_name like 'ai_routine_%'
--  order by routine_name;
--
-- select relname, relrowsecurity from pg_class
--  where relname like 'ai_routine_%';
-- ============================================================
