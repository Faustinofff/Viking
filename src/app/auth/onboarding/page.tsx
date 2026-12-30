"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { getCurrentUser } from "@/lib/auth";
import { createProfile, saveStudentWeight, saveStudentPhone } from "@/lib/data";
import { trackCompleteRegistration, type TrackResult } from "@/lib/meta-pixel";

export default function OnboardingPage() {
  const router = useRouter();
  const setUsuario = useAppStore((s) => s.setUsuario);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rolGuardado, setRolGuardado] = useState<"coach" | "alumno" | null>(null);
  const [user, setUser] = useState<any>(null);
  const [peso, setPeso] = useState("");
  const [telefono, setTelefono] = useState("");
  const [inviteChecking, setInviteChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    // Quien proviene de /g/<slug> SIEMPRE es socio/alumno: nunca se le muestra
    // la selección de rol. El contexto firmado se conserva en cookie HttpOnly.
    (async () => {
      try {
        const res = await fetch("/api/gym/invite", { cache: "no-store" });
        const inv = await res.json().catch(() => null);
        if (!cancelled && res.ok && inv?.ok && inv?.gym?.slug) {
          const u = await getCurrentUser().catch(() => null);
          if (u) {
            await supabase.auth.updateUser({ data: { rol: "alumno" } }).catch(() => {});
          }
          router.replace(`/g/${inv.gym.slug}`);
          return;
        }
      } catch {}
      if (!cancelled) setInviteChecking(false);
    })();
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    const rol = localStorage.getItem("viking_rol") as "coach" | "alumno" | null;
    if (!rol) {
      setLoading(false);
      return;
    }
    localStorage.removeItem("viking_rol");

    const init = async () => {
      const u = await getCurrentUser();
      if (!u) { router.replace("/login"); return; }
      setUser(u);
      setRolGuardado(rol);
      setLoading(false);
    };
    init();
  }, []);

  const finalizar = async (u: any, rol: "coach" | "alumno", phone: string) => {
    setLoading(true);
    setError("");
    try {
      const nombre = (u.user_metadata?.full_name as string) ?? u.email?.split("@")[0] ?? "Usuario";
      // 1) Crear el perfil PRIMERO: si falla, no se persiste nada más y la
      //    persona puede reintentar el onboarding (no se pierde el registro).
      await createProfile(u.id, u.email ?? "", nombre, rol);
      // 2) Con el perfil creado, intentar el evento. Se pasa el `u` capturado
      //    ANTES de updateUser (snapshot con `created_at` y sin el rol nuevo).
      //    El helper nunca rechaza y jamás debe impedir guardar el rol.
      const cr = await trackCompleteRegistration(u).catch(
        (): TrackResult => ({ dispatched: false, reason: "fbq-error" })
      );
      // 3) Persistir rol (routing) y, SOLO si el evento fue despachado a la
      //    librería REAL, `meta_cr_dispatched_at`. Esto NO confirma recepción
      //    por Meta; si no se despachó, no se marca y puede reintentarse.
      await supabase.auth.updateUser({
        data: {
          nombre,
          rol,
          ...(cr.dispatched
            ? {
                meta_cr_dispatched_at: new Date(
                  cr.dispatchedAt ?? Date.now()
                ).toISOString(),
              }
            : {}),
        },
      });

      if (phone) {
        try { await saveStudentPhone(u.id, phone); } catch {}
        try { localStorage.setItem("viking_telefono", phone); } catch {}
      }

      setUsuario({ id: u.id, nombre, email: u.email ?? "", rol, telefono: phone || undefined });
      router.push(rol === "coach" ? "/dashboard" : "/alumno");
    } catch {
      setError("Error al crear tu perfil. Intentalo de nuevo.");
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !rolGuardado) return;

    const pesoNum = parseFloat(peso);
    if (!peso || isNaN(pesoNum) || pesoNum <= 0) {
      setError("Ingresá un peso válido");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const u = user;
      const nombre = (u.user_metadata?.full_name as string) ?? u.email?.split("@")[0] ?? "Usuario";
      // Perfil primero; si falla, no se persiste el rol y se puede reintentar.
      await createProfile(u.id, u.email ?? "", nombre, rolGuardado);
      // `u` es el snapshot previo a updateUser (con `created_at`): la decisión
      // de registro nuevo se toma con ese snapshot, no con el rol nuevo.
      // El helper nunca rechaza y jamás debe impedir guardar el rol.
      const cr = await trackCompleteRegistration(u).catch(
        (): TrackResult => ({ dispatched: false, reason: "fbq-error" })
      );
      await supabase.auth.updateUser({
        data: {
          nombre,
          rol: rolGuardado,
          ...(cr.dispatched
            ? {
                meta_cr_dispatched_at: new Date(
                  cr.dispatchedAt ?? Date.now()
                ).toISOString(),
              }
            : {}),
        },
      });

      try { await saveStudentWeight(u.id, pesoNum); } catch {}
      if (telefono.trim()) {
        try { await saveStudentPhone(u.id, telefono.trim()); } catch {}
      }

      try {
        const existing = JSON.parse(localStorage.getItem("viking_alumnos_peso") || "{}");
        existing[u.id] = { peso: pesoNum, fecha: new Date().toISOString().split("T")[0] };
        localStorage.setItem("viking_alumnos_peso", JSON.stringify(existing));
      } catch {}

      setUsuario({ id: u.id, nombre, email: u.email ?? "", rol: rolGuardado, telefono: telefono.trim() || undefined });
      router.push("/alumno");
    } catch {
      setError("Error al crear tu perfil. Intentalo de nuevo.");
      setLoading(false);
    }
  };

  if (loading && rolGuardado === "coach") {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 rounded-lg bg-accent animate-pulse mx-auto mb-4" />
          <p className="text-white/40 text-sm">Preparando tu cuenta...</p>
        </div>
      </div>
    );
  }

  const handleCoachSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !rolGuardado) return;
    await finalizar(user, rolGuardado, telefono.trim());
  };

  if (rolGuardado === "coach" && !loading) {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center mb-4">
              <img src="/Viking.png" alt="Viking" className="w-24 h-24 object-contain" />
            </div>
            <h1 className="text-2xl font-extrabold text-white">Bienvenido a Viking</h1>
            <p className="text-white/40 text-sm mt-1">Contanos un poco de vos para empezar</p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm text-center">
              {error}
            </div>
          )}

          <form onSubmit={handleCoachSubmit} className="space-y-4">
            <div>
              <label className="label block mb-1.5">Teléfono</label>
              <input type="tel" className="input" placeholder="+54 11 5555-1234"
                value={telefono} onChange={(e) => setTelefono(e.target.value)} autoFocus />
              <p className="text-[11px] text-white/30 mt-1">Si ponés tu número, tus alumnos van a poder contactarte por WhatsApp con un solo toque.</p>
            </div>
            <button type="submit" className="btn-primary w-full">Comenzar</button>
          </form>
        </div>
      </div>
    );
  }

  if (rolGuardado === "alumno" && !loading) {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center mb-4">
              <img src="/Viking.png" alt="Viking" className="w-24 h-24 object-contain" />
            </div>
            <h1 className="text-2xl font-extrabold text-white">Bienvenido a Viking</h1>
            <p className="text-white/40 text-sm mt-1">Contanos un poco de vos para empezar</p>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm text-center">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="label block mb-1.5">Peso actual (kg)</label>
              <input type="number" step="0.1" min="20" max="300" className="input" placeholder="Ej: 75"
                value={peso} onChange={(e) => setPeso(e.target.value)} required autoFocus />
            </div>
            <div>
              <label className="label block mb-1.5">Teléfono</label>
              <input type="tel" className="input" placeholder="Ej: +54 11 5555-1234"
                value={telefono} onChange={(e) => setTelefono(e.target.value)} />
              <p className="text-[11px] text-white/30 mt-1">Así tu coach puede contactarte por WhatsApp</p>
            </div>
            <button type="submit" className="btn-primary w-full">Comenzar</button>
          </form>
        </div>
      </div>
    );
  }

  // Mientras se verifica la invitación del gimnasio, no se renderiza la
  // pantalla de selección de rol (evita el parpadeo "Soy coach / Soy alumno").
  if (inviteChecking) {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white/40 text-sm">Preparando tu acceso...</p>
        </div>
      </div>
    );
  }

  const handleSeleccionarRol = async (rol: "coach" | "alumno") => {
    const u = await getCurrentUser();
    if (!u) { router.replace("/login"); return; }
    await finalizar(u, rol, "");
  };

  return (
    <div className="min-h-screen bg-bg-primary flex items-center justify-center p-6">
      <div className="w-full max-w-sm text-center">
        <div className="inline-flex w-14 h-14 rounded-2xl bg-accent items-center justify-center mb-4">
          <img src="/Viking.png" alt="Viking" className="w-10 h-10 object-contain" />
        </div>
        <h1 className="text-2xl font-extrabold text-white mb-2">Bienvenido a Viking</h1>
        <p className="text-white/40 text-sm mb-2">No encontramos tu rol. ¿Cómo querés usar la plataforma?</p>
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
            {error}
          </div>
        )}
        <div className="space-y-3 mt-4">
          <button onClick={() => handleSeleccionarRol("coach")} disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2">
            {loading ? "Preparando..." : "Soy coach"}
          </button>
          <button onClick={() => handleSeleccionarRol("alumno")} disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 text-white">
            Soy alumno
          </button>
        </div>
      </div>
    </div>
  );
}
