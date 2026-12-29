-- ============================================================
-- VIKING — MIGRACIÓN: MÓDULO GYM (integral)
-- ============================================================
-- Una única fuente de verdad para socios, DNI, pagos, vencimientos,
-- ingresos y avisos automáticos.
--
-- Reutiliza:
--   * profiles (capacidad gym_enabled, mismo patrón que branding_enabled)
--   * gyms y coach_gyms (tablas existentes, vacías)
--   * coach_students (relación coach/alumno existente)
--   * notifications (canal operativo existente, hoy sin uso)
--
-- SEGURIDAD
--   * Todas las tablas nuevas tienen RLS habilitado SIN policies:
--     únicamente service_role (backend) puede leer/escribir.
--   * El DNI se guarda en una tabla separada (gym_member_identities)
--     con RLS estricto: el socio autenticado sólo puede ver su propio DNI;
--     los coaches/admin NO pueden consultarlo directamente desde el frontend.
--   * El DNI NO se guarda en el historial de ingresos ni en pagos.
--   * Los ingresos son inmutables para roles no service_role.
--
-- ZONA HORARIA
--   * Todas las fechas de vencimiento son DATE (día civil del gimnasio).
--   * El gimnasio define su zona horaria en gyms.timezone (por defecto
--     America/Argentina/Buenos_Aires). La fecha "hoy" se calcula siempre
--     en esa zona horaria con (now() AT TIME ZONE gyms.timezone)::date.
--   * Sin días de gracia: vencimiento >= hoy permite ingreso; < hoy deniega.
--
-- CÓMO APLICAR
--   1. Supabase → SQL Editor → pegar TODO y ejecutar (Run).
--   2. Habilitar extensión pg_cron en Supabase (Dashboard → Database →
--      Extensions → pg_cron) y ejecutar la sección 10 (programación).
--   3. Verificar queries al final.
--
-- Idempotente: se puede volver a ejecutar sin duplicar datos.
-- ============================================================

create extension if not exists pgcrypto;
create extension if not exists "uuid-ossp";

-- ── 1) Capacidad `gym` del coach (patrón profiles.<permiso>_enabled) ──
alter table public.profiles
  add column if not exists gym_enabled boolean not null default false;

create index if not exists idx_profiles_gym_enabled on public.profiles(gym_enabled);

-- Extensión de gyms con zona horaria y logo (reutiliza tabla existente)
alter table public.gyms
  add column if not exists timezone text not null default 'America/Argentina/Buenos_Aires',
  add column if not exists logo_url text;

alter table public.gyms
  alter column timezone set default 'America/Argentina/Buenos_Aires';

-- ── 2) Socios del gimnasio ────────────────────────────────────────────
-- Un socio = un alumno (profiles.id) perteneciente al gimnasio de su coach.
-- Sin planes ni categorías: condiciones en notes (texto libre) e importes
-- reales en gym_payments.
create table if not exists public.gym_members (
  id              uuid primary key default gen_random_uuid(),
  gym_id          uuid not null references public.gyms(id) on delete cascade,
  coach_id        uuid not null references public.profiles(id) on delete cascade,
  student_id      uuid not null references public.profiles(id) on delete cascade,
  joined_at       date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (gym_id, student_id),
  unique (student_id)
);

create index if not exists gym_members_gym_idx on public.gym_members(gym_id);
create index if not exists gym_members_coach_idx on public.gym_members(coach_id);

-- ── 3) DNI: tabla separada y con RLS estricto ─────────────────────────
-- Guarda ÚNICAMENTE dígitos (7 u 8, sin ceros a la izquierda).
-- Unicidad por gimnasio: el mismo DNI puede pertenecer a socios de gimnasios
-- distintos, pero NO puede repetirse dentro del mismo gimnasio.
create table if not exists public.gym_member_identities (
  member_id     uuid primary key references public.gym_members(id) on delete cascade,
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  student_id    uuid not null references public.profiles(id) on delete cascade,
  dni_digits    text not null check (dni_digits ~ '^[1-9][0-9]{6,7}$'),
  verified_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (gym_id, dni_digits),
  unique (student_id)
);

create index if not exists gym_identities_gym_dni_idx
  on public.gym_member_identities(gym_id, dni_digits);

-- ── 4) Pagos confirmados (histórico inmutable) ────────────────────────
-- Cada pago es un registro independiente. Nunca se sobrescribe.
-- La vigencia se deriva SIEMPRE de la fecha de vencimiento del pago vigente
-- más reciente (por due_date, luego paid_on, luego created_at).
create table if not exists public.gym_payments (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null references public.gyms(id) on delete cascade,
  member_id     uuid not null references public.gym_members(id) on delete cascade,
  paid_on       date not null,
  amount        numeric(12,2) not null check (amount > 0),
  due_date      date not null,
  notes         text not null default '',
  confirmed     boolean not null default true,
  recorded_by   uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (due_date >= paid_on)
);

create index if not exists gym_payments_member_vigencia_idx
  on public.gym_payments(member_id, confirmed, due_date desc, paid_on desc, created_at desc);
create index if not exists gym_payments_gym_idx on public.gym_payments(gym_id);

-- ── 5) Historial de ingresos (inmutable, sin DNI) ─────────────────────
create table if not exists public.gym_entry_attempts (
  id                  uuid primary key default gen_random_uuid(),
  gym_id              uuid not null references public.gyms(id) on delete cascade,
  member_id           uuid references public.gym_members(id) on delete set null,
  processed_by        uuid references public.profiles(id) on delete set null,
  attempted_at        timestamptz not null default now(),
  method              text not null default 'dni' check (method = 'dni'),
  result              text not null check (result in ('allowed', 'denied')),
  reason              text not null,
  quota_status        text not null,
  days_remaining      integer,
  due_date            date,
  idempotency_key     text unique,
  dni_fingerprint     text
);

create index if not exists gym_entries_gym_time_idx
  on public.gym_entry_attempts(gym_id, attempted_at desc);
create index if not exists gym_entries_member_time_idx
  on public.gym_entry_attempts(member_id, attempted_at desc);

-- ── 6) Extensión de notifications para avisos de vencimiento ──────────
alter table public.notifications
  add column if not exists gym_id uuid references public.gyms(id) on delete cascade,
  add column if not exists due_date date,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'notifications_notif_type_check'
  ) then
    alter table public.notifications
      add constraint notifications_notif_type_check
      check (notif_type in (
        'workout_reminder', 'session_reminder', 'message', 'achievement',
        'coach_update', 'gym_due_soon', 'gym_due_overdue'
      ));
  else
    alter table public.notifications drop constraint notifications_notif_type_check;
    alter table public.notifications
      add constraint notifications_notif_type_check
      check (notif_type in (
        'workout_reminder', 'session_reminder', 'message', 'achievement',
        'coach_update', 'gym_due_soon', 'gym_due_overdue'
      ));
  end if;
end $$;

-- Idempotencia: un aviso por (socio, vencimiento, tipo).
create unique index if not exists notifications_gym_due_unique_idx
  on public.notifications(user_id, due_date, notif_type)
  where notif_type in ('gym_due_soon', 'gym_due_overdue');

create index if not exists notifications_gym_due_idx
  on public.notifications(gym_id, notif_type, due_date);

-- ── 7) RLS ESTRICTO ───────────────────────────────────────────────────
-- Sin policies = únicamente service_role (backend) accede.
alter table public.gym_members           enable row level security;
alter table public.gym_member_identities enable row level security;
alter table public.gym_payments          enable row level security;
alter table public.gym_entry_attempts    enable row level security;
alter table public.notifications         enable row level security;
alter table public.gyms                  enable row level security;
alter table public.coach_gyms            enable row level security;

-- El socio autenticado puede leer ÚNICAMENTE sus propias notificaciones
-- (canal real de avisos de vencimiento; sin email/SMS/push inventados).
-- Ningún cliente puede insertar, actualizar ni borrar notificaciones.
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select to authenticated using (auth.uid() = user_id);

revoke all on public.gym_members, public.gym_member_identities,
  public.gym_payments, public.gym_entry_attempts
  from anon, authenticated;

-- El socio autenticado puede comprobar ÚNICAMENTE si ya tiene DNI registrado
-- (devuelve boolean, nunca el número). Alumnos NO vinculados a un coach con
-- capacidad gym devuelven true (no les corresponde el alta obligatoria).
-- El backend usa service_role.
create or replace function public.gym_student_has_dni()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not exists (
      select 1
      from public.coach_students cs
      join public.profiles p on p.id = cs.coach_id and p.gym_enabled = true
      where cs.student_id = auth.uid() and cs.status = 'active'
    ) then true
    else exists (
      select 1
      from public.gym_member_identities i
      where i.student_id = auth.uid()
    )
  end;
$$;

revoke all on function public.gym_student_has_dni() from public, anon;
grant execute on function public.gym_student_has_dni() to authenticated, service_role;

-- ── 8) Estado de cuota (fuente de verdad: pagos confirmados) ──────────
-- Devuelve el estado en la fecha real del gimnasio. Sin días de gracia.
--   vigente: due_date > hoy
--   vence_hoy: due_date = hoy
--   proxima_a_vencer: hoy < due_date <= hoy + 3
--   vencida: due_date < hoy
--   sin_pago: sin ningún pago confirmado
create or replace function public.gym_quota_status(p_member_id uuid)
returns table (
  status text,
  due_date date,
  days_remaining integer,
  last_paid_on date,
  last_amount numeric
)
language sql
stable
set search_path = public
as $$
  with today as (
    select (now() at time zone coalesce(
      (select g.timezone from public.gym_members m
         join public.gyms g on g.id = m.gym_id where m.id = p_member_id),
      'America/Argentina/Buenos_Aires'
    ))::date as d
  ),
  vigente as (
    select p.paid_on, p.amount, p.due_date
    from public.gym_payments p
    where p.member_id = p_member_id
      and p.confirmed = true
    order by p.due_date desc, p.paid_on desc, p.created_at desc
    limit 1
  )
  select
    case
      when v.due_date is null then 'sin_pago'
      when v.due_date < today.d then 'vencida'
      when v.due_date = today.d then 'vence_hoy'
      when v.due_date <= today.d + 3 then 'proxima_a_vencer'
      else 'vigente'
    end,
    v.due_date,
    case when v.due_date is null then null else (v.due_date - today.d) end,
    v.paid_on,
    v.amount
  from today
  left join vigente v on true;
$$;

revoke all on function public.gym_quota_status(uuid) from public, anon, authenticated;
grant execute on function public.gym_quota_status(uuid) to service_role;

-- ── 9) Registro atómico de ingreso (llamado por el backend) ───────────
-- Valida DNI + pertenencia + cuota en una sola transacción y guarda el
-- intento sin almacenar el DNI completo.
create or replace function public.gym_register_entry(
  p_gym_id uuid,
  p_dni_digits text,
  p_recorded_by uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_member public.gym_members%rowtype;
  v_quota record;
  v_result text;
  v_reason text;
  v_name text;
  v_allowed boolean;
  v_today date;
begin
  -- Idempotencia: si el mismo key ya fue procesado, devolver el resultado
  -- persistido sin crear un segundo intento.
  if p_idempotency_key is not null then
    if exists (select 1 from public.gym_entry_attempts where idempotency_key = p_idempotency_key) then
      return jsonb_build_object('duplicate', true, 'error', 'Intento ya procesado');
    end if;
  end if;

  if p_dni_digits is null or p_dni_digits !~ '^[1-9][0-9]{6,7}$' then
    insert into public.gym_entry_attempts
      (gym_id, processed_by, result, reason, quota_status, method, idempotency_key)
    values
      (p_gym_id, p_recorded_by, 'denied', 'DNI con formato inválido', 'sin_pago', 'dni', p_idempotency_key);
    return jsonb_build_object(
      'allowed', false,
      'result', 'denied',
      'reason', 'DNI con formato inválido',
      'quota_status', 'sin_pago',
      'member_name', null
    );
  end if;

  select m.* into v_member
  from public.gym_member_identities i
  join public.gym_members m on m.id = i.member_id
  where i.gym_id = p_gym_id and i.dni_digits = p_dni_digits;

  if not found then
    -- Comprobar si el DNI pertenece a otro gimnasio (sin exponer datos).
    if exists (select 1 from public.gym_member_identities where dni_digits = p_dni_digits) then
      v_reason := 'El DNI pertenece a un socio de otro gimnasio';
    else
      v_reason := 'No se encontró un socio con ese DNI';
    end if;
    insert into public.gym_entry_attempts
      (gym_id, processed_by, result, reason, quota_status, method, idempotency_key,
       dni_fingerprint)
    values
      (p_gym_id, p_recorded_by, 'denied', v_reason, 'sin_identidad', 'dni',
       p_idempotency_key, encode(digest(p_dni_digits, 'sha256'), 'hex'));
    return jsonb_build_object(
      'allowed', false,
      'result', 'denied',
      'reason', v_reason,
      'quota_status', 'sin_identidad',
      'member_name', null
    );
  end if;

  select display_name into v_name from public.profiles where id = v_member.student_id;
  select * into v_quota from public.gym_quota_status(v_member.id);

  v_today := (now() at time zone coalesce(
    (select timezone from public.gyms where id = p_gym_id),
    'America/Argentina/Buenos_Aires'
  ))::date;

  v_allowed := v_quota.due_date is not null and v_quota.due_date >= v_today;

  if not v_allowed then
    if v_quota.status = 'sin_pago' then
      v_reason := 'Sin pago vigente';
    else
      v_reason := 'Cuota vencida';
    end if;
    v_result := 'denied';
  else
    v_result := 'allowed';
    v_reason := case
      when v_quota.status = 'vence_hoy' then 'Cuota vence hoy'
      when v_quota.status = 'proxima_a_vencer'
        then format('Cuota próxima a vencer en %s días', v_quota.days_remaining)
      else 'Cuota vigente'
    end;
  end if;

  insert into public.gym_entry_attempts
    (gym_id, member_id, processed_by, result, reason, quota_status,
     days_remaining, due_date, method, idempotency_key)
  values
    (p_gym_id, v_member.id, p_recorded_by, v_result, v_reason, v_quota.status,
     v_quota.days_remaining, v_quota.due_date, 'dni', p_idempotency_key);

  return jsonb_build_object(
    'allowed', v_allowed,
    'result', v_result,
    'reason', v_reason,
    'quota_status', v_quota.status,
    'days_remaining', v_quota.days_remaining,
    'due_date', v_quota.due_date,
    'member_name', coalesce(v_name, ''),
    'member_id', v_member.id
  );
exception when unique_violation then
  -- Carrera simultánea con el mismo idempotency_key: no crear segundo intento.
  return jsonb_build_object('duplicate', true, 'error', 'Intento ya procesado');
end;
$$;

revoke all on function public.gym_register_entry(uuid, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.gym_register_entry(uuid, text, uuid, text) to service_role;

-- ── 10) Avisos automáticos de vencimiento (3 días antes / vencidas) ───
-- Genera avisos en `notifications` usando SIEMPRE la fecha de vencimiento
-- individual de cada socio. Idempotente por (user_id, due_date, notif_type).
-- No envía avisos si la cuota fue renovada (due_date cambia o no hay vencida).
create or replace function public.gym_generate_due_notifications()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_inserted integer := 0;
  v_count integer := 0;
  v_row record;
begin
  for v_row in
    select
      m.student_id,
      m.gym_id,
      g.name as gym_name,
      (now() at time zone coalesce(g.timezone, 'America/Argentina/Buenos_Aires'))::date as today,
      q.due_date,
      q.status
    from public.gym_members m
    join public.gyms g on g.id = m.gym_id
    join lateral public.gym_quota_status(m.id) q on true
    where q.due_date is not null
      and (
        q.due_date = (now() at time zone coalesce(g.timezone, 'America/Argentina/Buenos_Aires'))::date + 3
        or (
          q.status = 'vencida'
          and q.due_date >= (now() at time zone coalesce(g.timezone, 'America/Argentina/Buenos_Aires'))::date - 3
        )
      )
  loop
    if v_row.status = 'proxima_a_vencer' or v_row.due_date > v_row.today then
      insert into public.notifications
        (user_id, gym_id, title, body, notif_type, due_date, metadata)
      values
        (v_row.student_id, v_row.gym_id,
         'Tu cuota vence en 3 días',
         format('Tu cuota de %s vence el %s. Recordá renovarla para seguir ingresando.',
                v_row.gym_name, to_char(v_row.due_date, 'DD/MM/YYYY')),
         'gym_due_soon', v_row.due_date,
         jsonb_build_object('gym_id', v_row.gym_id, 'due_date', v_row.due_date))
      on conflict (user_id, due_date, notif_type)
        where notif_type in ('gym_due_soon', 'gym_due_overdue') do nothing;
      get diagnostics v_count = row_count;
      v_inserted := v_inserted + v_count;
    elsif v_row.status = 'vencida' then
      insert into public.notifications
        (user_id, gym_id, title, body, notif_type, due_date, metadata)
      values
        (v_row.student_id, v_row.gym_id,
         'Tu cuota está vencida',
         format('Tu cuota de %s venció el %s. Acercate al gimnasio para renovarla.',
                v_row.gym_name, to_char(v_row.due_date, 'DD/MM/YYYY')),
         'gym_due_overdue', v_row.due_date,
         jsonb_build_object('gym_id', v_row.gym_id, 'due_date', v_row.due_date))
      on conflict (user_id, due_date, notif_type)
        where notif_type in ('gym_due_soon', 'gym_due_overdue') do nothing;
      get diagnostics v_count = row_count;
      v_inserted := v_inserted + v_count;
    end if;
  end loop;
  return v_inserted;
end;
$$;

revoke all on function public.gym_generate_due_notifications() from public, anon, authenticated;
grant execute on function public.gym_generate_due_notifications() to service_role;

-- Programación: requiere habilitar la extensión pg_cron en Supabase.
-- Se ejecuta todos los días a las 09:00 UTC (04:00/05:00 Argentina) y
-- también cada hora para cubrir cambios de zona horaria.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
      from cron.job where jobname = 'viking-gym-due-notifications';
    perform cron.schedule(
      'viking-gym-due-notifications',
      '0 * * * *',
      'select public.gym_generate_due_notifications();'
    );
  end if;
end $$;

-- ── 11) Verificación ──────────────────────────────────────────────────
-- select table_name, rowsecurity from pg_tables
--   where schemaname='public' and table_name like 'gym_%' order by 1;
-- select proname from pg_proc where proname like 'gym_%';
-- select * from cron.job where jobname = 'viking-gym-due-notifications';
