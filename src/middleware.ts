import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { normalizeGymSlug } from "@/lib/gym";
import {
  GYM_INVITE_COOKIE,
  inviteCookieDeleteOptions,
  inviteCookieSetOptions,
  signGymInvite,
  verifyGymInvite,
} from "@/lib/gym-invite";

/**
 * Fija el contexto firmado del gimnasio al abrir /g/<slug>, incluido el
 * retorno de Google OAuth. La cookie es HttpOnly + firmada HMAC: el cliente no
 * puede manipularla. El backend re-resuelve el gimnasio y valida gym_enabled
 * en cada operación.
 */
export async function middleware(request: NextRequest) {
  const match = request.nextUrl.pathname.match(/^\/g\/([^/]+)\/?$/);
  if (!match) return NextResponse.next();

  let rawSlug = match[1];
  try { rawSlug = decodeURIComponent(rawSlug); } catch { /* inválido */ }
  const slug = normalizeGymSlug(rawSlug);
  const host = request.headers.get("host");
  const existing = await verifyGymInvite(request.cookies.get(GYM_INVITE_COOKIE)?.value);

  if (!slug) {
    const res = NextResponse.next();
    res.cookies.delete(inviteCookieDeleteOptions(host));
    return res;
  }

  // El retorno OAuth puede traer el token firmado en ?inv= (segundo canal si la
  // cookie se particionó por www/apex). Se valida firma y coincidencia de slug.
  const invParam = request.nextUrl.searchParams.get("inv");
  const invSlug = invParam ? await verifyGymInvite(invParam) : null;
  const token = await signGymInvite(slug);

  if (invParam && invSlug === slug && existing !== slug) {
    const cleanUrl = new URL(`/g/${slug}`, request.url);
    const res = NextResponse.redirect(cleanUrl, 302);
    res.cookies.set({ ...inviteCookieSetOptions(host), value: token ?? "" });
    return res;
  }

  const res = NextResponse.next();
  if (existing !== slug && token) {
    res.cookies.set({ ...inviteCookieSetOptions(host), value: token });
  }
  return res;
}

export const config = {
  matcher: ["/g/:path*"],
};
