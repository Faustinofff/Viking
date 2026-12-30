import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/admin";
import { authenticateUser, extractToken } from "@/lib/gym-permissions";
import { resolveActiveGymBySlug } from "@/lib/gym-public";
import {
  GYM_INVITE_COOKIE,
  inviteCookieDeleteOptions,
  inviteCookieSetOptions,
  signGymInvite,
  verifyGymInvite,
} from "@/lib/gym-invite";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface GymMembershipStatus {
  signedIn: boolean;
  profileRole: string | null;
  linkedToOwnerCoach: boolean;
  gymMember: boolean;
  hasDni: boolean;
  complete: boolean;
}

type InviteResponse =
  | {
      ok: true;
      token: string;
      gym: { slug: string; displayName: string; logoUrl: string | null };
      membership?: GymMembershipStatus;
    }
  | { ok: false; error: string; code: string };

async function membershipStatus(
  userId: string,
  coachId: string,
  gymId: string
): Promise<GymMembershipStatus> {
  const admin = getAdminClient();
  const [profileRes, relRes, memberRes, identityRes] = await Promise.all([
    admin.from("profiles").select("role").eq("id", userId).maybeSingle(),
    admin.from("coach_students")
      .select("coach_id, status")
      .eq("student_id", userId)
      .eq("coach_id", coachId)
      .eq("status", "active")
      .maybeSingle(),
    admin.from("gym_members")
      .select("id, gym_id")
      .eq("student_id", userId)
      .maybeSingle(),
    admin.from("gym_member_identities")
      .select("student_id, gym_id")
      .eq("student_id", userId)
      .maybeSingle(),
  ]);

  const profileRole = (profileRes.data as any)?.role ?? null;
  const linkedToOwnerCoach = Boolean(relRes.data?.coach_id);
  const gymMember = memberRes.data?.gym_id === gymId;
  const hasDni = identityRes.data?.gym_id === gymId;

  return {
    signedIn: true,
    profileRole,
    linkedToOwnerCoach,
    gymMember,
    hasDni,
    complete: profileRole === "student" && linkedToOwnerCoach && gymMember && hasDni,
  };
}

/** GET: lee la invitación firmada de la cookie HttpOnly y devuelve datos públicos
 *  + (si hay sesión) el estado real de asociación del usuario en BD. */
export async function GET(req: NextRequest) {
  const slug = await verifyGymInvite(req.cookies.get(GYM_INVITE_COOKIE)?.value);
  if (!slug) {
    return NextResponse.json(
      { ok: false, error: "Abrí el enlace exclusivo de tu gimnasio para registrarte.", code: "INVITATION_REQUIRED" } satisfies InviteResponse,
      { status: 404 }
    );
  }

  const resolved = await resolveActiveGymBySlug(slug);
  if (!resolved) {
    const res = NextResponse.json(
      { ok: false, error: "El gimnasio no existe o no está habilitado.", code: "NOT_FOUND" } satisfies InviteResponse,
      { status: 404 }
    );
    res.cookies.delete(inviteCookieDeleteOptions(req.headers.get("host")));
    return res;
  }

  const user = await authenticateUser(extractToken(req));
  const membership = user ? await membershipStatus(user.id, resolved.coachId, resolved.gymId) : undefined;

  return NextResponse.json({
    ok: true,
    token: "",
    gym: { slug: resolved.slug, displayName: resolved.displayName, logoUrl: resolved.brandLogoUrl },
    ...(membership ? { membership } : {}),
  } satisfies InviteResponse);
}

/** POST: emite la cookie HttpOnly firmada luego de validar el gimnasio activo.
 *  Se usa antes de Google OAuth para que el contexto sobreviva al redirect. */
export async function POST(req: NextRequest) {
  let body: any;
  try { body = await req.json(); } catch { body = {}; }
  const resolved = await resolveActiveGymBySlug(body?.slug);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "El gimnasio no existe o el enlace no es válido.", code: "NOT_FOUND" } satisfies InviteResponse,
      { status: 404 }
    );
  }

  const token = await signGymInvite(resolved.slug);
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "No se pudo preparar el acceso al gimnasio.", code: "INVITE_FAILED" } satisfies InviteResponse,
      { status: 500 }
    );
  }

  const res = NextResponse.json({
    ok: true,
    token,
    gym: { slug: resolved.slug, displayName: resolved.displayName, logoUrl: resolved.brandLogoUrl },
  } satisfies InviteResponse);
  res.cookies.set({ ...inviteCookieSetOptions(req.headers.get("host")), value: token });
  return res;
}
