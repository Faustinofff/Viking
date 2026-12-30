import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/admin";
import { authenticateUser, extractToken } from "@/lib/gym-permissions";
import { normalizeGymSlug, gymToday } from "@/lib/gym";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type JoinResult =
  | { ok: true; status: "joined" | "already_joined"; gymName: string }
  | { ok: false; error: string; code: string };

/**
 * POST: asocia al usuario autenticado al gimnasio identificado por slug.
 * - Resuelve el slug en servidor (nunca confía en gym_id del cliente).
 * - Valida que el gimnasio exista y que el coach tenga gym_enabled.
 * - No crea cuentas duplicadas ni sobrescribe asociaciones con OTRO coach.
 * - Idempotente si el usuario ya pertenece a ese mismo gimnasio/coach.
 */
export async function POST(req: NextRequest) {
  const user = await authenticateUser(extractToken(req));
  if (!user) {
    return NextResponse.json({ ok: false, error: "No autenticado.", code: "UNAUTHENTICATED" } satisfies JoinResult, { status: 401 });
  }

  let body: any;
  try { body = await req.json(); } catch { body = {}; }
  const slug = normalizeGymSlug(body?.slug);
  if (!slug) {
    return NextResponse.json({ ok: false, error: "Enlace de gimnasio inválido.", code: "INVALID_SLUG" } satisfies JoinResult, { status: 400 });
  }

  const admin = getAdminClient();

  // Resolver gimnasio por slug (server-side).
  const { data: gym, error: gymErr } = await admin
    .from("gyms")
    .select("id, name, slug, timezone")
    .ilike("slug", slug)
    .maybeSingle();

  if (gymErr || !gym) {
    return NextResponse.json({ ok: false, error: "El gimnasio no existe o el enlace no es válido.", code: "NOT_FOUND" } satisfies JoinResult, { status: 404 });
  }

  const { data: link } = await admin
    .from("coach_gyms")
    .select("coach_id")
    .eq("gym_id", gym.id)
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!link?.coach_id) {
    return NextResponse.json({ ok: false, error: "El gimnasio no está disponible.", code: "NOT_AVAILABLE" } satisfies JoinResult, { status: 404 });
  }

  const { data: coach } = await admin
    .from("profiles")
    .select("id, role, gym_enabled")
    .eq("id", link.coach_id)
    .maybeSingle();

  if (!coach || coach.role !== "coach" || coach.gym_enabled !== true) {
    return NextResponse.json({ ok: false, error: "El gimnasio no está disponible.", code: "NOT_AVAILABLE" } satisfies JoinResult, { status: 404 });
  }

  // Perfil del usuario autenticado.
  const { data: profile } = await admin
    .from("profiles")
    .select("id, role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json({ ok: false, error: "Tu perfil todavía no está listo. Intentá de nuevo en unos segundos.", code: "PROFILE_NOT_READY" } satisfies JoinResult, { status: 409 });
  }

  if (profile.role === "coach" || profile.role === "admin") {
    return NextResponse.json({ ok: false, error: "Esta cuenta no puede registrarse como socio de un gimnasio.", code: "ROLE_NOT_ALLOWED" } satisfies JoinResult, { status: 403 });
  }

  // No sobrescribir asociaciones existentes con OTRO coach.
  const { data: existingRels } = await admin
    .from("coach_students")
    .select("coach_id, status")
    .eq("student_id", user.id);

  const rels = (existingRels ?? []) as Array<{ coach_id: string; status: string }>;
  const sameCoach = rels.find((r) => r.coach_id === coach.id);
  const otherActive = rels.find((r) => r.coach_id !== coach.id && r.status === "active");
  const otherAny = rels.find((r) => r.coach_id !== coach.id);

  if (otherActive) {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta ya está asociada a otro entrenador. No se puede vincular a este gimnasio automáticamente.",
      code: "ALREADY_LINKED_OTHER_COACH",
    } satisfies JoinResult, { status: 409 });
  }

  // Si existe relación con otro coach (aunque no activa), no sobrescribir en silencio.
  if (otherAny && !sameCoach) {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta tiene una asociación previa con otro entrenador. No se puede vincular automáticamente.",
      code: "EXISTING_RELATION_CONFLICT",
    } satisfies JoinResult, { status: 409 });
  }

  // Crear relación coach-student si no existe (idempotente).
  if (!sameCoach) {
    const { error: relErr } = await admin
      .from("coach_students")
      .insert({ coach_id: coach.id, student_id: user.id, status: "active" });
    if (relErr) {
      // carrera: si ya existe, continuar
      if (relErr.code !== "23505") {
        return NextResponse.json({ ok: false, error: "No se pudo vincular la cuenta al gimnasio.", code: "REL_INSERT_FAILED" } satisfies JoinResult, { status: 500 });
      }
    }
  } else if (sameCoach.status !== "active") {
    // Misma coach pero relación no activa: no reactivar en silencio.
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta tiene una asociación previa con este gimnasio que no está activa. Contactá al entrenador.",
      code: "RELATION_NOT_ACTIVE",
    } satisfies JoinResult, { status: 409 });
  }

  // Asegurar fila gym_members (idempotente).
  const { data: existingMember } = await admin
    .from("gym_members")
    .select("id, gym_id")
    .eq("student_id", user.id)
    .maybeSingle();

  if (existingMember) {
    if (existingMember.gym_id !== gym.id) {
      return NextResponse.json({
        ok: false,
        error: "Tu cuenta ya está asociada a otro gimnasio.",
        code: "ALREADY_IN_OTHER_GYM",
      } satisfies JoinResult, { status: 409 });
    }
    return NextResponse.json({ ok: true, status: "already_joined", gymName: gym.name } satisfies JoinResult);
  }

  const { error: memberErr } = await admin
    .from("gym_members")
    .insert({
      gym_id: gym.id,
      coach_id: coach.id,
      student_id: user.id,
      joined_at: gymToday(gym.timezone ?? "America/Argentina/Buenos_Aires"),
      notes: "",
    });

  if (memberErr) {
    // carrera de duplicado: tratar como ya vinculado si corresponde
    if (memberErr.code === "23505") {
      const { data: again } = await admin
        .from("gym_members")
        .select("id, gym_id")
        .eq("student_id", user.id)
        .maybeSingle();
      if (again?.gym_id === gym.id) {
        return NextResponse.json({ ok: true, status: "already_joined", gymName: gym.name } satisfies JoinResult);
      }
      return NextResponse.json({ ok: false, error: "Tu cuenta ya está asociada a otro gimnasio.", code: "ALREADY_IN_OTHER_GYM" } satisfies JoinResult, { status: 409 });
    }
    return NextResponse.json({ ok: false, error: "No se pudo registrar tu cuenta en el gimnasio.", code: "MEMBER_INSERT_FAILED" } satisfies JoinResult, { status: 500 });
  }

  return NextResponse.json({ ok: true, status: "joined", gymName: gym.name } satisfies JoinResult);
}
