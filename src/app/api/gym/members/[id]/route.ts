import { NextRequest } from "next/server";
import { requireGymCoach } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { calcularEstadoCuota, gymToday, normalizarDni } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** GET: ficha completa de un socio (historial de pagos e ingresos). */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  const client = getAdminClient();
  const { data: member } = await client
    .from("gym_members")
    .select("id, gym_id, student_id, joined_at, notes, created_at, updated_at")
    .eq("id", params.id)
    .eq("gym_id", coach.gymId)
    .maybeSingle();
  if (!member) return gymError("Socio no encontrado", 404);

  const [profileRes, identRes, paysRes, entriesRes] = await Promise.all([
    client.from("profiles").select("display_name, email").eq("id", member.student_id).maybeSingle(),
    client.from("gym_member_identities").select("dni_digits, verified_at").eq("member_id", member.id).maybeSingle(),
    client.from("gym_payments").select("*").eq("member_id", member.id)
      .order("paid_on", { ascending: false }).order("created_at", { ascending: false }),
    client.from("gym_entry_attempts").select("*").eq("member_id", member.id)
      .order("attempted_at", { ascending: false }).limit(100),
  ]);

  const pays = paysRes.data ?? [];
  const confirmed = pays.filter((p: any) => p.confirmed === true)
    .sort((a: any, b: any) => b.due_date.localeCompare(a.due_date) || b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at));
  const vigente = confirmed[0] ?? null;
  const estado = calcularEstadoCuota(vigente?.due_date ?? null, gymToday(coach.gymTimezone));
  const lastAllowed = (entriesRes.data ?? []).find((e: any) => e.result === "allowed")?.attempted_at ?? null;

  return gymJson({
    member: {
      id: member.id,
      student_id: member.student_id,
      nombre: profileRes.data?.display_name ?? profileRes.data?.email ?? "Sin nombre",
      email: profileRes.data?.email ?? "",
      dni: identRes.data?.dni_digits ?? null,
      joined_at: member.joined_at,
      notes: member.notes ?? "",
      quota_status: estado.status,
      due_date: vigente?.due_date ?? null,
      days_remaining: estado.days_remaining,
      can_enter: estado.puedeIngresar,
      last_entry_at: lastAllowed,
    },
    payments: pays,
    entries: entriesRes.data ?? [],
  });
}

/**
 * PATCH: edita información administrativa del socio (notas, fecha de ingreso
 * y/o DNI). Nunca altera pagos ni registros de ingreso.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const coach = await requireGymCoach(req);
  if (!coach) return gymError("No autorizado", 403);
  let body: any;
  try {
    body = await req.json();
  } catch {
    return gymError("JSON inválido", 400);
  }

  const client = getAdminClient();
  const { data: member } = await client
    .from("gym_members")
    .select("id, student_id")
    .eq("id", params.id)
    .eq("gym_id", coach.gymId)
    .maybeSingle();
  if (!member) return gymError("Socio no encontrado", 404);

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.notes === "string") {
    updates.notes = body.notes.slice(0, 2000);
  }
  if (typeof body.joined_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.joined_at)) {
    updates.joined_at = body.joined_at;
  }
  if (Object.keys(updates).length > 1) {
    const { error } = await client.from("gym_members").update(updates).eq("id", member.id);
    if (error) return gymError(error.message, 500);
  }

  if (body.dni !== undefined && body.dni !== null && String(body.dni).trim() !== "") {
    const dni = normalizarDni(body.dni);
    if (!dni || String(body.dni).trim() !== dni) {
      return gymError("DNI inválido: 7 u 8 dígitos, solo números", 400);
    }
    const { data: dup } = await client
      .from("gym_member_identities")
      .select("member_id")
      .eq("gym_id", coach.gymId)
      .eq("dni_digits", dni)
      .maybeSingle();
    if (dup && dup.member_id !== member.id) {
      return gymError("Ese DNI ya pertenece a otro socio de este gimnasio", 409);
    }
    const { error: idErr } = await client
      .from("gym_member_identities")
      .upsert(
        {
          member_id: member.id,
          gym_id: coach.gymId,
          student_id: member.student_id,
          dni_digits: dni,
          verified_at: new Date().toISOString(),
        },
        { onConflict: "member_id" }
      );
    if (idErr) return gymError(idErr.message, 500);
  }

  return gymJson({ success: true });
}
