import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicGymBySlug } from "@/lib/gym-public";
import GymLoginScreen from "@/components/gym/gym-login-screen";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const gym = await getPublicGymBySlug(params.slug);
  if (!gym) return { title: "Página no encontrada" };
  return {
    title: `${gym.displayName} · Acceso de socios`,
    description: `Accedé como socio de ${gym.displayName} en Viking.`,
  };
}

/** Enlace público exclusivo de un gimnasio para ingreso/registro de socios. */
export default async function GymPublicLoginPage({ params }: { params: { slug: string } }) {
  const gym = await getPublicGymBySlug(params.slug);
  if (!gym) notFound();

  return (
    <GymLoginScreen
      slug={gym.slug}
      displayName={gym.displayName}
      logoUrl={gym.logoUrl}
    />
  );
}
