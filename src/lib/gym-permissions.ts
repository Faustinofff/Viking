// ============================================================
// VIKING — MÓDULO GYM: permisos y autorización (servidor)
// ============================================================
// Toda operación del módulo se autoriza en backend contra la sesión real
// de Supabase + profiles.gym_enabled (capacidad existente reutilizada).
// El cliente service_role sólo se usa DESPUÉS de validar la identidad.

import { createClient } from "@supabase/supabase-js";
import { getAdminClient } from "@/lib/admin";

export interface GymCoachAuth {
  id: string;
  email: string;
  gymId: string;
  gymTimezone: string;
  gymName: string;
  gymLogoUrl: string | null;
  gymSlug: string | null;
}

export interface GymStudentAuth {
  id: string;
  email: string;
  coachId: string;
  gymId: string;
  gymTimezone: string;
  hasDni: boolean;
}

function getAnonClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    { auth: { persistSession: false } }
  );
}

export function extractToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  return token || null;
}

export async function authenticateUser(token: string | null): Promise<{
  id: string;
  email: string;
  rol: string | null;
} | null> {
  if (!token) return null;
  const { data, error } = await getAnonClient().auth.getUser(token);
  if (error || !data?.user) return null;
  return {
    id: data.user.id,
    email: data.user.email ?? "",
    rol: (data.user.user_metadata?.rol as string | null) ?? null,
  };
}

/**
 * Autoriza a un coach con capacidad `gym` y resuelve SU gimnasio.
 * Rechaza a coaches sin capacidad, alumnos y admins sin capacidad.
 */
export async function requireGymCoach(req: Request): Promise<GymCoachAuth | null> {
  const user = await authenticateUser(extractToken(req));
  if (!user) return null;

  const admin = getAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, email, role, gym_enabled")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || profile.role !== "coach" || profile.gym_enabled !== true) return null;

  // Un coach con capacidad gym tiene un único gimnasio activo en coach_gyms.
  const { data: link } = await admin
    .from("coach_gyms")
    .select("gym_id")
    .eq("coach_id", user.id)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!link?.gym_id) return null;

  let { data: gym } = await admin
    .from("gyms")
    .select("id, name, timezone, logo_url, slug")
    .eq("id", link.gym_id)
    .maybeSingle();

  // Compatibilidad transitoria si aún no se aplicó la migración de slug.
  if (!gym) {
    const fallback = await admin
      .from("gyms")
      .select("id, name, timezone, logo_url")
      .eq("id", link.gym_id)
      .maybeSingle();
    gym = fallback.data as any;
  }

  if (!gym) return null;

  return {
    id: user.id,
    email: profile.email ?? user.email,
    gymId: gym.id,
    gymName: gym.name,
    gymTimezone: gym.timezone ?? "America/Argentina/Buenos_Aires",
    gymLogoUrl: gym.logo_url ?? null,
    gymSlug: (gym as any).slug ?? null,
  };
}

/** Resuelve la sesión de un alumno y su pertenencia a un gimnasio con capacidad gym. */
export async function requireGymStudent(req: Request): Promise<GymStudentAuth | null> {
  const user = await authenticateUser(extractToken(req));
  if (!user) return null;

  const admin = getAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, email, role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || profile.role !== "student") return null;

  const { data: rel } = await admin
    .from("coach_students")
    .select("coach_id")
    .eq("student_id", user.id)
    .eq("status", "active")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!rel?.coach_id) return null;

  const { data: coach } = await admin
    .from("profiles")
    .select("id, gym_enabled")
    .eq("id", rel.coach_id)
    .maybeSingle();
  if (!coach || coach.gym_enabled !== true) return null;

  const { data: link } = await admin
    .from("coach_gyms")
    .select("gym_id")
    .eq("coach_id", coach.id)
    .limit(1)
    .maybeSingle();
  if (!link?.gym_id) return null;

  const { data: gym } = await admin
    .from("gyms")
    .select("id, timezone")
    .eq("id", link.gym_id)
    .maybeSingle();
  if (!gym) return null;

  const { data: identity } = await admin
    .from("gym_member_identities")
    .select("student_id")
    .eq("student_id", user.id)
    .maybeSingle();

  return {
    id: user.id,
    email: profile.email ?? user.email,
    coachId: coach.id,
    gymId: gym.id,
    gymTimezone: gym.timezone ?? "America/Argentina/Buenos_Aires",
    hasDni: Boolean(identity?.student_id),
  };
}
