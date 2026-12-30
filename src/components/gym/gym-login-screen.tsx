"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getCurrentUser, onAuthStateChange, signInWithGoogleToGym } from "@/lib/auth";
import { normalizarDni } from "@/lib/gym";
import { gymFetch } from "./gym-api";

interface Props {
  slug: string;
  displayName: string;
  logoUrl: string | null;
}

type View = "initial" | "login" | "register" | "complete";

interface JoinResponse {
  ok: boolean;
  status?: "joined" | "already_joined";
  verified?: boolean;
  error?: string;
  code?: string;
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 48z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l7.98 6.19z" />
    </svg>
  );
}

/** Valida DNI en cliente con la misma regla estricta del backend. */
function validateDni(dni: string, confirmDni: string): { dni: string } | { error: string } {
  const limpio = normalizarDni(dni);
  if (!limpio || dni.trim() !== limpio) {
    return { error: "El DNI debe tener 7 u 8 dígitos, solo números, sin puntos ni espacios." };
  }
  if (confirmDni.trim() !== limpio) {
    return { error: "Ambos campos de DNI deben coincidir exactamente." };
  }
  return { dni: limpio };
}

/**Confirma que la cookie firmada de invitación corresponde a un gimnasio activo. */
async function ensureActiveInvite(slug: string): Promise<void> {
  const res = await fetch("/api/gym/invite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error ?? "El enlace de tu gimnasio no está disponible.");
  }
}

export default function GymLoginScreen({ slug, displayName, logoUrl }: Props) {
  const router = useRouter();
  const [view, setView] = useState<View>("initial");
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [emailSesion, setEmailSesion] = useState("");

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dni, setDni] = useState("");
  const [confirmDni, setConfirmDni] = useState("");
  const submittingRef = useRef(false);
  useEffect(() => { submittingRef.current = submitting; }, [submitting]);

  // Al abrir /g/<slug> (o volver de Google OAuth), el servidor ya fijó la
  // cookie HttpOnly firmada. Se consulta el estado real de asociación en BD:
  // si ya está completa, se entra a /alumno; si no, se exige completar DNI.
  const refreshStatus = useCallback(async (): Promise<boolean> => {
    if (submittingRef.current) return false;
    try {
      const user = await getCurrentUser();
      let token: string | null = null;
      if (user) {
        const { data: sesion } = await supabase.auth.getSession();
        token = sesion.session?.access_token ?? null;
      }
      const res = await fetch("/api/gym/invite", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "El enlace de tu gimnasio no es válido o no está habilitado.");
        return false;
      }
      if (user) {
        const meta = (user.user_metadata ?? {}) as Record<string, any>;
        const fullName = typeof meta.nombre === "string" ? meta.nombre.trim() : "";
        const parts = fullName.split(" ");
        setFirstName((prev) => prev || parts[0] || "");
        setLastName((prev) => prev || parts.slice(1).join(" ") || "");
        setEmail(user.email ?? "");
        setEmailSesion(user.email ?? "");
        if (data.membership?.complete) {
          router.replace("/alumno");
          return true;
        }
        setView("complete");
      }
      return true;
    } catch {
      setError("No se pudo verificar el enlace del gimnasio. Recargá la página.");
      return false;
    }
  }, [router]);

  useEffect(() => {
    try {
      localStorage.removeItem("viking_gym_slug");
      localStorage.removeItem("viking_gym_name");
    } catch {}

    let cancelled = false;
    void refreshStatus().finally(() => { if (!cancelled) setChecking(false); });
    // Si Supabase termina el intercambio PKCE de Google después del primer
    // chequeo, se reevalúa la sesión sin volver al estado inicial.
    const { data: { subscription } } = onAuthStateChange((event, session) => {
      if ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && session?.user) {
        void refreshStatus();
      }
    });
    return () => { cancelled = true; subscription.unsubscribe(); };
  }, [refreshStatus]);

  /** Único punto de incorporación: backend valida invitación + DNI y verifica BD. */
  const joinGym = useCallback(async (datos: { firstName: string; lastName: string; dni: string; confirmDni: string }) => {
    const result = await gymFetch<JoinResponse>("/api/gym/join", {
      method: "POST",
      body: JSON.stringify(datos),
    });
    if (!result?.ok || result.verified !== true) {
      throw new Error(result?.error ?? "No se pudo confirmar tu incorporación al gimnasio.");
    }
  }, []);

  const enterStudentApp = useCallback(() => {
    try {
      localStorage.removeItem("viking_gym_slug");
      localStorage.removeItem("viking_gym_name");
    } catch {}
    router.replace("/alumno");
  }, [router]);

  const handleGoogle = useCallback(async () => {
    setError("");
    setInfo("");
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await ensureActiveInvite(slug);
      await signInWithGoogleToGym(slug);
    } catch (e: any) {
      setError(e?.message ?? "Error al iniciar sesión con Google.");
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [slug]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const dniCheck = validateDni(dni, confirmDni);
    if ("error" in dniCheck) { setError(dniCheck.error); return; }
    if (!firstName.trim() || !lastName.trim()) { setError("Completá tu nombre y apellido."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Ingresá un correo electrónico válido."); return; }
    if (password.length < 6) { setError("La contraseña debe tener al menos 6 caracteres."); return; }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await ensureActiveInvite(slug);
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { nombre: `${firstName.trim()} ${lastName.trim()}`, rol: "alumno" },
          emailRedirectTo: `${window.location.origin}/g/${slug}`,
        },
      });
      if (signUpErr) throw signUpErr;
      if (!data.session) {
        setInfo("Te enviamos un correo para confirmar tu cuenta. Confirmala y volvé a este enlace para completar tu DNI de socio.");
        setView("login");
        submittingRef.current = false;
        setSubmitting(false);
        return;
      }
      await joinGym({ firstName: firstName.trim(), lastName: lastName.trim(), dni: dniCheck.dni, confirmDni });
      enterStudentApp();
    } catch (e: any) {
      setError(e?.message ?? "No se pudo completar el registro. Intentá de nuevo.");
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    if (!email.trim() || !password) { setError("Ingresá tu correo y contraseña."); return; }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await ensureActiveInvite(slug);
      const { error: loginErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (loginErr) throw loginErr;
      const { data: sesion } = await supabase.auth.getSession();
      const token = sesion.session?.access_token;
      if (!token) throw new Error("No se pudo iniciar sesión. Intentá de nuevo.");
      const res = await fetch("/api/gym/invite", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const inv = await res.json().catch(() => ({}));
      if (!res.ok || !inv?.ok) throw new Error(inv?.error ?? "El enlace del gimnasio no está disponible.");
      if (inv.membership?.complete) {
        enterStudentApp();
        return;
      }
      setEmailSesion(email.trim());
      setView("complete");
      submittingRef.current = false;
      setSubmitting(false);
    } catch (e: any) {
      setError(e?.message ?? "No se pudo iniciar sesión. Intentá de nuevo.");
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const dniCheck = validateDni(dni, confirmDni);
    if ("error" in dniCheck) { setError(dniCheck.error); return; }
    if (!firstName.trim() || !lastName.trim()) { setError("Completá tu nombre y apellido."); return; }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await ensureActiveInvite(slug);
      await supabase.auth.updateUser({
        data: { nombre: `${firstName.trim()} ${lastName.trim()}`, rol: "alumno" },
      });
      await joinGym({ firstName: firstName.trim(), lastName: lastName.trim(), dni: dniCheck.dni, confirmDni });
      enterStudentApp();
    } catch (e: any) {
      setError(e?.message ?? "No se pudo completar tu registro de socio. Intentá de nuevo.");
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-bg-primary flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-8">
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
        {info && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm text-center">
            {info}
          </div>
        )}

        {checking ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8">
            <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-zinc-400">Verificando tu acceso…</p>
          </div>
        ) : view === "initial" ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => { setError(""); setInfo(""); setView("login"); }}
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
              type="button"
              onClick={() => { setError(""); setInfo(""); setView("register"); }}
              className="w-full flex items-center justify-center gap-2 p-4 rounded-2xl bg-[#14161B] border border-white/10 hover:border-white/20 transition-all active:scale-[0.98] text-sm font-semibold text-white"
            >
              Registrarme como socio
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-white text-center">
              {view === "complete"
                ? "Completá tu registro de socio"
                : view === "register"
                ? "Nuevo socio"
                : "Ingresar como socio"}
            </h2>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogle}
              className="w-full flex items-center justify-center gap-3 p-3.5 rounded-2xl bg-[#16191F] border border-white/10 hover:border-white/20 disabled:opacity-50 text-sm font-semibold text-white"
            >
              <GoogleIcon />
              {view === "register" ? "Registrarme con Google" : "Continuar con Google"}
            </button>

            <div className="flex items-center gap-3 text-xs text-zinc-500">
              <span className="h-px flex-1 bg-white/10" />
              o con tu correo
              <span className="h-px flex-1 bg-white/10" />
            </div>

            {view === "complete" ? (
              <form onSubmit={handleComplete} className="space-y-3">
                <p className="text-xs text-zinc-400 text-center">
                  Para asociarte a {displayName} y a tu entrenador, completá tus datos y tu DNI.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className="input"
                    placeholder="Nombre"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    autoComplete="given-name"
                    required
                  />
                  <input
                    className="input"
                    placeholder="Apellido"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    autoComplete="family-name"
                    required
                  />
                </div>
                <input className="input w-full" value={emailSesion || email} readOnly disabled />
                <input
                  className="input w-full tracking-widest font-mono"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  placeholder="DNI (7 u 8 dígitos)"
                  value={dni}
                  onChange={(e) => { setDni(e.target.value); setError(""); }}
                  required
                />
                <input
                  className="input w-full tracking-widest font-mono"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  placeholder="Confirmar DNI"
                  value={confirmDni}
                  onChange={(e) => { setConfirmDni(e.target.value); setError(""); }}
                  required
                />
                <button type="submit" disabled={submitting} className="btn-primary w-full">
                  {submitting ? "Confirmando..." : "Confirmar registro de socio"}
                </button>
              </form>
            ) : view === "register" ? (
              <form onSubmit={handleRegister} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className="input"
                    placeholder="Nombre"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    autoComplete="given-name"
                    required
                  />
                  <input
                    className="input"
                    placeholder="Apellido"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    autoComplete="family-name"
                    required
                  />
                </div>
                <input
                  className="input w-full"
                  type="email"
                  placeholder="Correo electrónico"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
                <input
                  className="input w-full"
                  type="password"
                  placeholder="Contraseña (mín. 6 caracteres)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={6}
                  required
                />
                <input
                  className="input w-full tracking-widest font-mono"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  placeholder="DNI (7 u 8 dígitos)"
                  value={dni}
                  onChange={(e) => { setDni(e.target.value); setError(""); }}
                  required
                />
                <input
                  className="input w-full tracking-widest font-mono"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={8}
                  placeholder="Confirmar DNI"
                  value={confirmDni}
                  onChange={(e) => { setConfirmDni(e.target.value); setError(""); }}
                  required
                />
                <button type="submit" disabled={submitting} className="btn-primary w-full">
                  {submitting ? "Registrando..." : "Crear cuenta y asociarme"}
                </button>
              </form>
            ) : (
              <form onSubmit={handlePasswordLogin} className="space-y-3">
                <input
                  className="input w-full"
                  type="email"
                  placeholder="Correo electrónico"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
                <input
                  className="input w-full"
                  type="password"
                  placeholder="Contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button type="submit" disabled={submitting} className="btn-primary w-full">
                  {submitting ? "Ingresando..." : "Ingresar"}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => { setError(""); setInfo(""); setPassword(""); setView("initial"); }}
              className="w-full text-center text-xs text-zinc-500 hover:text-zinc-300"
            >
              Volver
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
