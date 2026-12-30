import { supabase } from "./supabase";

export async function signInWithGoogle() {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/login` },
  });
  if (error) throw error;
  return data;
}

/**
 * OAuth de socio: fija primero la invitación firmada (cookie HttpOnly + token
 * en el redirectTo) para que el contexto del gimnasio sobreviva a Google,
 * incluso si el navegador vuelve por otro subdominio (www/apex).
 */
export async function signInWithGoogleToGym(slug: string) {
  const res = await fetch("/api/gym/invite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug }),
    cache: "no-store",
  });
  const inv = await res.json().catch(() => ({}));
  if (!res.ok || !inv?.ok || !inv?.token || inv.gym?.slug !== slug) {
    throw new Error(inv?.error ?? "No se pudo preparar el acceso al gimnasio.");
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${window.location.origin}/g/${slug}?inv=${encodeURIComponent(inv.token)}`,
    },
  });
  if (error) throw error;
  return data;
}

export async function getCurrentUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export function onAuthStateChange(callback: (event: string, session: any) => void) {
  return supabase.auth.onAuthStateChange(callback);
}

/** Cookie para que el servidor (SSR) renderice el branding PWA del usuario. */
export function setUidCookie(uid: string) {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `viking_uid=${encodeURIComponent(uid)}; path=/; max-age=2592000; SameSite=Lax`;
  } catch {}
}

export function clearUidCookie() {
  if (typeof document === "undefined") return;
  try {
    document.cookie = "viking_uid=; path=/; max-age=0";
  } catch {}
}
