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
  try {
    // No se persiste el valor `false`: un coach habilitado por el admin luego
    // no debe quedar bloqueado por una caché obsoleta. Sólo se cachea `true`.
    if (enabled) localStorage.setItem(cacheKey(userId), "1");
    else localStorage.removeItem(cacheKey(userId));
  } catch {}
}

export function loadCachedGymEnabled(userId: string): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(cacheKey(userId));
    return v === "1" ? true : v === "0" ? false : null;
  } catch { return null; }
}

/**
 * Estado real de DNI del alumno autenticado (tri-estado).
 * El endpoint valida la sesión en backend y devuelve SOLO boolean
 * (nunca expone el número de DNI al alumno).
 *
 * Devuelve:
 *   - true   → no requiere DNI (no pertenece a un gym habilitado, o ya lo tiene)
 *   - false  → es alumno de gym habilitado y aún no tiene DNI (debe registrarlo)
 *   - null   → no se pudo determinar (sesión ausente o error). NO se asume
 *              ninguna de las dos ramas: el modal permanece oculto y el estado
 *              queda sin resolver (se reintenta en el próximo refresh).
 *
 * Alumnos no vinculados a un gimnasio con capacidad gym NO requieren DNI.
 */
export async function getStudentHasDni(): Promise<boolean | null> {
  const { data: sesion } = await supabase.auth.getSession();
  const token = sesion.session?.access_token;
  if (!token) return null;
  try {
    const res = await fetch("/api/student/gym-dni", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data) return null;
    if (data.gymRequired === false) return true;
    return data.hasDni === true;
  } catch {
    return null;
  }
}
