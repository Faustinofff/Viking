import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/admin";
import { authenticateUser, extractToken } from "@/lib/gym-permissions";
import { resolveActiveGymBySlug } from "@/lib/gym-public";
import { normalizarDni, gymToday } from "@/lib/gym";
import { GYM_INVITE_COOKIE, inviteCookieDeleteOptions, verifyGymInvite } from "@/lib/gym-invite";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type JoinResult =
  | { ok: true; status: "joined" | "already_joined"; verified: true; gymName: string; displayName: string }
  | { ok: false; error: string; code: string };

function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s || s.length > 60 || /[\x00-\x1f<>]/.test(s)) return null;
  return s;
}

/**
 * Incorporación obligatoria de socios desde /g/<slug>.
 * - La identidad del gimnasio NO viene del cuerpo: se obtiene de la cookie
 *   HttpOnly firmada por el servidor y se re-resuelve en BD (gym_enabled).
 * - Exige DNI válido (7-8 dígitos) + confirmación exacta, guardado normalizado
 *   en gym_member_identities (nunca en logs ni respuestas).
 * - Crea/completa profiles (student), coach_students activo con el coach
 *   propietario, gym_members y gym_member_identities de forma idempotente.
 * - Re-lee las 4 condiciones en BD antes de devolver ok y limpiar la cookie.
 */
export async function POST(req: NextRequest) {
  const user = await authenticateUser(extractToken(req));
  if (!user) {
    return NextResponse.json({ ok: false, error: "No autenticado. Ingresá nuevamente.", code: "UNAUTHENTICATED" } satisfies JoinResult, { status: 401 });
  }

  // Contexto firmado: el cliente no puede elegir ni alterar el gimnasio.
  const cookieSlug = await verifyGymInvite(req.cookies.get(GYM_INVITE_COOKIE)?.value);
  const invParam = req.nextUrl.searchParams.get("inv");
  const invSlug = invParam ? await verifyGymInvite(invParam) : null;
  const invitedSlug = cookieSlug ?? invSlug;
  if (!invitedSlug) {
    return NextResponse.json({
      ok: false,
      error: "Abrí este registro desde el enlace exclusivo de tu gimnasio.",
      code: "INVITATION_REQUIRED",
    } satisfies JoinResult, { status: 403 });
  }

  let body: any;
  try { body = await req.json(); } catch { body = {}; }
  if (body?.slug && body.slug !== invitedSlug) {
    return NextResponse.json({ ok: false, error: "El enlace del gimnasio no coincide con tu invitación.", code: "SLUG_MISMATCH" } satisfies JoinResult, { status: 400 });
  }

  const resolved = await resolveActiveGymBySlug(invitedSlug);
  if (!resolved) {
    return NextResponse.json({
      ok: false,
      error: "El gimnasio no existe o el enlace no está habilitado.",
      code: "NOT_FOUND",
    } satisfies JoinResult, { status: 404 });
  }
  const gym = { id: resolved.gymId, name: resolved.gymName, timezone: resolved.gymTimezone };
  const coach = { id: resolved.coachId };

  // Validación estricta de DNI y confirmación.
  const rawDni = body?.dni;
  const rawConfirm = body?.confirmDni;
  const dni = normalizarDni(rawDni);
  const confirmDni = normalizarDni(rawConfirm);
  if (!dni || typeof rawDni !== "string" || rawDni.trim() !== dni) {
    return NextResponse.json({
      ok: false,
      error: "El DNI debe tener 7 u 8 dígitos, solo números, sin puntos ni espacios.",
      code: "INVALID_DNI",
    } satisfies JoinResult, { status: 400 });
  }
  if (typeof rawConfirm !== "string" || rawConfirm.trim() !== dni || dni !== confirmDni) {
    return NextResponse.json({
      ok: false,
      error: "Ambos campos de DNI deben coincidir exactamente.",
      code: "DNI_MISMATCH",
    } satisfies JoinResult, { status: 400 });
  }

  const firstName = cleanName(body?.firstName);
  const lastName = cleanName(body?.lastName);
  const fullName = [firstName, lastName].filter(Boolean).join(" ");

  const admin = getAdminClient();

  // ── 1) Perfil del usuario (crear o completar sin sobrescribir datos) ──
  const { data: profile } = await admin
    .from("profiles")
    .select("id, role, email, display_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profile && (profile.role === "coach" || profile.role === "admin")) {
    return NextResponse.json({
      ok: false,
      error: "Esta cuenta no puede registrarse como socio de un gimnasio.",
      code: "ROLE_NOT_ALLOWED",
    } satisfies JoinResult, { status: 403 });
  }
  if (profile && profile.role && profile.role !== "student") {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta tiene un rol incompatible para registrarte como socio.",
      code: "ROLE_NOT_ALLOWED",
    } satisfies JoinResult, { status: 403 });
  }

  if (!profile) {
    if (!fullName) {
      return NextResponse.json({
        ok: false,
        error: "Completá tu nombre y apellido para registrar tu socio.",
        code: "NAME_REQUIRED",
      } satisfies JoinResult, { status: 400 });
    }
    const now = new Date().toISOString();
    const { error: insertErr } = await admin.from("profiles").insert({
      id: user.id,
      email: user.email,
      display_name: fullName,
      role: "student",
      onboarded: true,
      created_at: now,
      updated_at: now,
    });
    if (insertErr && insertErr.code !== "23505") {
      return NextResponse.json({ ok: false, error: "No se pudo crear tu perfil de socio.", code: "PROFILE_INSERT_FAILED" } satisfies JoinResult, { status: 500 });
    }
  } else if (profile.role !== "student") {
    const { error: roleErr } = await admin
      .from("profiles")
      .update({ role: "student", updated_at: new Date().toISOString() })
      .eq("id", user.id)
      .is("role", null);
    if (roleErr) {
      return NextResponse.json({ ok: false, error: "No se pudo completar tu perfil de socio.", code: "PROFILE_UPDATE_FAILED" } satisfies JoinResult, { status: 500 });
    }
  } else if (!profile.display_name?.trim() && fullName) {
    await admin.from("profiles")
      .update({ display_name: fullName, updated_at: new Date().toISOString() })
      .eq("id", user.id);
  }

  // Mantener los metadatos de Auth alineados (sin pisar otros campos).
  try {
    const { data: authUser } = await admin.auth.admin.getUserById(user.id);
    const meta = (authUser.user?.user_metadata ?? {}) as Record<string, any>;
    if (meta.rol !== "alumno" || !meta.nombre) {
      await admin.auth.admin.updateUserById(user.id, {
        user_metadata: {
          ...meta,
          rol: "alumno",
          nombre: typeof meta.nombre === "string" && meta.nombre.trim() ? meta.nombre : (fullName || profile?.display_name || user.email.split("@")[0]),
        },
      });
    }
  } catch {
    // No bloquea la incorporación: la autoridad es profiles.role = student.
  }

  // ── 2) Chequeos de conflicto (no sobrescribir vínculos ajenos) ──
  const { data: existingRels } = await admin
    .from("coach_students")
    .select("coach_id, status")
    .eq("student_id", user.id);

  const rels = (existingRels ?? []) as Array<{ coach_id: string; status: string }>;
  const sameCoach = rels.find((r) => r.coach_id === coach.id);
  const otherAny = rels.find((r) => r.coach_id !== coach.id);

  if (otherAny) {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta ya está asociada a otro entrenador. No se puede vincular a este gimnasio automáticamente.",
      code: "ALREADY_LINKED_OTHER_COACH",
    } satisfies JoinResult, { status: 409 });
  }
  if (sameCoach && sameCoach.status !== "active") {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta tiene una asociación previa con este gimnasio que no está activa. Contactá al entrenador.",
      code: "RELATION_NOT_ACTIVE",
    } satisfies JoinResult, { status: 409 });
  }

  const { data: existingMember } = await admin
    .from("gym_members")
    .select("id, gym_id")
    .eq("student_id", user.id)
    .maybeSingle();

  if (existingMember && existingMember.gym_id !== gym.id) {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta ya está asociada a otro gimnasio.",
      code: "ALREADY_IN_OTHER_GYM",
    } satisfies JoinResult, { status: 409 });
  }

  const { data: dupDni } = await admin
    .from("gym_member_identities")
    .select("student_id, dni_digits")
    .eq("gym_id", gym.id)
    .eq("dni_digits", dni)
    .maybeSingle();

  if (dupDni && dupDni.student_id !== user.id) {
    return NextResponse.json({
      ok: false,
      error: "Ese DNI ya está registrado para otro socio de este gimnasio.",
      code: "DNI_ALREADY_USED",
    } satisfies JoinResult, { status: 409 });
  }

  const { data: ownIdentity } = await admin
    .from("gym_member_identities")
    .select("member_id, gym_id, dni_digits")
    .eq("student_id", user.id)
    .maybeSingle();

  if (ownIdentity && ownIdentity.dni_digits !== dni) {
    return NextResponse.json({
      ok: false,
      error: "Tu cuenta ya tiene un DNI registrado en este gimnasio. Contactá al entrenador para cambiarlo.",
      code: "DNI_ALREADY_REGISTERED",
    } satisfies JoinResult, { status: 409 });
  }

  // ── 3) Crear/asegurar relaciones (idempotente) ──
  if (!sameCoach) {
    const { error: relErr } = await admin
      .from("coach_students")
      .insert({ coach_id: coach.id, student_id: user.id, status: "active" });
    if (relErr && relErr.code !== "23505") {
      return NextResponse.json({ ok: false, error: "No se pudo vincular la cuenta al entrenador del gimnasio.", code: "REL_INSERT_FAILED" } satisfies JoinResult, { status: 500 });
    }
  }

  let memberId = existingMember?.id as string | undefined;
  if (!memberId) {
    const { data: member, error: memberErr } = await admin
      .from("gym_members")
      .insert({
        gym_id: gym.id,
        coach_id: coach.id,
        student_id: user.id,
        joined_at: gymToday(gym.timezone),
        notes: "",
      })
      .select("id")
      .maybeSingle();
    memberId = member?.id;
    if (memberErr && memberErr.code !== "23505") {
      return NextResponse.json({ ok: false, error: "No se pudo registrar tu cuenta en el gimnasio.", code: "MEMBER_INSERT_FAILED" } satisfies JoinResult, { status: 500 });
    }
    if (!memberId) {
      const { data: again } = await admin
        .from("gym_members")
        .select("id, gym_id")
        .eq("student_id", user.id)
        .maybeSingle();
      if (again?.gym_id !== gym.id) {
        return NextResponse.json({ ok: false, error: "Tu cuenta ya está asociada a otro gimnasio.", code: "ALREADY_IN_OTHER_GYM" } satisfies JoinResult, { status: 409 });
      }
      memberId = again.id;
    }
  }

  if (!ownIdentity) {
    const { error: identityErr } = await admin
      .from("gym_member_identities")
      .upsert(
        {
          member_id: memberId,
          gym_id: gym.id,
          student_id: user.id,
          dni_digits: dni,
          verified_at: new Date().toISOString(),
        },
        { onConflict: "member_id" }
      );
    if (identityErr) {
      if (identityErr.code === "23505") {
        return NextResponse.json({
          ok: false,
          error: "Ese DNI ya está registrado para otro socio de este gimnasio.",
          code: "DNI_ALREADY_USED",
        } satisfies JoinResult, { status: 409 });
      }
      return NextResponse.json({ ok: false, error: "No se pudo guardar tu DNI. Intentá de nuevo.", code: "IDENTITY_INSERT_FAILED" } satisfies JoinResult, { status: 500 });
    }
  }

  // ── 4) VERIFICACIÓN FINAL REAL EN BD antes de autorizar /alumno ──
  const [profileCheck, relCheck, memberCheck, identityCheck] = await Promise.all([
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    admin.from("coach_students")
      .select("coach_id, status")
      .eq("student_id", user.id)
      .eq("coach_id", coach.id)
      .eq("status", "active")
      .maybeSingle(),
    admin.from("gym_members")
      .select("gym_id, coach_id")
      .eq("student_id", user.id)
      .eq("gym_id", gym.id)
      .maybeSingle(),
    admin.from("gym_member_identities")
      .select("gym_id, dni_digits")
      .eq("student_id", user.id)
      .eq("gym_id", gym.id)
      .maybeSingle(),
  ]);

  const verified =
    profileCheck.data?.role === "student" &&
    relCheck.data?.coach_id === coach.id &&
    relCheck.data?.status === "active" &&
    memberCheck.data?.gym_id === gym.id &&
    memberCheck.data?.coach_id === coach.id &&
    identityCheck.data?.gym_id === gym.id &&
    identityCheck.data?.dni_digits === dni;

  if (!verified) {
    return NextResponse.json({
      ok: false,
      error: "No pudimos confirmar tu incorporación al gimnasio. Intentá de nuevo; no se crearon duplicados.",
      code: "VERIFICATION_FAILED",
    } satisfies JoinResult, { status: 500 });
  }

  const res = NextResponse.json({
    ok: true,
    status: existingMember && ownIdentity ? "already_joined" : "joined",
    verified: true,
    gymName: gym.name,
    displayName: resolved.displayName,
  } satisfies JoinResult);
  // Invitación consumida: el acceso quedó confirmado en BD.
  res.cookies.delete(inviteCookieDeleteOptions(req.headers.get("host")));
  return res;
}
