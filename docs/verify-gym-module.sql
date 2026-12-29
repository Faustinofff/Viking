-- ============================================================
-- VIKING — VERIFICACIÓN DEL MÓDULO GYM (SÓLO LECTURA)
-- ============================================================
-- Este archivo NO modifica la base de datos. Contiene únicamente
-- sentencias SELECT (y DO/NOTHING). Puede ejecutarse completo y
-- repetidamente desde Supabase SQL Editor sin ningún efecto.
--
-- Cada comprobación imprime una columna `ok` (true/false) o una fila
-- por resultado. Se interpreta como fallo si `ok = false` o si la fila
-- esperada no aparece.
--
-- CÓMO LEER: ejecutar TODO el archivo y revisar que cada sección
-- devuelva exactamente el resultado indicado en su comentario.
-- ============================================================

-- ══════════════════════════════════════════════════════════════
-- 1) TABLAS NUEVAS (gym_*) con RLS habilitado
--    Esperado: 4 filas, todas con rowsecurity = true
-- ══════════════════════════════════════════════════════════════
select tablename, rowsecurity
from pg_tables
where schemaname = 'public' and tablename like 'gym_%'
order by tablename;

-- ══════════════════════════════════════════════════════════════
-- 2) COLUMNAS NUEVAS EN TABLAS EXISTENTES
--    profiles.gym_enabled  → 1 fila
--    gyms.timezone/logo    → 2 filas
--    notifications extras  → 3 filas
-- ══════════════════════════════════════════════════════════════
select 'profiles.gym_enabled' as columna,
       (select count(*) = 1 from information_schema.columns
         where table_schema='public' and table_name='profiles'
           and column_name='gym_enabled') as ok;

select column_name
from information_schema.columns
where table_schema='public' and table_name='gyms'
  and column_name in ('timezone','logo_url')
order by column_name;
-- Esperado: logo_url, timezone

select column_name
from information_schema.columns
where table_schema='public' and table_name='notifications'
  and column_name in ('gym_id','due_date','metadata')
order by column_name;
-- Esperado: due_date, gym_id, metadata

-- ══════════════════════════════════════════════════════════════
-- 2b) TIPOS DE AVISO en el constraint notif_type
--     Esperado: gym_due_soon y gym_due_overdue presentes (ok = true)
-- ══════════════════════════════════════════════════════════════
select
  (ccu.column_name is not null) as tiene_constraint,
  (cc.consrc is not null) as tiene_consrc
from information_schema.constraint_column_usage ccu
join information_schema.table_constraints tc
  on tc.constraint_name = ccu.constraint_name and tc.table_schema = ccu.table_schema
left join lateral (
  select pg_get_constraintdef(c.oid) as consrc
  from pg_constraint c
  where c.conname = tc.constraint_name
) cc on true
where ccu.table_schema='public' and ccu.table_name='notifications'
  and ccu.constraint_name='notifications_notif_type_check';

-- Complemento directo: el texto del constraint debe contener ambos tipos
select pg_get_constraintdef(oid) as definicion
from pg_constraint
where conname = 'notifications_notif_type_check'
  and conrelid = 'public.notifications'::regclass;
-- Esperado: CHECK (...) incluye 'gym_due_soon' y 'gym_due_overdue'

-- ══════════════════════════════════════════════════════════════
-- 3) FUNCIONES / RPCs
--    Esperado: 4 filas
--    gym_generate_due_notifications, gym_quota_status,
--    gym_register_entry, gym_student_has_dni
-- ══════════════════════════════════════════════════════════════
select p.proname, pg_get_function_result(p.oid) as resultado,
       p.prosecdef as security_definer
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'gym_%'
order by p.proname;

-- ══════════════════════════════════════════════════════════════
-- 4) PRIVILEGIOS DE EJECUCIÓN DE LAS RPCs gym_*
--    Regla deseada:
--      * gym_student_has_dni        → puede ejecutarla authenticated
--        (y service_role). Es la única RPC para clientes.
--      * gym_quota_status           → SOLO service_role
--      * gym_register_entry         → SOLO service_role
--      * gym_generate_due_notifications → SOLO service_role
--    Esperado: 1 fila (gym_student_has_dni | EXECUTE | authenticated)
-- ══════════════════════════════════════════════════════════════
select routine_name, grantee, privilege_type
from information_schema.role_routine_grants
where specific_schema='public'
  and routine_name like 'gym_%'
  and grantee in ('anon','authenticated')
order by routine_name;
-- Esperado exacto:
--   gym_student_has_dni | authenticated | EXECUTE  (única fila)
-- Si aparece cualquier otra RPC gym_* para authenticated/anon → fallo.

-- ══════════════════════════════════════════════════════════════
-- 5) POLÍTICAS RLS
--    5a) notifications: debe existir notifications_select_own
--        (SELECT, rol authenticated)
--    5b) tablas gym_*: NO deben tener policies (0 filas)
-- ══════════════════════════════════════════════════════════════
select tablename, policyname, cmd, roles
from pg_policies
where schemaname='public' and tablename='notifications'
order by policyname;
-- Esperado: 1 fila → notifications_select_own | SELECT | {authenticated}

select tablename, count(*)::int as num_policies
from pg_policies
where schemaname='public' and tablename like 'gym_%'
group by tablename;
-- Esperado: 0 filas (ninguna policy en tablas gym_*)

-- ══════════════════════════════════════════════════════════════
-- 6) PRIVILEGIOS DE LAS TABLAS gym_* (sin exposure a cliente)
--    Esperado: ninguna fila con grantee in (anon, authenticated)
--    (solo service_role / postgres / supabase_admin deben aparecer)
-- ══════════════════════════════════════════════════════════════
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name like 'gym_%'
  and grantee in ('anon','authenticated')
order by table_name;
-- Esperado: 0 filas

-- ══════════════════════════════════════════════════════════════
-- 7) ÍNDICES CLAVE
--    Esperado (en gym_* y notifications):
--      notifications_gym_due_unique_idx   (índice parcial único)
--      notifications_gym_due_idx
--      gym_entries_gym_time_idx
--      gym_entries_member_time_idx
--      gym_payments_member_vigencia_idx
--      gym_payments_gym_idx
-- ══════════════════════════════════════════════════════════════
select tablename, indexname
from pg_indexes
where schemaname='public'
  and (tablename like 'gym_%' or indexname like 'notifications_gym%')
order by tablename, indexname;

-- ══════════════════════════════════════════════════════════════
-- 8) CONFIGURACIÓN pg_cron + tarea programada
--    Esperado:
--      8a) extensión pg_cron presente → ok = true (en SELECT)
--      8b) job 'viking-gym-due-notifications' → se imprime por
--          RAISE NOTICE (no falla si pg_cron no está habilitado)
--    Si pg_cron no está habilitado, el job no existirá (no es fallo
--    de la migración, es configuración externa pendiente).
-- ══════════════════════════════════════════════════════════════
select exists(select 1 from pg_extension where extname='pg_cron') as pg_cron_habilitado;

do $$
declare v_job record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron NO habilitado: habilitalo en Dashboard → Database → Extensions → pg_cron y re-ejecutá la sección de programación de la migración.';
    return;
  end if;
  select jobname, schedule, command into v_job
  from cron.job where jobname = 'viking-gym-due-notifications';
  if v_job.jobname is null then
    raise notice 'Job viking-gym-due-notifications NO programado (re-ejecutá la sección 10 de la migración: cron.schedule).';
  else
    raise notice 'Job OK: nombre=%, schedule=%, command=%', v_job.jobname, v_job.schedule, v_job.command;
  end if;
end $$;

-- ══════════════════════════════════════════════════════════════
-- 9) RESUMEN DE IDONEIDAD (1 solo vistazo)
--    Cada fila = una comprobación booleana. Esperado: todos true
--    (salvo pg_cron, que puede ser false hasta habilitar la extensión)
-- ══════════════════════════════════════════════════════════════
select 'profiles.gym_enabled' as chek,
       exists(select 1 from information_schema.columns
              where table_schema='public' and table_name='profiles'
                and column_name='gym_enabled') as ok
union all
select 'gyms.timezone+logo_url',
       (select count(*)=2 from information_schema.columns
        where table_schema='public' and table_name='gyms'
          and column_name in ('timezone','logo_url'))
union all
select 'notifications.gym_id+due_date+metadata',
       (select count(*)=3 from information_schema.columns
        where table_schema='public' and table_name='notifications'
          and column_name in ('gym_id','due_date','metadata'))
union all
select '4 tablas gym_* con RLS',
       (select count(*)=4 from pg_tables
        where schemaname='public' and tablename like 'gym_%' and rowsecurity)
union all
select '4 RPCs gym_*',
       (select count(*)=4 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname like 'gym_%')
union all
select 'policy notifications_select_own',
       exists(select 1 from pg_policies
              where schemaname='public' and tablename='notifications'
                and policyname='notifications_select_own')
union all
select 'sin policies en tablas gym_*',
       not exists(select 1 from pg_policies
                  where schemaname='public' and tablename like 'gym_%')
union all
select 'índice avisos (parcial único)',
       exists(select 1 from pg_indexes
              where tablename='notifications'
                and indexname='notifications_gym_due_unique_idx')
union all
select 'tipos de aviso en constraint',
       (select pg_get_constraintdef(oid) like '%gym_due_soon%'
          and pg_get_constraintdef(oid) like '%gym_due_overdue%'
        from pg_constraint where conname='notifications_notif_type_check'
          and conrelid='public.notifications'::regclass)
union all
select 'pg_cron habilitado',
       exists(select 1 from pg_extension where extname='pg_cron')
union all
select 'job viking-gym-due-notifications (ver sección 8)',
       null; -- la comprobación del job se imprime por RAISE NOTICE en la sección 8

-- ══════════════════════════════════════════════════════════════
-- FIN. Ninguna sentencia de este archivo modifica datos ni esquema.
-- ══════════════════════════════════════════════════════════════
