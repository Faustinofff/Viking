import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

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

  return gymJson({
    gym: {
      id: coach.gymId,
      name: coach.gymName,
      timezone: coach.gymTimezone,
      logo_url: coach.gymLogoUrl,
    },
    coachId: coach.id,
    branding: {
      brandName,
      brandLogoUrl,
    },
  });
}
