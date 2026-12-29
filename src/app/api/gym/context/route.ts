import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Devuelve el contexto del gimnasio del coach autenticado (sin DNI). */
export async function GET(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado: capacidad gym no habilitada", 403);
  return gymJson({
    gym: {
      id: coach.gymId,
      name: coach.gymName,
      timezone: coach.gymTimezone,
      logo_url: coach.gymLogoUrl,
    },
    coachId: coach.id,
  });
}
