"use client";
import { useState } from "react";
import { etiquetaEstadoCuota, claseEstadoCuota, formatFechaCorta, formatMonto } from "@/lib/gym";
import { gymFetch } from "./gym-api";

export interface DueRow {
  member_id: string;
  student_id: string;
  nombre: string;
  notes: string;
  due_date: string | null;
  last_paid_on: string | null;
  last_amount: number | string | null;
  quota_status: string;
  days_remaining: number | null;
  can_enter: boolean;
  warned: boolean;
}

export interface DueData {
  today: string;
  timezone: string;
  groups: {
    proximas_a_vencer: DueRow[];
    vence_hoy: DueRow[];
    vencidas: DueRow[];
    sin_pago: DueRow[];
    vigentes: DueRow[];
  };
  counts: {
    socios: number;
    proximas_a_vencer: number;
    vence_hoy: number;
    vencidas: number;
    sin_pago: number;
  };
}

const GRUPOS: { key: keyof DueData["groups"]; titulo: string; descripcion: string }[] = [
  { key: "proximas_a_vencer", titulo: "Próximas a vencer", descripcion: "3 días o menos · aviso automático" },
  { key: "vence_hoy", titulo: "Vencen hoy", descripcion: "Último día con acceso" },
  { key: "vencidas", titulo: "Vencidas", descripcion: "Sin acceso hasta registrar un nuevo pago" },
  { key: "sin_pago", titulo: "Sin pago", descripcion: "Nunca registraron un pago confirmado" },
  { key: "vigentes", titulo: "Vigentes", descripcion: "Más de 3 días por delante" },
];

export default function GymDue({ data, onReload }: { data: DueData; onReload: () => Promise<void> }) {
  const [running, setRunning] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generar = async () => {
    setRunning(true);
    setError(null);
    setMensaje(null);
    try {
      const res = await gymFetch<{ generated: number }>("/api/gym/due", { method: "POST" });
      setMensaje(`Avisos generados en este ciclo: ${res.generated}.`);
      await onReload();
    } catch (e: any) {
      setError(e?.message ?? "No se pudieron generar los avisos");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">Vencimientos</h2>
            <p className="text-xs text-white/40 mt-1">
              Fecha actual del gimnasio: <span className="text-white/70">{formatFechaCorta(data.today)}</span> · {data.timezone} · sin días de gracia
            </p>
          </div>
          <button className="btn-primary sm:w-auto px-5" disabled={running} onClick={generar}>
            {running ? "Generando..." : "Generar avisos ahora"}
          </button>
        </div>
        <p className="text-[11px] text-white/35 mt-3 leading-relaxed">
          Los avisos automáticos se programan 3 días antes del vencimiento individual de cada socio mediante pg_cron (cada hora) y se escriben de forma idempotente en <span className="font-mono text-white/55">notifications</span>, visibles en el Inicio del socio. No se envían emails, SMS ni push. Si la cuota se renueva, el vencimiento cambia y no se repiten avisos obsoletos.
        </p>
        {mensaje && <p className="text-xs text-green-400 mt-3">{mensaje}</p>}
        {error && <p className="text-xs text-red-400 mt-3">{error}</p>}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Socios", value: data.counts.socios, color: "text-white" },
          { label: "Próx. a vencer", value: data.counts.proximas_a_vencer, color: "text-blue-400" },
          { label: "Vencen hoy", value: data.counts.vence_hoy, color: "text-yellow-400" },
          { label: "Vencidas", value: data.counts.vencidas + data.counts.sin_pago, color: "text-red-400" },
        ].map((c) => (
          <div key={c.label} className="card p-4">
            <p className={`text-2xl font-bold ${c.color}`}>{c.value}</p>
            <p className="text-xs text-white/40 mt-0.5">{c.label}</p>
          </div>
        ))}
      </div>

      {GRUPOS.map((g) => {
        const rows = data.groups[g.key];
        return (
          <div key={g.key} className="card p-5">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <h3 className="text-sm font-bold text-white">{g.titulo}</h3>
              <span className="text-xs text-white/35">{rows.length}</span>
            </div>
            <p className="text-[11px] text-white/35 mb-3">{g.descripcion}</p>
            {rows.length === 0 ? (
              <p className="text-xs text-white/25 py-2">Sin socios en este grupo</p>
            ) : (
              <div className="space-y-1.5">
                {rows.map((r) => (
                  <div key={r.member_id} className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl bg-white/[0.03] border border-white/[0.05] px-3 py-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-white">{r.nombre}</span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${claseEstadoCuota(r.quota_status)}`}>
                          {etiquetaEstadoCuota(r.quota_status)}
                        </span>
                        {r.warned && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-blue-500/10 text-blue-400 border-blue-500/20">
                            Aviso generado
                          </span>
                        )}
                      </div>
                      {r.notes && <p className="text-[11px] text-white/35 mt-0.5 truncate">{r.notes}</p>}
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/60">
                      <span>Vence: <span className="text-white/85">{formatFechaCorta(r.due_date)}</span></span>
                      <span>Último pago: <span className="text-white/85">{formatFechaCorta(r.last_paid_on)} · {formatMonto(r.last_amount)}</span></span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
