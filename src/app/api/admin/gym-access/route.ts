import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { ADMIN_SUPABASE_URL, getAdminClient, isAdmin } from "@/lib/admin";
import { gymError, gymJson } from "@/lib/gym-http";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Gate real del panel admin: Bearer token de Supabase + email del admin. */
async function requireAdmin(req: NextRequest): Promise<{ id: string; email: string } | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!token || !anon) return null;
  const cliente = createClient(ADMIN_SUPABASE_URL, anon, { auth: { persistSession: false } });
  const { data, error } = await cliente.auth.getUser(token);
  if (error || !data?.user || !isAdmin(data.user.email)) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
}

/** GET: coaches con su capacidad `gym` y gimnasio asociado. */
export async function GET(req: NextRequest) {
  if (!(await requireAdmin(req))) return gymError("Acceso denegado", 403);
  const client = getAdminClient();
  const { data: coaches, error } = await client
    .from("profiles")
    .select("id, email, display_name, gym_enabled, created_at")
    .eq("role", "coach")
    .order("created_at", { ascending: false });
  if (error) return gymError(error.message, 500);

  const ids = (coaches ?? []).map((c: any) => c.id);
  let links: any[] = [];
  let gyms: any[] = [];
  if (ids.length) {
    const [rLinks, rGyms] = await Promise.all([
      client.from("coach_gyms").select("id, coach_id, gym_id").in("coach_id", ids),
      client.from("gyms").select("id, name, timezone, logo_url"),
    ]);
    links = rLinks.data ?? [];
    gyms = rGyms.data ?? [];
  }
  const gymById = new Map(gyms.map((g) => [g.id, g]));
  const linkByCoach = new Map(links.map((l) => [l.coach_id, l]));

  const rows = (coaches ?? []).map((c: any) => {
    const link = linkByCoach.get(c.id);
    const gym = link ? gymById.get(link.gym_id) : null;
    return {
      id: c.id,
      email: c.email,
      display_name: c.display_name,
      gym_enabled: c.gym_enabled === true,
      gym_id: gym?.id ?? null,
      gym_name: gym?.name ?? null,
      gym_timezone: gym?.timezone ?? "America/Argentina/Buenos_Aires",
    };
  });
  return gymJson({ coaches: rows });
}

/**
 * POST: activa o revoca la capacidad `gym` de un coach.
 * Al activar, si aún no tiene gimnasio, crea uno con su nombre (editable
 * luego desde la sección Gimnasio del coach).
 */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req))) return gymError("Acceso denegado", 403);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return gymError("JSON inválido", 400);
  }
  const coachId = String(body?.coachId ?? "").trim();
  const enabled = body?.enabled === true;
  if (!coachId || typeof body?.enabled !== "boolean") {
    return gymError("Parámetros inválidos", 400);
  }

  const client = getAdminClient();
  const { data: coach } = await client
    .from("profiles")
    .select("id, role, email, display_name, gym_enabled")
    .eq("id", coachId)
    .maybeSingle();
  if (!coach) return gymError("Coach no encontrado", 404);
  if (coach.role !== "coach") return gymError("La capacidad gym solo se asigna a coaches.", 400);

  const { error: updErr } = await client
    .from("profiles")
    .update({ gym_enabled: enabled })
    .eq("id", coachId);
  if (updErr) return gymError(updErr.message, 500);

  let gymId: string | null = null;
  let gymName: string | null = null;
  if (enabled) {
    const { data: existing } = await client
      .from("coach_gyms")
      .select("gym_id")
      .eq("coach_id", coachId)
      .limit(1)
      .maybeSingle();
    if (existing?.gym_id) {
      gymId = existing.gym_id;
      const { data: g } = await client.from("gyms").select("name").eq("id", gymId).maybeSingle();
      gymName = g?.name ?? null;
    } else {
      const nombre = String(body?.gymName ?? "").trim().slice(0, 120) ||
        `${coach.display_name || coach.email || "Viking"} Gym`;
      const { data: gym, error: gymErr } = await client
        .from("gyms")
        .insert({ name: nombre, timezone: "America/Argentina/Buenos_Aires" })
        .select("id, name")
        .single();
      if (gymErr) return gymError(gymErr.message, 500);
      const { error: linkErr } = await client
        .from("coach_gyms")
        .insert({ coach_id: coachId, gym_id: gym.id });
      if (linkErr) return gymError(linkErr.message, 500);
      gymId = gym.id;
      gymName = gym.name;
    }
  }

  return gymJson({ success: true, coachId, gym_enabled: enabled, gym_id: gymId, gym_name: gymName });
}

/** PATCH: edita nombre, zona horaria o logo del gimnasio de un coach. */
export async function PATCH(req: NextRequest) {
  if (!(await requireAdmin(req))) return gymError("Acceso denegado", 403);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return gymError("JSON inválido", 400);
  }
  const coachId = String(body?.coachId ?? "").trim();
  if (!coachId) return gymError("coachId requerido", 400);

  const client = getAdminClient();
  const { data: link } = await client
    .from("coach_gyms")
    .select("gym_id")
    .eq("coach_id", coachId)
    .limit(1)
    .maybeSingle();
  if (!link?.gym_id) return gymError("El coach no tiene gimnasio asignado", 404);

  const updates: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) {
    updates.name = body.name.trim().slice(0, 120);
  }
  if (typeof body.timezone === "string" && body.timezone.trim()) {
    try {
      new Intl.DateTimeFormat("en-CA", { timeZone: body.timezone.trim() });
    } catch {
      return gymError("Zona horaria inválida", 400);
    }
    updates.timezone = body.timezone.trim();
  }
  if (typeof body.logo_url === "string") {
    const url = body.logo_url.trim();
    if (url && !/^https?:\/\//i.test(url)) return gymError("URL de logo inválida", 400);
    updates.logo_url = url || null;
  }
  if (!Object.keys(updates).length) return gymError("Sin cambios", 400);

  const { data: gym, error } = await client
    .from("gyms")
    .update(updates)
    .eq("id", link.gym_id)
    .select("id, name, timezone, logo_url")
    .single();
  if (error) return gymError(error.message, 500);
  return gymJson({ success: true, gym });
}
