"use client";
import { useCallback, useEffect, useRef, useState } from "react";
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

interface GymInfo {
  id: string;
  name: string;
  timezone: string;
  logo_url: string | null;
}

function canFullscreen(): boolean {
  return typeof document !== "undefined" && Boolean(
    document.documentElement.requestFullscreen || (document as any).webkitRequestFullscreen
  );
}

async function enterFullscreen(el: HTMLElement | null): Promise<void> {
  const target: any = el ?? document.documentElement;
  try {
    if (target.requestFullscreen) await target.requestFullscreen();
    else if (target.webkitRequestFullscreen) target.webkitRequestFullscreen();
  } catch {
    /* Fullscreen API no disponible o denegada: se continúa sin pantalla completa. */
  }
}

async function exitFullscreen(): Promise<void> {
  const d: any = document;
  try {
    if (d.exitFullscreen) await d.exitFullscreen();
    else if (d.webkitExitFullscreen) d.webkitExitFullscreen();
  } catch {
    /* ignore */
  }
}

export default function GymPage() {
  const usuario = useAppStore((s) => s.usuarioActual);
  const refreshGymEnabled = useAppStore((s) => s.refreshGymEnabled);
  const [tab, setTab] = useState<Tab>("ingreso");
  const [gym, setGym] = useState<GymInfo | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [due, setDue] = useState<DueData | null>(null);
  const [entries, setEntries] = useState<EntriesData>({ entries: [], stats: { total_attempts: 0, allowed_count: 0, denied_count: 0, unique_members: 0 } });
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reception, setReception] = useState(false);
  const receptionRef = useRef<HTMLDivElement>(null);

  const reloadEntries = useCallback(async (params?: URLSearchParams) => {
    const qs = params?.toString() ? `?${params.toString()}` : "";
    const data = await gymFetch<EntriesData>(`/api/gym/entries${qs}`);
    setEntries(data);
  }, []);

  const reloadAll = useCallback(async () => {
    const [ctx, mem, pay, dueData, ent] = await Promise.all([
      gymFetch<{ gym: GymInfo }>("/api/gym/context"),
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
    // `reloadAll` es estable; no se re-ejecuta al recuperar el foco.
  }, [usuario?.id, usuario?.rol, usuario?.gymEnabled, reloadAll]);

  // Sincroniza el estado de recepción con el Fullscreen API.
  useEffect(() => {
    if (!reception) return;
    if (canFullscreen()) enterFullscreen(receptionRef.current);

    const onFsChange = () => {
      const d: any = document;
      const active = Boolean(d.fullscreenElement || d.webkitFullscreenElement);
      if (!active) setReception(false);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, [reception]);

  const toggleReception = useCallback(async () => {
    if (reception) {
      await exitFullscreen();
      setReception(false);
    } else {
      setReception(true);
    }
  }, [reception]);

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

  // Modo recepción: overlay de pantalla completa que cubre todo (menú incluido).
  if (reception) {
    return (
      <div
        ref={receptionRef}
        className="fixed inset-0 z-[9999] bg-bg-primary flex items-center justify-center p-4 md:p-8 overflow-auto"
      >
        <div className="w-full max-w-3xl mx-auto">
          <GymEntryControl
            gym={gym}
            reception
            onToggleReception={toggleReception}
            onRegistered={() => { reloadAll().catch(() => {}); }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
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
          {tab === "ingreso" && (
            <GymEntryControl
              gym={gym}
              reception={false}
              onToggleReception={toggleReception}
              onRegistered={() => { reloadAll().catch(() => {}); }}
            />
          )}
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
