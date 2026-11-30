"use client";
import { useEffect, useState, useMemo, useCallback } from "react";
import { useConfirmToast } from "@/components/toast";
import { getAuthHeaders } from "@/lib/admin-client";

interface CoachRow {
  id: string;
  email: string;
  display_name: string;
  activo: boolean;
  fuente: string | null;
  total: number;
  usadas: number;
  disponibles: number;
  periodo_fin: string | null;
  renovacion: string | null;
  notas: string | null;
}

type Filter = "all" | "enabled" | "disabled";

function fecha(valor?: string | null): string {
  if (!valor) return "—";
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("es-AR");
}

function etiquetaFuente(fuente: string | null, activo: boolean): string {
  if (!activo) return "Sin acceso";
  if (fuente === "suscripcion") return "Pago (suscripción)";
  if (fuente === "legacy") return "Legacy de prueba";
  return "Manual (admin)";
}

export default function AdminIARutinasPage() {
  const [coaches, setCoaches] = useState<CoachRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [updating, setUpdating] = useState<string | null>(null);
  const { toast, ToastUI } = useConfirmToast();

  const load = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();
      const r = await fetch(`/api/admin/ia-rutinas?ts=${Date.now()}`, { cache: "no-store", headers });
      const data = await r.json();
      if (!r.ok || data.error) {
        setError(data.error ?? "No se pudo cargar el panel.");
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

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

  const toggle = async (c: CoachRow) => {
    setUpdating(c.id);
    try {
      const headers = await getAuthHeaders();
      const r = await fetch("/api/admin/ia-rutinas", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ coachId: c.id, enabled: !c.activo, dias: 30 }),
      });
      const data = await r.json();
      if (!r.ok || data.error) {
        toast(data.error ?? "Error al cambiar el acceso", "error");
        return;
      }
      if (data.coach) {
        setCoaches((prev) => prev.map((p) => (p.id === c.id ? data.coach : p)));
      }
      toast(c.activo ? `Viking IA desactivado para ${c.display_name}` : `Viking IA activado para ${c.display_name}`);
    } catch {
      toast("Error al cambiar el acceso", "error");
    } finally {
      setUpdating(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return coaches.filter((c) => {
      if (filter === "enabled" && !c.activo) return false;
      if (filter === "disabled" && c.activo) return false;
      if (q && !c.email.toLowerCase().includes(q) && !c.display_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [coaches, filter, search]);

  const enabledCount = coaches.filter((c) => c.activo).length;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold text-white">Viking IA — Rutinas</h1>
        <p className="text-sm text-white/40 mt-0.5">
          Activá o desactivá el adicional de generación de rutinas con IA por coach. Cada período incluye 20 generaciones
          exitosas; los pagos confirmados renuevan el período automáticamente.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex gap-2 border-b border-white/[0.06] pb-2 sm:border-b-0 sm:pb-0">
          {(["all", "enabled", "disabled"] as Filter[]).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                filter === f ? "bg-accent/10 text-accent border border-accent/20" : "text-white/40 hover:text-white/60"
              }`}>
              {f === "all" ? "Todos" : f === "enabled" ? `Activos (${enabledCount})` : "Inactivos"}
            </button>
          ))}
        </div>
        <input
          type="text"
          placeholder="Buscar por nombre o email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input w-full sm:max-w-xs sm:ml-auto"
        />
      </div>

      {error && (
        <div className="card bg-red-500/10 border border-red-500/20 p-3 text-sm text-red-400">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card text-center py-12 text-white/40 text-sm">No se encontraron coaches</div>
      ) : (
        <div className="space-y-2">
          {filtered.map((c) => {
            const pct = c.total > 0 ? Math.min(Math.round((c.usadas / c.total) * 100), 100) : 0;
            return (
              <div key={c.id} className="card flex flex-col md:flex-row md:items-center gap-3 p-4">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-accent/20 flex items-center justify-center text-sm font-medium text-accent flex-shrink-0">
                    {c.display_name?.[0]?.toUpperCase() ?? "?"}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{c.display_name}</p>
                    <p className="text-xs text-white/40 truncate">{c.email}</p>
                  </div>
                </div>

                <div className="w-full md:w-56 flex-shrink-0">
                  <div className="flex items-center justify-between text-[11px] text-white/50">
                    <span>{c.usadas} / {c.total} usadas</span>
                    <span>Renueva {fecha(c.renovacion)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 100 ? "bg-red-400" : "bg-accent"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    c.activo ? "bg-accent/20 text-accent" : "bg-white/[0.06] text-white/40"
                  }`}>
                    {etiquetaFuente(c.fuente, c.activo)}
                  </span>
                  <button
                    onClick={() => toggle(c)}
                    disabled={updating === c.id}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full transition-all ${
                      c.activo
                        ? "bg-red-500/10 text-red-400 hover:bg-red-500/20"
                        : "bg-green-500/10 text-green-400 hover:bg-green-500/20"
                    } ${updating === c.id ? "opacity-50" : ""}`}
                  >
                    {updating === c.id ? "..." : c.activo ? "Desactivar" : "Activar 30 días"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {ToastUI}
    </div>
  );
}
