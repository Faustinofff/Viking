import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { calcularEstadoCuota, gymToday } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/gym/members — socios del gimnasio autenticado con estado de cuota,
 * último pago, último ingreso permitido y DNI (solo para el admin del gym).
 * La fuente de verdad de vigencia es SIEMPRE gym_payments + fecha actual.
 */
export async function GET(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  const client = getAdminClient();
  const today = gymToday(coach.gymTimezone);

  // Asegurar que los alumnos activos del coach figuren como socios (incluidos
  // los preexistentes). No modifica DNI, pagos ni notas.
  const { data: rels } = await client
    .from("coach_students")
    .select("student_id")
    .eq("coach_id", coach.id)
    .eq("status", "active");

  const { data: existingMembers } = await client
    .from("gym_members")
    .select("student_id")
    .eq("gym_id", coach.gymId);
  const known = new Set((existingMembers ?? []).map((m: any) => m.student_id));

  const missing = (rels ?? [])
    .map((r: any) => r.student_id)
    .filter((sid: string) => !known.has(sid));
  if (missing.length) {
    await client.from("gym_members").upsert(
      missing.map((sid) => ({
        gym_id: coach.gymId,
        coach_id: coach.id,
        student_id: sid,
        joined_at: today,
        notes: "",
      })),
      { onConflict: "student_id", ignoreDuplicates: true }
    );
  }

  const { data: members, error } = await client
    .from("gym_members")
    .select("id, gym_id, coach_id, student_id, joined_at, notes, created_at, updated_at")
    .eq("gym_id", coach.gymId)
    .order("created_at", { ascending: false });
  if (error) return gymError(error.message, 500);

  const memberIds = (members ?? []).map((m: any) => m.id);
  const studentIds = (members ?? []).map((m: any) => m.student_id);

  const [identities, payments, attempts, profiles] = await Promise.all([
    memberIds.length
      ? client.from("gym_member_identities").select("member_id, dni_digits, verified_at").in("member_id", memberIds)
      : Promise.resolve({ data: [] }),
    memberIds.length
      ? client.from("gym_payments").select("*").in("member_id", memberIds).order("paid_on", { ascending: false }).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    memberIds.length
      ? client.from("gym_entry_attempts").select("member_id, attempted_at, result").in("member_id", memberIds).eq("result", "allowed").order("attempted_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    studentIds.length
      ? client.from("profiles").select("id, display_name, email").in("id", studentIds)
      : Promise.resolve({ data: [] }),
  ]);

  const identByMember = new Map((identities.data ?? []).map((i: any) => [i.member_id, i]));
  const profileById = new Map((profiles.data ?? []).map((p: any) => [p.id, p]));
  const paysByMember = new Map<string, any[]>();
  for (const p of (payments.data ?? []) as any[]) {
    const arr = paysByMember.get(p.member_id) ?? [];
    arr.push(p);
    paysByMember.set(p.member_id, arr);
  }
  const lastAllowedByMember = new Map<string, string>();
  for (const a of (attempts.data ?? []) as any[]) {
    if (!lastAllowedByMember.has(a.member_id)) lastAllowedByMember.set(a.member_id, a.attempted_at);
  }

  const rows = (members ?? []).map((m: any) => {
    const profile = profileById.get(m.student_id) as any;
    const ident = identByMember.get(m.id) as any;
    const pays = paysByMember.get(m.id) ?? [];
    // Pago vigente = confirmado con mayor due_date (desempate paid_on, created_at).
    const confirmed = pays.filter((p) => p.confirmed === true)
      .sort((a, b) => b.due_date.localeCompare(a.due_date) || b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at));
    const vigente = confirmed[0] ?? null;
    const estado = calcularEstadoCuota(vigente?.due_date ?? null, today);

    return {
      id: m.id,
      student_id: m.student_id,
      nombre: profile?.display_name ?? profile?.email ?? "Sin nombre",
      email: profile?.email ?? "",
      dni: ident?.dni_digits ?? null,
      joined_at: m.joined_at,
      notes: m.notes ?? "",
      last_paid_on: vigente?.paid_on ?? null,
      last_amount: vigente?.amount ?? null,
      due_date: vigente?.due_date ?? null,
      quota_status: estado.status,
      days_remaining: estado.days_remaining,
      can_enter: estado.puedeIngresar,
      last_entry_at: lastAllowedByMember.get(m.id) ?? null,
      total_payments: pays.length,
    };
  });

  return gymJson({ members: rows, today, timezone: coach.gymTimezone });
}
