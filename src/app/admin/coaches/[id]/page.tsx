"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { CoachDetail, AdminCoach } from "@/lib/admin-types";
import { Spinner, ErrorState, Badge, Avatar, EmptyState, StatCard, SectionCard, TimeAgo, formatDate, useToast } from "../../_components/ui";
import { ActivityFeed } from "../../_components/activity";
import { PremiumManager } from "../../_components/premium-manager";
import { getAuthHeaders } from "@/lib/admin-client";

type Tab = "resumen" | "alumnos" | "actividad";

function normalizarWhatsAppPhone(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (!digits.startsWith("54")) {
    // Números argentinos locales: 10 u 11 dígitos (ej. 11 1234 5678)
    if (digits.length >= 10 && digits.length <= 11) digits = `549${digits}`;
    else digits = `54${digits}`;
  } else if (digits.startsWith("54") && !digits.startsWith("549") && digits.length === 12) {
    // 54 + 10 dígitos sin el 9 móvil
    digits = `549${digits.slice(2)}`;
  }
  return digits.length >= 8 ? digits : null;
}

function WhatsAppIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.52 3.48A11.94 11.94 0 0012.02 0C5.4 0 .02 5.37.02 12c0 2.12.55 4.19 1.6 6.02L0 24l6.14-1.6A11.95 11.95 0 0012.01 24h.01c6.62 0 12-5.38 12-12 0-3.2-1.25-6.21-3.5-8.52zM12.02 21.8h-.01a9.9 9.9 0 01-5.04-1.38l-.36-.21-3.64.95.97-3.55-.24-.37A9.86 9.86 0 012.16 12c0-5.44 4.43-9.86 9.87-9.86 2.63 0 5.11 1.03 6.97 2.9A9.8 9.8 0 0121.86 12c0 5.44-4.42 9.8-9.84 9.8zm5.41-7.39c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49 0 1.47 1.07 2.89 1.22 3.09.15.2 2.1 3.2 5.08 4.49.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35z" />
    </svg>
  );
}

export default function CoachDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [data, setData] = useState<CoachDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [tab, setTab] = useState<Tab>("resumen");
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [iaRow, setIaRow] = useState<{ activo: boolean; usadas: number; total: number; disponibles: number; periodo_fin: string | null; fuente: string | null } | null>(null);
  const [iaLoading, setIaLoading] = useState(false);
  const [iaUpdating, setIaUpdating] = useState(false);

  const load = useCallback(async (silent = false): Promise<AdminCoach | null> => {
    if (!silent) setLoading(true);
    try {
      const r = await fetch(`/api/admin/coaches/${id}`);
      const d = await r.json();
      if (r.status === 404) {
        setNotFound(true);
        return null;
      } else if (d.error) {
        setError(d.error);
        return null;
      } else {
        setData(d);
        setError(null);
        return d.coach;
      }
    } catch (e: any) {
      setError(e?.message ?? "Error de conexión");
      return null;
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const loadIa = useCallback(async () => {
    setIaLoading(true);
    try {
      const headers = await getAuthHeaders();
      const r = await fetch(`/api/admin/ia-rutinas?coachId=${encodeURIComponent(id)}&ts=${Date.now()}`, { cache: "no-store", headers });
      const d = await r.json();
      if (r.ok && !d.error) {
        const row = (d.coaches ?? []).find((x: any) => x.id === id) ?? d.coach ?? null;
        setIaRow(row);
      }
    } catch {}
    setIaLoading(false);
  }, [id]);

  useEffect(() => {
    loadIa();
  }, [loadIa]);

  const toggleIa = async () => {
    if (!iaRow) {
      // Si no hay fila aún, intentar activar igual
      setIaUpdating(true);
      try {
        const headers = await getAuthHeaders();
        const r = await fetch("/api/admin/ia-rutinas", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify({ coachId: id, enabled: true, dias: 30 }),
        });
        const d = await r.json();
        if (!r.ok || d.error) toast(d.error ?? "Error al cambiar el acceso", "error");
        else { if (d.coach) setIaRow(d.coach); toast("Viking IA activado por 30 días"); }
      } catch { toast("Error al cambiar el acceso", "error"); }
      setIaUpdating(false);
      return;
    }
    setIaUpdating(true);
    try {
      const headers = await getAuthHeaders();
      const r = await fetch("/api/admin/ia-rutinas", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ coachId: id, enabled: !iaRow.activo, dias: 30 }),
      });
      const d = await r.json();
      if (!r.ok || d.error) {
        toast(d.error ?? "Error al cambiar el acceso", "error");
      } else {
        if (d.coach) setIaRow(d.coach);
        toast(iaRow.activo ? "Viking IA desactivado" : "Viking IA activado por 30 días");
      }
    } catch {
      toast("Error al cambiar el acceso", "error");
    }
    setIaUpdating(false);
  };

  if (loading) return <Spinner className="min-h-[60vh]" />;
  if (notFound) return <div className="p-4 md:p-6 max-w-7xl mx-auto"><ErrorState message="Coach no encontrado" /></div>;
  if (error) return <div className="p-4 md:p-6 max-w-7xl mx-auto"><ErrorState message={error} /></div>;
  if (!data) return <Spinner className="min-h-[60vh]" />;

  const c = data.coach;
  const statusTone = c.status === "active" ? "green" : c.status === "no_recent" ? "yellow" : "gray";
  const statusLabel = c.status === "active" ? "Activo" : c.status === "no_recent" ? "Baja" : "Inactivo";

  const onSaved = (freshCoach: AdminCoach) => {
    setData((prev) => prev ? { ...prev, coach: freshCoach } : prev);
  };

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/coaches" className="w-8 h-8 rounded-xl flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-all">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </Link>
        <Avatar name={c.name} size={44} />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold text-white truncate">{c.name}</h1>
            <Badge tone={statusTone}>{statusLabel}</Badge>
            {c.isFreeCoach && <Badge tone="purple">Gratuito</Badge>}
            {c.isPremiumActive && !c.isFreeCoach && <Badge tone="yellow">
              Premium · {c.premiumDaysLeft !== null && c.premiumDaysLeft >= 0 ? `${c.premiumDaysLeft}d restantes` : "Activo"}
            </Badge>}
            {!c.isFreeCoach && !c.isPremiumActive && c.premium && <Badge tone="red">Premium vencido</Badge>}
            {!c.isFreeCoach && !c.premium && <Badge tone="gray">Sin premium</Badge>}
          </div>
          <p className="text-xs text-white/40 truncate">{c.email}</p>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          {normalizarWhatsAppPhone(c.phone) && (
            <a
              href={`https://wa.me/${normalizarWhatsAppPhone(c.phone)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary !py-2 !px-3 text-xs inline-flex items-center gap-1.5"
            >
              <WhatsAppIcon />
              WhatsApp
            </a>
          )}
          <Link href="/admin/activity" className="btn-secondary !py-2 !px-3 text-xs">
            Actividad completa →
          </Link>
          <button onClick={() => setPremiumOpen(true)} className="btn-primary !py-2 !px-3 text-xs">
            Gestionar Premium
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <StatCard label="Alumnos" value={c.studentCount} sub="Vinculados" tone="accent" />
        <StatCard label="Activos" value={c.activeStudentCount} tone="green" />
        <StatCard label="Inactivos" value={c.inactiveStudentCount} sub="Alumnos sin uso" tone="red" />
        <StatCard label="Actividad 30d" value={c.activity30d} sub="Acciones" tone="blue" />
        <StatCard label="Acciones Hoy" value={c.activityToday} tone="cyan" />
        <StatCard label="Último Login" value={c.lastLoginAt ? <TimeAgo date={c.lastLoginAt} /> : "Nunca"} sub={c.lastLoginAt ? formatDate(c.lastLoginAt) : undefined} tone="yellow" />
        <StatCard label="Registrado" value={formatDate(c.createdAt)} tone="gray" />
        <StatCard
          label="Premium"
          value={
            c.isFreeCoach ? "Gratuito" :
            c.isPremiumActive ? (c.premiumDaysLeft !== null && c.premiumDaysLeft >= 0 ? `${c.premiumDaysLeft}d` : "Activo") :
            c.premium ? "Vencido" : "Sin"
          }
          sub={c.premiumExpiresAt ? `Hasta ${formatDate(c.premiumExpiresAt)}` : undefined}
          tone={
            c.isFreeCoach ? "purple" :
            c.isPremiumActive ? (c.premiumDaysLeft !== null && c.premiumDaysLeft <= 7 ? "orange" : "yellow") :
            c.premium ? "red" : "gray"
          }
          onClick={() => !c.isFreeCoach && setPremiumOpen(true)}
        />
      </div>

      <div className="flex gap-1 bg-white/[0.04] border border-white/[0.06] rounded-2xl p-1 w-fit max-w-full overflow-x-auto">
        {(["resumen", "alumnos", "actividad"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all ${
              tab === t ? "bg-accent/15 text-accent" : "text-white/50 hover:text-white/80"
            }`}
          >
            {t === "resumen" ? "Resumen" : t === "alumnos" ? `Alumnos (${data.studentCount})` : `Actividad (${data.events.length})`}
          </button>
        ))}
      </div>

      {tab === "resumen" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard title="Detalle Premium" subtitle={c.isFreeCoach ? "Coach gratuito — no requiere suscripción" : "Estado de suscripción del coach"}>
            {c.premium ? (
              <div className="space-y-2 text-sm">
                <Row label="Plan" value={c.premium.planName || c.premium.planId || "—"} />
                <Row label="Duración" value={`${c.premium.planDurationDays} días`} />
                <Row label="Precio" value={c.premium.planPrice ? `$${c.premium.planPrice}` : "—"} />
                <Row label="Vencimiento" value={formatDate(c.premium.premiumExpiresAt)} />
                <Row label="Días restantes" value={c.premiumDaysLeft !== null && c.premiumDaysLeft >= 0 ? `${c.premiumDaysLeft} días` : "Vencido"} highlight={c.premiumDaysLeft !== null && c.premiumDaysLeft <= 7} />
                <Row label="Pago" value={c.premium.paymentStatus} />
                <Row label="Fecha de pago" value={formatDate(c.premium.paymentDate)} />
                {c.isFreeCoach && <p className="text-xs text-purple-400 pt-1">Este coach usa Viking gratis (gratuito).</p>}
                <div className="pt-2">
                  <button onClick={() => setPremiumOpen(true)} className="btn-primary text-xs !py-2">
                    {c.isPremiumActive ? "Editar / Desactivar" : "Activar Premium"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <EmptyState title="Sin Premium" sub="Este coach no tiene una suscripción activa" />
                <button onClick={() => setPremiumOpen(true)} className="btn-primary text-xs !py-2 w-full">
                  Activar Premium
                </button>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Resumen del coach">
            <div className="space-y-2 text-sm">
              <Row label="Rutinas asignadas" value={`${c.activityCount} acciones totales`} />
              <Row label="Última acción" value={c.lastAction ? c.lastAction.message : "Sin acciones registradas"} />
              {c.lastAction && <Row label="Cuándo" value={c.lastAction.ts ? <TimeAgo date={c.lastAction.ts} /> : "—"} />}
              <Row label="Relación" value={`${c.studentCount} alumno${c.studentCount === 1 ? "" : "s"}`} />
              <Row label="Teléfono" value={c.phone || "—"} />
              <Row label="Perfil creado" value={formatDate(c.createdAt)} />
              <div className="pt-2 flex gap-2 flex-wrap">
                <Link href="/admin/activity" className="btn-secondary text-xs !py-2">Ver actividad completa</Link>
                <button onClick={() => setPremiumOpen(true)} className="btn-primary text-xs !py-2">Gestionar Premium</button>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Viking IA — Rutinas" subtitle="Habilitá o desactivá la generación de rutinas con IA para este coach.">
            {iaLoading ? (
              <div className="flex items-center gap-2 text-sm text-white/40 py-2">
                <div className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full animate-spin" />
                Cargando estado...
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-white/50">Estado</span>
                  <Badge tone={iaRow?.activo ? "green" : "gray"}>{iaRow?.activo ? "Activo" : "Inactivo"}</Badge>
                </div>
                <Row label="Fuente" value={iaRow?.activo ? (iaRow.fuente === "suscripcion" ? "Pago (suscripción)" : iaRow.fuente === "legacy" ? "Legacy de prueba" : "Manual (admin)") : "Sin acceso"} />
                <Row label="Uso del período" value={iaRow ? `${iaRow.usadas} / ${iaRow.total} usadas` : "—"} />
                <Row label="Disponibles" value={iaRow ? `${iaRow.disponibles}` : "—"} />
                <Row label="Renueva / vence" value={iaRow?.periodo_fin ? formatDate(iaRow.periodo_fin) : "—"} />
                <div className="pt-2 flex gap-2 flex-wrap">
                  <button
                    onClick={toggleIa}
                    disabled={iaUpdating}
                    className={`text-xs !py-2 px-3 rounded-xl font-semibold transition-all disabled:opacity-50 ${
                      iaRow?.activo
                        ? "bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20"
                        : "bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/20"
                    }`}
                  >
                    {iaUpdating ? "..." : iaRow?.activo ? "Desactivar Viking IA" : "Activar Viking IA (30 días)"}
                  </button>
                  <Link href="/admin/ia-rutinas" className="btn-secondary text-xs !py-2">
                    Ver panel IA
                  </Link>
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {tab === "alumnos" && (
        <SectionCard title={`Alumnos de ${c.name}`} subtitle={`${data.activeStudents} activos · ${data.inactiveStudents} inactivos`}>
          {data.students.length === 0 ? (
            <EmptyState title="Sin alumnos" sub="Este coach todavía no tiene alumnos vinculados" />
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {data.students.map((s) => (
                <Link key={s.id} href={`/admin/students/${s.id}`} className="flex items-center gap-3 py-2.5 hover:bg-white/[0.03] px-2 rounded-xl transition-all">
                  <Avatar name={s.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{s.name}</p>
                    <p className="text-xs text-white/40 truncate">{s.email}</p>
                  </div>
                  {s.currentRoutine ? (
                    <Badge tone="green">{s.currentRoutine.name}</Badge>
                  ) : (
                    <Badge tone="gray">Sin rutina</Badge>
                  )}
                  <span className={`w-2 h-2 rounded-full ${s.status === "active" ? "bg-green-400" : s.status === "no_recent" ? "bg-yellow-400" : "bg-white/15"}`} />
                  <span className="text-[11px] text-white/30 w-20 text-right hidden md:inline">
                    {s.lastActivityAt ? <TimeAgo date={s.lastActivityAt} /> : "Nunca"}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {tab === "actividad" && (
        <SectionCard title="Actividad del coach">
          <ActivityFeed events={data.events} emptyText="Sin actividad registrada" />
        </SectionCard>
      )}

      {premiumOpen && <PremiumManager coach={c} onClose={() => setPremiumOpen(false)} onSaved={onSaved} />}
    </div>
  );
}

function Row({ label, value, highlight }: { label: string; value: React.ReactNode; highlight?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-white/40 text-xs flex-shrink-0">{label}</span>
      <span className={`text-sm text-right truncate ${highlight ? "text-orange-400 font-semibold" : "text-white/85"}`}>{value}</span>
    </div>
  );
}
