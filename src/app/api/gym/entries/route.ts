import { NextRequest } from "next/server";
import { randomUUID } from "crypto";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { normalizarDni } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** GET: historial inmutable de intentos de ingreso del gimnasio. */
export async function GET(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const memberId = url.searchParams.get("member_id");
  const result = url.searchParams.get("result");

  const client = getAdminClient();
  let q = client
    .from("gym_entry_attempts")
    .select("*")
    .eq("gym_id", coach.gymId)
    .order("attempted_at", { ascending: false })
    .limit(500);
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) q = q.gte("attempted_at", `${from}T00:00:00`);
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) q = q.lt("attempted_at", `${to}T00:00:00 + 1 day`);
  if (memberId) q = q.eq("member_id", memberId);
  if (result === "allowed" || result === "denied") q = q.eq("result", result);

  const { data: entries, error } = await q;
  if (error) return gymError(error.message, 500);

  const [{ data: members }, { data: profiles }, { data: admins }] = await Promise.all([
    client.from("gym_members").select("id, student_id").eq("gym_id", coach.gymId),
    client.from("profiles").select("id, display_name, email"),
    client.from("profiles").select("id, display_name, email"),
  ]);
  const studentByMember = new Map((members ?? []).map((m: any) => [m.id, m.student_id]));
  const nameById = new Map((profiles ?? []).map((p: any) => [p.id, p.display_name || p.email]));
  const adminById = new Map((admins ?? []).map((p: any) => [p.id, p.display_name || p.email]));

  const rows = (entries ?? []).map((e: any) => ({
    ...e,
    member_name: e.member_id ? (nameById.get(studentByMember.get(e.member_id)) ?? "Socio") : null,
    admin_name: e.processed_by ? (adminById.get(e.processed_by) ?? null) : null,
  }));

  // Estadísticas: ingresos (intentos permitidos) vs socios únicos.
  const allowed = rows.filter((r: any) => r.result === "allowed");
  const uniqueMembers = new Set(allowed.map((r: any) => r.member_id).filter(Boolean));

  return gymJson({
    entries: rows,
    stats: {
      total_attempts: rows.length,
      allowed_count: allowed.length,
      denied_count: rows.length - allowed.length,
      unique_members: uniqueMembers.size,
    },
  });
}

/**
 * POST: control de ingreso por DNI. Toda la decisión se toma en el backend
 * (RPC atómica con pagos y vencimientos reales); el frontend no decide nada.
 * Body: { dni, idempotency_key? }
 */
export async function POST(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return gymError("JSON inválido", 400);
  }

  const dni = normalizarDni(body?.dni);
  if (!dni || typeof body?.dni !== "string" || body.dni.trim() !== dni) {
    return gymError("Ingresá un DNI válido de 7 u 8 dígitos, solo números", 400);
  }

  const idempotencyKey =
    typeof body?.idempotency_key === "string" && body.idempotency_key.trim()
      ? body.idempotency_key.trim().slice(0, 100)
      : randomUUID();

  const client = getAdminClient();
  const { data, error } = await client.rpc("gym_register_entry", {
    p_gym_id: coach.gymId,
    p_dni_digits: dni,
    p_recorded_by: coach.id,
    p_idempotency_key: idempotencyKey,
  });
  if (error) return gymError(error.message, 500);

  return gymJson({ ...data, idempotency_key: idempotencyKey });
}
