import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { HIT_ALLOWED_COACH_EMAIL } from "@/lib/routine-hit";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export async function POST(req: NextRequest) {
  try {
    const auth = req.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return NextResponse.json({ allowed: false, error: "No autorizado." }, { status: 401 });

    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user?.email) {
      return NextResponse.json({ allowed: false, error: "No autorizado." }, { status: 401 });
    }

    const email = String(data.user.email).trim().toLowerCase();
    const allowed = email === HIT_ALLOWED_COACH_EMAIL.toLowerCase();
    if (!allowed) {
      return NextResponse.json({ allowed: false, error: "HIT no está habilitado para esta cuenta." }, { status: 403 });
    }

    return NextResponse.json({ allowed: true });
  } catch {
    return NextResponse.json({ allowed: false, error: "Error de validación." }, { status: 500 });
  }
}
