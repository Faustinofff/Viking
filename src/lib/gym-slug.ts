import { normalizeGymSlug, slugifyGymName } from "@/lib/gym";

export { normalizeGymSlug, slugifyGymName };

/**
 * Semilla estable para derivar el slug de un gimnasio: el nombre/branding que
 * el coach configuró en Personalización (si existe) o, si no, el nombre del gym.
 * Debe usarse igual en /api/gym/context y en la resolución pública /g/[slug].
 */
export function slugSeedForGym(gymName: string, brandName: string | null | undefined): string {
  return brandName?.trim() || gymName?.trim() || "gimnasio";
}

/** Candidatos deterministas y estables para un gimnasio, en orden de preferencia. */
export function candidateGymSlugs(seedName: string, gymId: string): string[] {
  const base = slugifyGymName(seedName) || "gimnasio";
  const compact = gymId.replace(/-/g, "");
  const out: string[] = [];
  for (const c of [base, `${base}-${compact.slice(0, 6)}`, `${base}-${compact.slice(0, 8)}`]) {
    const norm = normalizeGymSlug(c);
    if (norm && !out.includes(norm)) out.push(norm);
  }
  return out;
}
