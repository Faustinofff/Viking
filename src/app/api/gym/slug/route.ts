import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { normalizeGymSlug } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** PATCH: permite al coach definir/actualizar el identificador público de su gym.
 *  Nunca confía en gym_id del cliente: resuelve su propio gimnasio desde el token. */
export async function PATCH(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado: capacidad gym no habilitada", 403);

  let body: any;
  try { body = await req.json(); } catch { return gymError("JSON inválido", 400); }

  const slug = normalizeGymSlug(body?.slug);
  if (!slug) {
    return gymError("El identificador debe tener entre 3 y 48 caracteres, solo letras minúsculas, números y guiones, y no puede ser una ruta reservada de Viking", 400);
  }

  const admin = getAdminClient();
  const { data: taken } = await admin
    .from("gyms")
    .select("id")
    .ilike("slug", slug)
    .maybeSingle();

  if (taken && taken.id !== coach.gymId) {
    return gymError("Ese identificador ya está en uso por otro gimnasio", 409);
  }

  const { error } = await admin
    .from("gyms")
    .update({ slug })
    .eq("id", coach.gymId);

  if (error) {
    if (error.code === "23505") return gymError("Ese identificador ya está en uso por otro gimnasio", 409);
    if (String(error.message ?? "").toLowerCase().includes("column")) {
      return gymError("Falta aplicar la migración docs/migration-gym-login-slug.sql en Supabase", 500);
    }
    return gymError(error.message, 500);
  }

  return gymJson({ ok: true, slug });
}
