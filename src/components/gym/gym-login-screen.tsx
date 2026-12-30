"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { signInWithGoogleToGym } from "@/lib/auth";
import { gymFetch } from "./gym-api";

interface Props {
  slug: string;
  displayName: string;
  logoUrl: string | null;
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export default function GymLoginScreen({ slug, displayName, logoUrl }: Props) {
  const router = useRouter();
  const usuario = useAppStore((s) => s.usuarioActual);
  const [error, setError] = useState("");
  const [joinStatus, setJoinStatus] = useState<"idle" | "joining" | "done">("idle");
  const joinStarted = useRef(false);

  // Si la persona ya tiene sesión (o acaba de autenticar), se asocia en
  // servidor al gimnasio de este enlace. El backend resuelve el slug, valida
  // el gimnasio y evita duplicados o conflictos con otros entrenadores.
  useEffect(() => {
    if (!usuario || joinStarted.current) return;
    joinStarted.current = true;
    setJoinStatus("joining");
    gymFetch<{ ok: boolean; status?: string }>("/api/gym/join", {
      method: "POST",
      body: JSON.stringify({ slug }),
    })
      .then(() => {
        setJoinStatus("done");
        try { localStorage.removeItem("viking_gym_slug"); localStorage.removeItem("viking_gym_name"); } catch {}
        router.replace("/alumno");
      })
      .catch((e: any) => {
        setError(e?.message ?? "No se pudo asociar tu cuenta a este gimnasio.");
        setJoinStatus("idle");
      });
  }, [usuario, slug, router]);

  const handleSocio = useCallback(async () => {
    setError("");
    try {
      localStorage.setItem("viking_rol", "alumno");
      localStorage.setItem("viking_gym_slug", slug);
      localStorage.setItem("viking_gym_name", displayName);
      await signInWithGoogleToGym(slug);
    } catch {
      setError("Error al iniciar sesión con Google");
    }
  }, [slug, displayName]);

  return (
    <div className="min-h-[100dvh] bg-bg-primary flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-10">
          <img
            src={logoUrl || "/Viking.png"}
            alt={displayName}
            className="w-16 h-16 object-contain rounded-xl"
          />
          <h1 className="text-3xl font-bold text-white tracking-tight mt-4">{displayName}</h1>
          <p className="text-zinc-400 text-sm mt-2">Acceso exclusivo de socios</p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm text-center">
            {error}
          </div>
        )}

        {joinStatus === "joining" || joinStatus === "done" ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8">
            <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-zinc-400">Vinculando tu cuenta con {displayName}…</p>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              onClick={handleSocio}
              className="w-full flex items-center gap-4 p-4 rounded-2xl bg-[#16191F] border border-emerald-500/40 hover:border-emerald-400 transition-all active:scale-[0.98] text-left"
            >
              <span className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shrink-0">
                <GoogleIcon />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-white">Acceder como socio</span>
                <span className="block text-xs text-zinc-400 mt-0.5">Ingresá con tu cuenta de Viking</span>
              </span>
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-white/30 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>

            <button
              onClick={handleSocio}
              className="w-full flex items-center justify-center gap-2 p-4 rounded-2xl bg-[#14161B] border border-white/10 hover:border-white/20 transition-all active:scale-[0.98] text-sm font-semibold text-white"
            >
              Registrarme como socio
            </button>
          </div>
        )}

        <p className="text-zinc-500 text-xs text-center mt-8">
          Al continuar, aceptás los{" "}
          <Link href="/politica-de-privacidad" className="text-zinc-400 hover:text-accent transition-colors underline underline-offset-2">
            Términos
          </Link>{" "}
          y la{" "}
          <Link href="/politica-de-privacidad" className="text-zinc-400 hover:text-accent transition-colors underline underline-offset-2">
            Política de Privacidad
          </Link>
        </p>
      </div>
    </div>
  );
}
