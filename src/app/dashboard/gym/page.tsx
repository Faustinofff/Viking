"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAppStore } from "@/lib/store";
import { gymFetch } from "@/components/gym/gym-api";
import GymEntryControl from "@/components/gym/gym-entry-control";
import GymMembers, { type MemberRow } from "@/components/gym/gym-members";
import GymPayments, { type PaymentRow } from "@/components/gym/gym-payments";
import GymDue, { type DueData } from "@/components/gym/gym-due";
import GymEntriesHistory, { type EntriesData } from "@/components/gym/gym-entries-history";

type Tab = "ingreso" | "socios" | "pagos" | "vencimientos" | "historial";

const TABS: { id: Tab; label: string }[] = [
  { id: "ingreso", label: "Control de ingreso" },
  { id: "socios", label: "Socios" },
  { id: "pagos", label: "Pagos" },
  { id: "vencimientos", label: "Vencimientos" },
  { id: "historial", label: "Historial de ingresos" },
];

export default function GymPage() {
  const usuario = useAppStore((s) => s.usuarioActual);
  const refreshGymEnabled = useAppStore((s) => s.refreshGymEnabled);
  const [tab, setTab] = useState<Tab>("ingreso");
  const [gym, setGym] = useState<{ id: string; name: string; timezone: string; logo_url: string | null } | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [due, setDue] = useState<DueData | null>(null);
  const [entries, setEntries] = useState<EntriesData>({ entries: [], stats: { total_attempts: 0, allowed_count: 0, denied_count: 0, unique_members: 0 } });
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reloadEntries = useCallback(async (params?: URLSearchParams) => {
    const qs = params?.toString() ? `?${params.toString()}` : "";
    const data = await gymFetch<EntriesData>(`/api/gym/entries${qs}`);
    setEntries(data);
  }, []);

  const reloadAll = useCallback(async () => {
    const [ctx, mem, pay, dueData, ent] = await Promise.all([
      gymFetch<{ gym: { id: string; name: string; timezone: string; logo_url: string | null } }>("/api/gym/context"),
      gymFetch<{ members: MemberRow[] }>("/api/gym/members"),
      gymFetch<{ payments: PaymentRow[] }>("/api/gym/payments"),
      gymFetch<DueData>("/api/gym/due"),
      gymFetch<EntriesData>("/api/gym/entries"),
    ]);
    setGym(ctx.gym);
    setMembers(mem.members ?? []);
    setPayments(pay.payments ?? []);
    setDue(dueData);
    setEntries(ent);
    setDenied(false);
    setError(null);
  }, []);

  useEffect(() => {
    if (usuario?.rol === "coach") refreshGymEnabled();
  }, [usuario?.id, usuario?.rol, refreshGymEnabled]);

  useEffect(() => {
    // Mientras la capacidad gym no esté resuelta (undefined) se mantiene en
    // "cargando"; recién cuando el backend/refresh confirma true se consulta el
    // módulo, y sólo un false firme muestra "Acceso denegado".
    if (!usuario || usuario.rol !== "coach" || usuario.gymEnabled === undefined) {
      setLoading(true);
      return;
    }
    if (usuario.gymEnabled !== true) {
      setLoading(false);
      return;
    }
    let activo = true;
    setLoading(true);
    reloadAll()
      .catch((e: any) => {
        if (!activo) return;
        if (String(e?.message ?? "").includes("No autorizado")) setDenied(true);
        else setError(e?.message ?? "No se pudo cargar el módulo Gimnasio");
      })
      .finally(() => { if (activo) setLoading(false); });
    return () => { activo = false; };
  }, [usuario?.id, usuario?.rol, usuario?.gymEnabled, reloadAll]);

  if (!usuario || usuario.rol !== "coach" || usuario.gymEnabled === undefined) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (usuario.gymEnabled !== true || denied) {
    return (
      <div className="p-6 max-w-lg mx-auto">
        <div className="card p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-white">Acceso denegado</h1>
          <p className="text-sm text-white/50 leading-relaxed">
            El módulo Gimnasio solo está disponible para coaches con la capacidad <span className="font-mono text-white/70">gym</span> habilitada.
          </p>
          <Link href="/dashboard" className="btn-primary inline-block">Volver al Dashboard</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-xl font-bold text-white">{gym?.name ?? "Gimnasio"}</h1>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-accent/10 text-accent border-accent/20">
            Módulo GYM
          </span>
        </div>
        <p className="text-xs text-white/40 mt-0.5">
          {gym ? `Zona horaria: ${gym.timezone}` : "Cargando contexto del gimnasio..."}
        </p>
      </div>

      <div className="flex gap-1.5 overflow-x-auto border-b border-white/[0.06] pb-2 hide-scrollbar">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`whitespace-nowrap px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all ${
              tab === t.id
                ? "bg-accent/10 text-accent border border-accent/20"
                : "text-white/45 hover:text-white/80 hover:bg-white/[0.04] border border-transparent"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="card p-4 border border-red-500/25 bg-red-500/10 text-sm text-red-400 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button className="text-xs underline shrink-0" onClick={() => reloadAll().catch((e) => setError(e?.message ?? "Error"))}>
            Reintentar
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {tab === "ingreso" && <GymEntryControl onRegistered={() => { reloadAll().catch(() => {}); }} />}
          {tab === "socios" && <GymMembers members={members} onReload={reloadAll} />}
          {tab === "pagos" && (
            <GymPayments
              members={members}
              payments={payments}
              timezone={gym?.timezone ?? "America/Argentina/Buenos_Aires"}
              onReload={reloadAll}
            />
          )}
          {tab === "vencimientos" && due && <GymDue data={due} onReload={reloadAll} />}
          {tab === "historial" && (
            <GymEntriesHistory data={entries} members={members} onReload={reloadEntries} />
          )}
        </>
      )}
    </div>
  );
}
