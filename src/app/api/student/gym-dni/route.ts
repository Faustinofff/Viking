import { NextRequest } from "next/server";
import { requireGymStudent } from "@/lib/gym-permissions";
import { gymError, gymJson } from "@/lib/gym-http";
import { getAdminClient } from "@/lib/admin";
import { normalizarDni, gymToday } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET: comprueba si el alumno autenticado pertenece a un gimnasio con
 * capacidad `gym` y si ya tiene DNI válido. Devuelve SOLO boolean, nunca el DNI.
 */
export async function GET(req: NextRequest) {
  const student = await requireGymStudent(req);
  if (!student) return gymJson({ gymRequired: false, hasDni: false }, 200);
  return gymJson({ gymRequired: true, hasDni: student.hasDni }, 200);
}

/**
 * POST: registro obligatorio de DNI del alumno.
 * Body: { dni, confirmDni }. Valida formato, coincidencia exacta y
 * unicidad dentro del gimnasio. Crea/actualiza el socio si aún no existía.
 */
export async function POST(req: NextRequest) {
  const student = await requireGymStudent(req);
  if (!student) return gymError("No pertenecés a un gimnasio con el módulo gym habilitado", 403);
  if (student.hasDni) return gymJson({ success: true, alreadyRegistered: true }, 200);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return gymError("JSON inválido", 400);
  }

  const dni = normalizarDni(body?.dni);
  const confirmDni = normalizarDni(body?.confirmDni);
  if (!dni) {
    return gymError("El DNI debe tener 7 u 8 dígitos, sin letras, puntos ni espacios", 400);
  }
  if (typeof body?.dni !== "string" || body.dni.trim() !== dni) {
    return gymError("El DNI solo puede contener números", 400);
  }
  if (dni !== confirmDni) {
    return gymError("Los dos campos de DNI deben coincidir exactamente", 400);
  }

  const client = getAdminClient();

  // Evitar duplicados dentro del mismo gimnasio.
  const { data: dup } = await client
    .from("gym_member_identities")
    .select("student_id")
    .eq("gym_id", student.gymId)
    .eq("dni_digits", dni)
    .maybeSingle();
  if (dup && dup.student_id !== student.id) {
    return gymError("Ese DNI ya está registrado para otro socio de este gimnasio", 409);
  }

  // Asegurar registro de socio (alumnos preexistentes sin fila en gym_members).
  const { data: existingMember } = await client
    .from("gym_members")
    .select("id, gym_id, coach_id, student_id")
    .eq("student_id", student.id)
    .maybeSingle();

  let memberId: string;
  if (existingMember) {
    if (existingMember.gym_id !== student.gymId) {
      return gymError("Tu cuenta pertenece a otro gimnasio", 403);
    }
    memberId = existingMember.id;
  } else {
    const { data: member, error: memberErr } = await client
      .from("gym_members")
      .insert({
        gym_id: student.gymId,
        coach_id: student.coachId,
        student_id: student.id,
        joined_at: gymToday(student.gymTimezone),
        notes: "",
      })
      .select("id")
      .single();
    if (memberErr || !member) return gymError(memberErr?.message ?? "No se pudo registrar el socio", 500);
    memberId = member.id;
  }

  const { error: insertErr } = await client
    .from("gym_member_identities")
    .upsert(
      {
        member_id: memberId,
        gym_id: student.gymId,
        student_id: student.id,
        dni_digits: dni,
        verified_at: new Date().toISOString(),
      },
      { onConflict: "member_id" }
    );
  if (insertErr) {
    if (insertErr.code === "23505") {
      return gymError("Ese DNI ya está registrado para otro socio de este gimnasio", 409);
    }
    return gymError(insertErr.message, 500);
  }

  return gymJson({ success: true, hasDni: true }, 200);
}
