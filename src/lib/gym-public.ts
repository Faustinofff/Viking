import { getAdminClient } from "@/lib/admin";
import { normalizeGymSlug } from "@/lib/gym";
import { candidateGymSlugs, slugSeedForGym } from "@/lib/gym-slug";

export interface PublicGymData {
  slug: string;
  gymName: string;
  displayName: string;
  logoUrl: string | null;
}

export interface ActiveGymResolution {
  slug: string;
  gymId: string;
  gymName: string;
  gymTimezone: string;
  coachId: string;
  brandName: string | null;
  brandLogoUrl: string | null;
  displayName: string;
}

function parseBranding(raw: unknown): { brandName: string | null; brandLogoUrl: string | null } {
  try {
    if (typeof raw !== "string" || !raw) return { brandName: null, brandLogoUrl: null };
    const b = JSON.parse(raw)?.branding;
    if (!b || typeof b !== "object") return { brandName: null, brandLogoUrl: null };
    return {
      brandName: typeof b.brandName === "string" && b.brandName.trim() ? b.brandName.trim() : null,
      brandLogoUrl: typeof b.brandLogoUrl === "string" && b.brandLogoUrl.trim() ? b.brandLogoUrl.trim() : null,
    };
  } catch {
    return { brandName: null, brandLogoUrl: null };
  }
}

/**
 * Resuelve en servidor un gimnasio ACTIVO por su slug público.
 * Acepta el slug persistido en `gyms.slug` (si la migración está aplicada) o el
 * slug determinista derivado del nombre/branding, de modo que el enlace funciona
 * incluso antes de aplicar la migración SQL.
 * Sólo considera gimnasios vinculados a un coach con `gym_enabled = true`.
 * Uso interno de servidor: contiene IDs, NO debe exponerse al cliente.
 */
export async function resolveActiveGymBySlug(rawSlug: string): Promise<ActiveGymResolution | null> {
  const slug = normalizeGymSlug(rawSlug);
  if (!slug) return null;

  const admin = getAdminClient();

  // `select('*')` funciona con o sin la columna slug (evita error pre-migración).
  const [gymsRes, linksRes, coachesRes] = await Promise.all([
    admin.from("gyms").select("*"),
    admin.from("coach_gyms").select("coach_id, gym_id").order("id", { ascending: true }),
    admin.from("profiles").select("id, display_name, avatar_url, gym_enabled, role"),
  ]);

  if (gymsRes.error || linksRes.error || coachesRes.error) return null;

  const gymsById = new Map<string, any>((gymsRes.data ?? []).map((g: any) => [g.id, g]));
  const coachesById = new Map<string, any>((coachesRes.data ?? []).map((c: any) => [c.id, c]));

  // Un coach con capacidad gym tiene un único gimnasio activo en coach_gyms.
  const firstLinkByGym = new Map<string, string>();
  for (const link of (linksRes.data ?? []) as Array<{ coach_id: string; gym_id: string }>) {
    if (link.coach_id && link.gym_id && !firstLinkByGym.has(link.gym_id)) {
      firstLinkByGym.set(link.gym_id, link.coach_id);
    }
  }

  for (const [gymId, coachId] of firstLinkByGym.entries()) {
    const gym = gymsById.get(gymId);
    const coach = coachesById.get(coachId);
    if (!gym || !coach) continue;
    if (coach.role !== "coach" || coach.gym_enabled !== true) continue;

    const { brandName, brandLogoUrl } = parseBranding(coach.avatar_url);
    const persistedSlug = normalizeGymSlug(gym.slug);
    const candidates = candidateGymSlugs(slugSeedForGym(gym.name, brandName), gym.id);

    if (persistedSlug !== slug && !candidates.includes(slug)) continue;

    return {
      slug,
      gymId: gym.id,
      gymName: gym.name,
      gymTimezone: gym.timezone ?? "America/Argentina/Buenos_Aires",
      coachId: coach.id,
      brandName,
      brandLogoUrl,
      displayName: brandName || (coach.display_name ?? "").trim() || gym.name,
    };
  }

  return null;
}

/** Versión pública: expone únicamente nombre y logo, nunca IDs ni emails. */
export async function getPublicGymBySlug(rawSlug: string): Promise<PublicGymData | null> {
  const gym = await resolveActiveGymBySlug(rawSlug);
  if (!gym) return null;
  return {
    slug: gym.slug,
    gymName: gym.gymName,
    displayName: gym.displayName,
    logoUrl: gym.brandLogoUrl,
  };
}
