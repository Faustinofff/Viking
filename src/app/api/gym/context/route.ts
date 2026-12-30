import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { normalizeGymSlug, slugifyGymName } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function ensureGymSlug(admin: ReturnType<typeof getAdminClient>, gymId: string, gymName: string, currentSlug: string | null): Promise<string | null> {
  const existing = normalizeGymSlug(currentSlug);
  if (existing) return existing;

  const base = slugifyGymName(gymName) || "gimnasio";
  const candidates = [base, `${base}-${gymId.replace(/-/g, "").slice(0, 6)}`];

  for (const candidate of candidates) {
    const normalized = normalizeGymSlug(candidate);
    if (!normalized) continue;
    const { data: taken } = await admin
      .from("gyms")
      .select("id")
      .ilike("slug", normalized)
      .maybeSingle();
    if (taken && taken.id !== gymId) continue;
    const { error } = await admin
      .from("gyms")
      .update({ slug: normalized })
      .eq("id", gymId)
      .is("slug", null); // no sobrescribir si ya se seteo en carrera
    if (!error) {
      // re-leer por si la carrera ganó otro
      const { data: after } = await admin.from("gyms").select("slug").eq("id", gymId).maybeSingle();
      return normalizeGymSlug((after as any)?.slug) ?? normalized;
    }
  }
  // último recurso: sufijo estable por id
  const fallback = normalizeGymSlug(`${base}-${gymId.replace(/-/g, "").slice(0, 8)}`);
  if (fallback) {
    await admin.from("gyms").update({ slug: fallback }).eq("id", gymId).is("slug", null);
    const { data: after } = await admin.from("gyms").select("slug").eq("id", gymId).maybeSingle();
    return normalizeGymSlug((after as any)?.slug) ?? fallback;
  }
  return null;
}

/** Devuelve el contexto del gimnasio del coach autenticado (sin DNI),
 *  incluyendo el branding real del coach (nombre y logo de Personalización),
 *  que es el mismo que se muestra en el resto de Viking. */
export async function GET(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado: capacidad gym no habilitada", 403);

  // Logo/nombre del coach (Personalización): profiles.avatar_url → .branding
  let brandName: string | null = null;
  let brandLogoUrl: string | null = null;
  try {
    const admin = getAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("avatar_url")
      .eq("id", coach.id)
      .maybeSingle();
    if (profile?.avatar_url) {
      const parsed = JSON.parse(profile.avatar_url);
      const b = parsed?.branding;
      if (b && typeof b === "object") {
        if (typeof b.brandName === "string" && b.brandName.trim()) brandName = b.brandName.trim();
        if (typeof b.brandLogoUrl === "string" && b.brandLogoUrl.trim()) brandLogoUrl = b.brandLogoUrl.trim();
      }
    }
  } catch {
    /* Si falla la lectura del branding, se continúa sin logo (no bloquea GYM). */
  }

  // Asegurar slug público estable (solo server-side).
  let slug: string | null = coach.gymSlug ?? null;
  try {
    const admin = getAdminClient();
    slug = await ensureGymSlug(admin, coach.gymId, brandName || coach.gymName, coach.gymSlug);
  } catch {
    /* si falla, se devuelve sin slug; el panel mostrará estado de error */
  }

  return gymJson({
    gym: {
      id: coach.gymId,
      name: coach.gymName,
      timezone: coach.gymTimezone,
      logo_url: coach.gymLogoUrl,
      slug,
    },
    coachId: coach.id,
    branding: {
      brandName,
      brandLogoUrl,
    },
  });
}
