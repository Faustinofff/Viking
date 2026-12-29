"use client";
import { useEffect, useRef, useState } from "react";
import { useAppStore } from "@/lib/store";
import { normalizarDni } from "@/lib/gym";
import { supabase } from "@/lib/supabase";

/**
 * Modal de bloqueo obligatorio de DNI para alumnos de gimnasios con
 * capacidad `gym`. No se puede cerrar, omitir ni sortear navegando.
 * No usa toasts: bloquea toda la interfaz hasta completar el registro.
 */
export default function StudentGymDniModal() {
  const usuario = useAppStore((s) => s.usuarioActual);
  const clearGymDniPending = useAppStore((s) => s.clearGymDniPending);
  const refreshStudentGymDni = useAppStore((s) => s.refreshStudentGymDni);
  const [dni, setDni] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const firstInput = useRef<HTMLInputElement>(null);

  // El modal SOLO aparece cuando el backend confirmó de forma expresa que:
  //   - es alumno (rol === "alumno"),
  //   - su entrenador tiene gym habilitado Y aún no tiene DNI (gymDniRequired === true),
  //   - y el estado ya está resuelto (no está en "unknown").
  // Cualquier valor indefinido/cargando/error mantiene el modal completamente invisible.
  const bloqueado =
    usuario?.rol === "alumno" &&
    usuario.gymDniRequired === true &&
    usuario.gymDniPending === true &&
    usuario.gymDniUnknown !== true;
  useEffect(() => {
    if (!bloqueado) return;
    firstInput.current?.focus();
    // Bloquear navegación por teclado / historial mientras el modal esté activo.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") e.preventDefault();
    };
    const onPopState = () => {
      window.history.pushState(null, "", window.location.href);
    };
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, [bloqueado]);

  useEffect(() => {
    if (usuario?.rol !== "alumno") return;
    // El estado de DNI lo resuelve refreshStudentGymDni() (disparado desde
    // auth-provider). Aquí solo se reintenta si quedó sin resolver (error):
    // mientras esté "unknown" NO se muestra el modal.
    if (usuario.gymDniUnknown === true) {
      const t = setTimeout(() => refreshStudentGymDni(), 800);
      return () => clearTimeout(t);
    }
  }, [usuario?.id, usuario?.rol, usuario?.gymDniUnknown]);

  if (!bloqueado) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (saving) return;

    const limpio = normalizarDni(dni);
    if (!limpio) {
      setError("Ingresá un DNI válido de 7 u 8 dígitos, solo números.");
      return;
    }
    if (dni.trim() !== limpio) {
      setError("El DNI no puede contener letras, puntos, espacios ni caracteres especiales.");
      return;
    }
    if (confirmar.trim() !== dni.trim()) {
      setError("Ambos campos deben coincidir exactamente.");
      return;
    }

    setSaving(true);
    try {
      const { data: sesion } = await supabase.auth.getSession();
      const token = sesion.session?.access_token;
      if (!token) throw new Error("Sesión no iniciada. Volvé a ingresar.");
      const res = await fetch("/api/student/gym-dni", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dni: dni.trim(), confirmDni: confirmar.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setError(data?.error ?? "No se pudo guardar el DNI. Intentá de nuevo.");
        return;
      }
      clearGymDniPending();
    } catch (err: any) {
      setError(err?.message ?? "Error de conexión. Intentá de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="gym-dni-title">
      <div className="card w-full max-w-md p-7 border-accent/20 shadow-glow-strong animate-fade-in">
        <div className="flex flex-col items-center text-center mb-6">
          <img src="/Viking.png" alt="Viking" className="w-14 h-14 object-contain mb-4" />
          <h1 id="gym-dni-title" className="text-xl font-bold text-white">Registro obligatorio de DNI</h1>
          <p className="text-sm text-white/50 mt-2 leading-relaxed">
            Tu gimnasio requiere registrar tu DNI para habilitar el acceso a Viking. Completá este paso una sola vez para continuar.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="label mb-1.5 block" htmlFor="gym-dni-input">DNI</label>
            <input
              ref={firstInput}
              id="gym-dni-input"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="7 u 8 dígitos, sin puntos"
              value={dni}
              onChange={(e) => { setDni(e.target.value); setError(null); }}
              className="input text-lg tracking-widest font-mono"
              maxLength={8}
              required
            />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="gym-dni-confirm">Confirmar DNI</label>
            <input
              id="gym-dni-confirm"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Repetí el mismo DNI"
              value={confirmar}
              onChange={(e) => { setConfirmar(e.target.value); setError(null); }}
              className="input text-lg tracking-widest font-mono"
              maxLength={8}
              required
            />
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-400">
              {error}
            </div>
          )}

          <button type="submit" disabled={saving} className="btn-primary w-full py-3">
            {saving ? "Validando..." : "Guardar y continuar"}
          </button>
        </form>

        <p className="text-[11px] text-white/30 text-center mt-5">
          Tus datos se utilizan únicamente para identificar tu socio en el control de ingreso del gimnasio.
        </p>
      </div>
    </div>
  );
}
