import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** GET: historial completo de pagos del gimnasio (nunca se sobrescriben). */
export async function GET(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  const client = getAdminClient();
  const { data: payments, error } = await client
    .from("gym_payments")
    .select("id, member_id, paid_on, amount, due_date, notes, confirmed, recorded_by, created_at")
    .eq("gym_id", coach.gymId)
    .order("paid_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) return gymError(error.message, 500);

  const { data: members } = await client
    .from("gym_members")
    .select("id, student_id")
    .eq("gym_id", coach.gymId);
  const { data: profiles } = await client
    .from("profiles")
    .select("id, display_name, email");
  const nameById = new Map((profiles ?? []).map((p: any) => [p.id, p.display_name || p.email]));
  const memberById = new Map((members ?? []).map((m: any) => [m.id, m]));

  const rows = (payments ?? []).map((p: any) => {
    const studentId = memberById.get(p.member_id)?.student_id;
    return { ...p, member_name: (studentId && nameById.get(studentId)) || "Socio", student_id: studentId ?? null };
  });
  return gymJson({ payments: rows });
}

/** POST: registra un pago confirmado. Nunca modifica pagos anteriores. */
export async function POST(req: NextRequest) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return gymError("JSON inválido", 400);
  }

  const memberId = String(body?.member_id ?? "").trim();
  const paidOn = String(body?.paid_on ?? "").trim();
  const dueDate = String(body?.due_date ?? "").trim();
  const amount = Number(body?.amount);
  const notes = typeof body?.notes === "string" ? body.notes.slice(0, 1000) : "";
  const confirmed = body?.confirmed === undefined ? true : body.confirmed === true;

  if (!memberId || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return gymError("Socio, fecha de pago y fecha de vencimiento son obligatorios", 400);
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999_999_999) {
    return gymError("El monto abonado debe ser mayor a 0", 400);
  }
  if (dueDate < paidOn) {
    return gymError("La fecha de vencimiento no puede ser anterior a la fecha de pago", 400);
  }

  const client = getAdminClient();
  const { data: member } = await client
    .from("gym_members")
    .select("id")
    .eq("id", memberId)
    .eq("gym_id", coach.gymId)
    .maybeSingle();
  if (!member) return gymError("Socio no encontrado en este gimnasio", 404);

  const { data: payment, error } = await client
    .from("gym_payments")
    .insert({
      gym_id: coach.gymId,
      member_id: memberId,
      paid_on: paidOn,
      amount,
      due_date: dueDate,
      notes,
      confirmed,
      recorded_by: coach.id,
    })
    .select("*")
    .single();
  if (error) return gymError(error.message, 500);

  // El estado de cuota NO se guarda duplicado: se deriva de los pagos.
  return gymJson({ success: true, payment }, 201);
}
