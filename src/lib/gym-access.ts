// ============================================================
// VIKING — MÓDULO GYM: acceso de capacidad en cliente
// ============================================================
// Reutiliza el patrón de branding.ts / pagina-web.ts: caché local por
// usuario + consulta real a profiles.gym_enabled.

import { supabase } from "@/lib/supabase";

export async function getGymEnabled(userId: string): Promise<boolean> {
  if (!userId) return false;
  const { data, error } = await supabase
    .from("profiles")
    .select("gym_enabled")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return false;
  return data.gym_enabled === true;
}

function cacheKey(userId: string) {
  return `viking_gym_${userId}`;
}

export function cacheGymEnabled(userId: string, enabled: boolean) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(cacheKey(userId), enabled ? "1" : "0"); } catch {}
}

export function loadCachedGymEnabled(userId: string): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(cacheKey(userId));
    return v === "1" ? true : v === "0" ? false : null;
  } catch { return null; }
}

/**
 * Estado real de DNI del alumno autenticado. El endpoint valida la sesión en
 * backend y devuelve SOLO boolean (nunca expone el número de DNI al alumno).
 * Alumnos no vinculados a un gimnasio con capacidad gym no requieren DNI.
 */
export async function getStudentHasDni(): Promise<boolean> {
  const { data: sesion } = await supabase.auth.getSession();
  const token = sesion.session?.access_token;
  if (!token) return true;
  try {
    const res = await fetch("/api/student/gym-dni", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return true;
    const data = await res.json().catch(() => ({}));
    return data?.gymRequired === false || data?.hasDni === true;
  } catch {
    return true;
  }
}
