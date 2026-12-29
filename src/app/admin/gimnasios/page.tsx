"use client";
import { useCallback, useEffect, useState } from "react";

interface CoachGymRow {
  id: string;
  email: string;
  display_name: string;
  gym_enabled: boolean;
  gym_id: string | null;
  gym_name: string | null;
  gym_timezone: string;
}

export default function AdminGimnasiosPage() {
  const [coaches, setCoaches] = useState<CoachGymRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [updating, setUpdating] = useState<string | null>(null);
  const [editing, setEditing] = useState<CoachGymRow | null>(null);
  const [form, setForm] = useState({ name: "", timezone: "America/Argentina/Buenos_Aires", logo_url: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data: sesion } = await (await import("@/lib/supabase")).supabase.auth.getSession();
    const token = sesion.session?.access_token;
    if (!token) {
      setError("Sesión no iniciada");
      setLoading(false);
      return;
    }
    try {
      const r = await fetch("/api/admin/gym-access", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error ?? "Error cargando coaches");
        setCoaches([]);
      } else {
        setCoaches(data.coaches ?? []);
        setError(null);
      }
    } catch (e: any) {
      setError(e?.message ?? "Error de conexión");
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = async (c: CoachGymRow) => {
    setUpdating(c.id);
    setError(null);
    try {
      const { data: sesion } = await (await import("@/lib/supabase")).supabase.auth.getSession();
      const token = sesion.session?.access_token;
      if (!token) throw new Error("Sesión no iniciada");
      const r = await fetch("/api/admin/gym-access", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ coachId: c.id, enabled: !c.gym_enabled }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? "Error al cambiar la capacidad");
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Error al cambiar la capacidad");
    } finally {
      setUpdating(null);
    }
  };

  const openEdit = (c: CoachGymRow) => {
    setEditing(c);
    setForm({
      name: c.gym_name ?? "",
      timezone: c.gym_timezone || "America/Argentina/Buenos_Aires",
      logo_url: "",
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const { data: sesion } = await (await import("@/lib/supabase")).supabase.auth.getSession();
      const token = sesion.session?.access_token;
      if (!token) throw new Error("Sesión no iniciada");
      const r = await fetch("/api/admin/gym-access", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          coachId: editing.id,
          name: form.name,
          timezone: form.timezone,
          ...(form.logo_url.trim() ? { logo_url: form.logo_url.trim() } : {}),
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error ?? "Error al guardar");
      setEditing(null);
      await load();
    } catch (e: any) {
      setError(e?.message ?? "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  const filtered = coaches.filter((c) => {
    const q = search.toLowerCase();
    return !q || c.display_name?.toLowerCase().includes(q) || c.email?.toLowerCase().includes(q) ||
      c.gym_name?.toLowerCase().includes(q);
  });
  const enabledCount = coaches.filter((c) => c.gym_enabled).length;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white">Módulo Gimnasio</h1>
        <p className="text-sm text-white/40 mt-0.5">
          Habilitá la capacidad <span className="text-white/70 font-mono">gym</span> por coach (mismo mecanismo que Personalización). Al activarla se crea su gimnasio y sus alumnos pasan a ser socios automáticamente.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex gap-2 border-b border-white/[0.06] pb-2 sm:border-b-0 sm:pb-0">
          <span className="px-4 py-2 rounded-lg text-sm font-medium bg-accent/10 text-accent border border-accent/20">
            Habilitados ({enabledCount})
          </span>
        </div>
        <input
          type="text"
          placeholder="Buscar coach o gimnasio..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input w-full sm:max-w-xs sm:ml-auto"
        />
      </div>

      {error && (
        <div className="card bg-red-500/10 border border-red-500/20 p-3 text-sm text-red-400">{error}</div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card text-center py-12 text-white/40 text-sm">No se encontraron coaches</div>
      ) : (
        <div className="space-y-2">
          {filtered.map((c) => (
            <div key={c.id} className="card flex flex-col md:flex-row md:items-center gap-3 p-4">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="w-9 h-9 rounded-full bg-accent/20 flex items-center justify-center text-sm font-medium text-accent flex-shrink-0">
                  {c.display_name?.[0]?.toUpperCase() ?? "?"}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{c.display_name}</p>
                  <p className="text-xs text-white/40 truncate">{c.email}</p>
                  {c.gym_name && <p className="text-xs text-accent/80 truncate mt-0.5">{c.gym_name} · {c.gym_timezone}</p>}
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  c.gym_enabled ? "bg-accent/20 text-accent" : "bg-white/[0.06] text-white/40"
                }`}>
                  {c.gym_enabled ? "Gym habilitado" : "Sin permiso"}
                </span>
                {c.gym_enabled && (
                  <button onClick={() => openEdit(c)} className="btn-ghost text-[11px] !px-3 !py-1.5">
                    Configurar gimnasio
                  </button>
                )}
                <button
                  onClick={() => toggle(c)}
                  disabled={updating === c.id}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full transition-all ${
                    c.gym_enabled
                      ? "bg-red-500/10 text-red-400 hover:bg-red-500/20"
                      : "bg-green-500/10 text-green-400 hover:bg-green-500/20"
                  } ${updating === c.id ? "opacity-50" : ""}`}
                >
                  {updating === c.id ? "..." : c.gym_enabled ? "Quitar capacidad" : "Activar gym"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card w-full max-w-md space-y-4">
            <h2 className="text-lg font-bold text-white">Configurar gimnasio</h2>
            <p className="text-xs text-white/40">{editing.display_name}</p>
            <div className="space-y-3">
              <div>
                <label className="label mb-1.5 block">Nombre del gimnasio</label>
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label className="label mb-1.5 block">Zona horaria</label>
                <input className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
                <p className="text-[11px] text-white/30 mt-1">Ej: America/Argentina/Buenos_Aires</p>
              </div>
              <div>
                <label className="label mb-1.5 block">URL del logo (opcional)</label>
                <input className="input" value={form.logo_url} onChange={(e) => setForm({ ...form, logo_url: e.target.value })} placeholder="https://..." />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn-secondary" onClick={() => setEditing(null)}>Cancelar</button>
              <button className="btn-primary" disabled={saving} onClick={saveEdit}>{saving ? "Guardando..." : "Guardar"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
