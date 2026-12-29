import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { calcularEstadoCuota, gymToday } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** Dashboard de vencimientos calculado en vivo desde gym_payments. */
export async function GET(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  const client = getAdminClient();
  const today = gymToday(coach.gymTimezone);

  const { data: members } = await client
    .from("gym_members")
    .select("id, student_id, notes, joined_at")
    .eq("gym_id", coach.gymId);
  const memberIds = (members ?? []).map((m: any) => m.id);

  const [{ data: profiles }, { data: payments }, { data: notifications }] = await Promise.all([
    client.from("profiles").select("id, display_name, email"),
    memberIds.length
      ? client.from("gym_payments").select("member_id, paid_on, amount, due_date, confirmed")
          .in("member_id", memberIds).eq("confirmed", true)
      : Promise.resolve({ data: [] }),
    client.from("notifications")
      .select("user_id, due_date, notif_type, created_at")
      .eq("gym_id", coach.gymId)
      .in("notif_type", ["gym_due_soon", "gym_due_overdue"]),
  ]);

  const nameById = new Map((profiles ?? []).map((p: any) => [p.id, p.display_name || p.email]));
  const paysByMember = new Map<string, any[]>();
  for (const p of (payments ?? []) as any[]) {
    const arr = paysByMember.get(p.member_id) ?? [];
    arr.push(p);
    paysByMember.set(p.member_id, arr);
  }

  const notifKey = new Set(
    (notifications ?? []).map((n: any) => `${n.user_id}|${n.due_date}|${n.notif_type}`)
  );

  const rows = (members ?? []).map((m: any) => {
    const pays = paysByMember.get(m.id) ?? [];
    const vigente = pays.sort((a: any, b: any) =>
      b.due_date.localeCompare(a.due_date) || b.paid_on.localeCompare(a.paid_on)
    )[0] ?? null;
    const estado = calcularEstadoCuota(vigente?.due_date ?? null, today);
    return {
      member_id: m.id,
      student_id: m.student_id,
      nombre: nameById.get(m.student_id) ?? "Sin nombre",
      notes: m.notes ?? "",
      due_date: vigente?.due_date ?? null,
      last_paid_on: vigente?.paid_on ?? null,
      last_amount: vigente?.amount ?? null,
      quota_status: estado.status,
      days_remaining: estado.days_remaining,
      can_enter: estado.puedeIngresar,
      warned: vigente?.due_date ? notifKey.has(`${m.student_id}|${vigente.due_date}|gym_due_soon`) : false,
    };
  });

  return gymJson({
    today,
    timezone: coach.gymTimezone,
    groups: {
      proximas_a_vencer: rows.filter((r) => r.quota_status === "proxima_a_vencer"),
      vence_hoy: rows.filter((r) => r.quota_status === "vence_hoy"),
      vencidas: rows.filter((r) => r.quota_status === "vencida"),
      sin_pago: rows.filter((r) => r.quota_status === "sin_pago"),
      vigentes: rows.filter((r) => r.quota_status === "vigente"),
    },
    counts: {
      socios: rows.length,
      proximas_a_vencer: rows.filter((r) => r.quota_status === "proxima_a_vencer").length,
      vence_hoy: rows.filter((r) => r.quota_status === "vence_hoy").length,
      vencidas: rows.filter((r) => r.quota_status === "vencida").length,
      sin_pago: rows.filter((r) => r.quota_status === "sin_pago").length,
    },
  });
}

/**
 * POST: ejecuta manualmente la generación idempotente de avisos (misma
 * función SQL que ejecuta pg_cron). No envía email/SMS/push: escribe en
 * `notifications`, el canal operativo real de Viking.
 */
export async function POST(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  const client = getAdminClient();
  const { data, error } = await client.rpc("gym_generate_due_notifications");
  if (error) return gymError(error.message, 500);
  return gymJson({ success: true, generated: Number(data ?? 0) });
}
