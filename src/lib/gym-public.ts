import { getAdminClient } from "@/lib/admin";
import { normalizeGymSlug } from "@/lib/gym";

export interface PublicGymData {
  slug: string;
  gymName: string;
  displayName: string;
  logoUrl: string | null;
}

/**
 * Resuelve un gimnasio habilitado por su slug público en servidor.
 * Devuelve SOLO datos públicos: nombre del gimnasio, nombre y logo del coach
 * (Personalización). Nunca expone IDs internos, emails ni datos privados.
 */
export async function getPublicGymBySlug(rawSlug: string): Promise<PublicGymData | null> {
  const slug = normalizeGymSlug(rawSlug);
  if (!slug) return null;

  const admin = getAdminClient();
  let { data: gym } = await admin
    .from("gyms")
    .select("id, name, slug")
    .ilike("slug", slug)
    .maybeSingle();

  if (!gym) return null;

  const { data: link } = await admin
    .from("coach_gyms")
    .select("coach_id")
    .eq("gym_id", gym.id)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!link?.coach_id) return null;

  const { data: coach } = await admin
    .from("profiles")
    .select("id, display_name, avatar_url, gym_enabled, role")
    .eq("id", link.coach_id)
    .maybeSingle();

  if (!coach || coach.role !== "coach" || coach.gym_enabled !== true) return null;

  let brandName: string | null = null;
  let logoUrl: string | null = null;
  try {
    if (coach.avatar_url) {
      const parsed = JSON.parse(coach.avatar_url);
      const b = parsed?.branding;
      if (b && typeof b === "object") {
        if (typeof b.brandName === "string" && b.brandName.trim()) brandName = b.brandName.trim();
        if (typeof b.brandLogoUrl === "string" && b.brandLogoUrl.trim()) logoUrl = b.brandLogoUrl.trim();
      }
    }
  } catch {
    /* branding inválido: se continúa sin logo */
  }

  return {
    slug,
    gymName: gym.name,
    displayName: brandName || (coach.display_name ?? "").trim() || gym.name,
    logoUrl,
  };
}
