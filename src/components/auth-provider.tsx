"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { getCurrentUser, onAuthStateChange, setUidCookie, clearUidCookie } from "@/lib/auth";
import { createProfile, getProfile } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/admin";
import { trackLogin } from "@/lib/telemetry";
import {
  installMetaPixelFlush,
  installMetaPixelDebugTools,
  onMetaPixelDispatch,
  waitForMetaPixelDispatch,
} from "@/lib/meta-pixel";
import AppLoader from "@/components/app-loader";

const STORAGE_LAST_PATH = "viking_last_path";

/**
 * Persiste el marcador de despacho server-side cuando un flush en background
 * despacha CompleteRegistration. Es best-effort: el marcador local ya evita
 * duplicados en este navegador. NO confirma recepción por Meta.
 */
async function persistMetaDispatchedAt(
  userId: string,
  dispatchedAt: number
): Promise<void> {
  try {
    const user = await getCurrentUser();
    if (!user || user.id !== userId) return;
    const existing = user.user_metadata?.meta_cr_dispatched_at;
    if (typeof existing === "string" && existing.trim().length > 0) return;
    await supabase.auth.updateUser({
      data: { meta_cr_dispatched_at: new Date(dispatchedAt).toISOString() },
    });
  } catch {
    // Best-effort: un fallo de red/metadatos no rompe la app.
  }
}

/**
 * Navegación dura con guarda de Pixel. `window.location.replace` destruye el
 * documento; si hay un CompleteRegistration en curso, eso podría cortar la
 * entrega a `fbevents.js`. La espera es acotada: la navegación siempre ocurre.
 */
async function hardNavigate(target: string): Promise<void> {
  await waitForMetaPixelDispatch();
  if (typeof window !== "undefined") window.location.replace(target);
}

function saveLastPath(path: string) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(STORAGE_LAST_PATH, path); } catch {}
}

function loadLastPath(): string | null {
  if (typeof window === "undefined") return null;
  try { return localStorage.getItem(STORAGE_LAST_PATH); } catch { return null; }
}

/** Slug de la invitación firmada activa (cookie HttpOnly), o null. */
async function activeGymInviteSlug(): Promise<string | null> {
  try {
    const res = await fetch("/api/gym/invite", { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return typeof data?.gym?.slug === "string" ? data.gym.slug : null;
  } catch {
    return null;
  }
}

// Conserva la query string: la ruta del entrenamiento activo lleva ?rutinaId=&diaId=
// y perderlos al relanzar es lo que descarta la sesión en curso.
function currentFullPath(): string {
  return window.location.pathname + window.location.search;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const setUsuario = useAppStore((s) => s.setUsuario);
  const cerrarSesion = useAppStore((s) => s.cerrarSesion);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loading && pathname && !pathname.startsWith("/auth/")) {
      saveLastPath(currentFullPath());
    }
  }, [pathname, loading]);

  // Reintenta CompleteRegistration si quedó pendiente porque el Pixel no había
  // cargado. No interactúa con sesión, redirects ni navegación. Las herramientas
  // de recuperación manual sólo se exponen si viking_meta_debug === "1".
  useEffect(() => {
    installMetaPixelFlush();
    installMetaPixelDebugTools();
  }, []);

  // Si un flush en background despacha CompleteRegistration, persistimos el
  // marcador server-side (sólo para el usuario logueado actual).
  useEffect(() => {
    return onMetaPixelDispatch((userId, dispatchedAt) => {
      void persistMetaDispatchedAt(userId, dispatchedAt);
    });
  }, []);

  useEffect(() => {
    const init = async () => {
      const user = await getCurrentUser();
      if (user) {
        setUidCookie(user.id);
        // En /g/<slug> la propia pantalla gestiona la incorporación con DNI y
        // verificación en backend; no se aplica el flujo general de rol/onboarding.
        if (window.location.pathname.startsWith("/g/")) {
          setLoading(false);
          return;
        }
        const inviteSlug = await activeGymInviteSlug();
        if (inviteSlug) {
          await hardNavigate(`/g/${inviteSlug}`);
          setLoading(false);
          return;
        }
        const meta = user.user_metadata as Record<string, string> || {};
        const nombre = meta.nombre ?? meta.full_name ?? user.email?.split("@")[0] ?? "";
        const rol = meta.rol as "coach" | "alumno" | undefined;

        if (rol && nombre) {
          const existing = await getProfile(user.id).catch(() => null);
          if (!existing) {
            await createProfile(user.id, user.email ?? "", nombre, rol).catch(() => {});
          }
          setUsuario({
            id: user.id, nombre, email: user.email ?? "", rol,
            ...(rol === "alumno" ? { gymDniUnknown: true } : {}),
          });
          trackLogin();
          if (rol === "alumno") {
            useAppStore.getState().refreshStudentGymDni();
          }
          if (isAdmin(user.email)) {
            router.replace("/admin");
          } else if (pathname !== "/admin" && pathname !== "/auth/onboarding") {
            // keep current path
          }
        } else if (pathname !== "/auth/onboarding") {
          router.replace("/auth/onboarding");
        }
      }
      setLoading(false);
    };
    init();
  }, []);

  useEffect(() => {
    const { data: { subscription } } = onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) {
        const user = session.user;
        setUidCookie(user.id);
        // Si hay invitación firmada activa, ninguna sesión puede derivar al
        // dashboard general sin antes completar la asociación en /g/<slug>.
        if (!window.location.pathname.startsWith("/g/")) {
          void activeGymInviteSlug().then((inviteSlug) => {
            if (inviteSlug) void hardNavigate(`/g/${inviteSlug}`);
          });
          return;
        }
        const meta = user.user_metadata as Record<string, string> || {};
        const nombre = meta.nombre ?? meta.full_name ?? user.email?.split("@")[0] ?? "";
        const rol = meta.rol as "coach" | "alumno" | undefined;

        if (rol && nombre) {
          getProfile(user.id).then((existing) => {
            if (!existing) {
              createProfile(user.id, user.email ?? "", nombre, rol).catch(() => {});
            }
          }).catch(() => {});
          setUsuario({
            id: user.id, nombre, email: user.email ?? "", rol,
            ...(rol === "alumno" ? { gymDniUnknown: true } : {}),
          });
          trackLogin();
          if (rol === "alumno") {
            useAppStore.getState().refreshStudentGymDni();
          }
          if (isAdmin(user.email)) {
            if (window.location.pathname !== "/admin") {
              window.setTimeout(() => { void hardNavigate("/admin"); }, 50);
            }
          } else {
            const section = rol === "coach" ? "/dashboard" : "/alumno";
            const currentPath = window.location.pathname;
            // En el enlace público de un gimnasio (/g/<slug>), la propia pantalla
            // asocia la cuenta al gym en servidor antes de redirigir al alumno.
            if (currentPath.startsWith("/g/")) return;
            const alreadyInside = currentPath === section || currentPath.startsWith(section + "/");
            if (alreadyInside) {
              // Ya está dentro del app logueada (p.ej. en el medio de un entreno):
              // NO navegar ni recargar. supabase emite SIGNED_IN en cada vuelta al
              // foreground; recargar aquí descarta la sesión activa. El reload SSR
              // de branding lo gestiona el script del layout raíz una vez por pestaña.
              return;
            }
            const lastPath = loadLastPath();
            const target = lastPath && lastPath.startsWith(section) ? lastPath : section;
            // Recarga completa: garantiza que el servidor (SSR) renderice la
            // cookie viking_uid y el branding PWA en el HTML del primer paint
            // (iOS toma el nombre de la app de ese HTML original). Si hay un
            // CompleteRegistration en curso, espera acotada antes de destruir
            // el documento.
            window.setTimeout(() => { void hardNavigate(target); }, 50);
          }
        } else {
          router.replace("/auth/onboarding");
        }
      }

      if (event === "SIGNED_OUT") {
        clearUidCookie();
        cerrarSesion();
      }
    });

    return () => subscription?.unsubscribe();
  }, []);

  // Guard de render (solo visual): mientras se resuelve la sesión existente no
  // se monta ninguna página (ni Login ni App). Sin splash, sin timer: usa el
  // estado loading ya existente y mientras tanto muestra el loader real de
  // Viking (que desaparece en cuanto la sesión se resuelve y loading pasa a
  // false). El Login decide después si pintarse con el estado que ya usa para
  // redirigir (usuarioActual). No modifica sesión, redirects ni navegación.
  if (loading) return <AppLoader />;
  return <>{children}</>;
}
