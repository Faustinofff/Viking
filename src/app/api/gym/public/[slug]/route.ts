import { NextRequest, NextResponse } from "next/server";
import { getPublicGymBySlug } from "@/lib/gym-public";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Ctx = { params: { slug: string } };

/** GET público: resuelve un gimnasio habilitado por su slug (solo datos públicos). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const gym = await getPublicGymBySlug(params.slug);
  if (!gym) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  return NextResponse.json({
    ok: true,
    gym: { slug: gym.slug, name: gym.gymName },
    branding: { name: gym.displayName, logoUrl: gym.logoUrl },
  });
}
