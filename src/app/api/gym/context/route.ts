import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { normalizeGymSlug } from "@/lib/gym";
import { candidateGymSlugs, slugSeedForGym } from "@/lib/gym-slug";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function ensureGymSlug(admin: ReturnType<typeof getAdminClient>, gymId: string, seedName: string, currentSlug: string | null): Promise<string | null> {
  const existing = normalizeGymSlug(currentSlug);
  if (existing) return existing;

  const candidates = candidateGymSlugs(seedName, gymId);
  const { data: allGyms } = await admin.from("gyms").select("id, slug");
  const takenSlugs = new Set<string>();
  let columnAvailable = true;
  for (const g of (allGyms ?? []) as Array<{ id: string; slug?: string | null }>) {
    if ("slug" in g) {
      const n = normalizeGymSlug(g.slug);
      if (n) takenSlugs.add(n);
    } else {
      columnAvailable = false;
    }
  }

  for (const candidate of candidates) {
    if (takenSlugs.has(candidate)) continue;
    if (!columnAvailable) {
      // Sin migración aplicada: se devuelve el slug determinista para que el
      // enlace y el QR funcionen; /g/[slug] lo resuelve por el mismo algoritmo.
      return candidate;
    }
    const { error } = await admin
      .from("gyms")
      .update({ slug: candidate })
      .eq("id", gymId)
      .is("slug", null); // no sobrescribir si ya se seteó en carrera
    if (!error) {
      const { data: after } = await admin.from("gyms").select("slug").eq("id", gymId).maybeSingle();
      return normalizeGymSlug((after as any)?.slug) ?? candidate;
    }
    // Si la columna no existe en BD, seguir con el candidato determinista.
    if (String(error?.message ?? "").toLowerCase().includes("column")) return candidate;
  }

  return candidates[0] ?? null;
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
    slug = await ensureGymSlug(admin, coach.gymId, slugSeedForGym(coach.gymName, brandName), coach.gymSlug);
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
