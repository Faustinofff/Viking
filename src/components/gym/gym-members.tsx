"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { etiquetaEstadoCuota, claseEstadoCuota, formatFechaCorta, formatFechaHora, formatMonto } from "@/lib/gym";
import { useGymUiStore } from "@/lib/gym-ui-store";
import { gymFetch } from "./gym-api";

export interface MemberRow {
  id: string;
  student_id: string;
  nombre: string;
  email: string;
  dni: string | null;
  joined_at: string;
  notes: string;
  last_paid_on: string | null;
  last_amount: number | string | null;
  due_date: string | null;
  quota_status: string;
  days_remaining: number | null;
  can_enter: boolean;
  last_entry_at: string | null;
  total_payments: number;
}

export default function GymMembers({
  members,
  onReload,
}: {
  members: MemberRow[];
  onReload: () => Promise<void>;
}) {
  const search = useGymUiStore((s) => s.membersSearch);
  const setSearch = useGymUiStore((s) => s.setMembersSearch);
  const filtro = useGymUiStore((s) => s.membersFiltro);
  const setFiltro = useGymUiStore((s) => s.setMembersFiltro);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState({ notes: "", joined_at: "", dni: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const selected = useMemo(
    () => members.find((m) => m.id === selectedId) ?? null,
    [members, selectedId]
  );

  const openFicha = (m: MemberRow) => {
    setSelectedId(m.id);
    setForm({ notes: m.notes ?? "", joined_at: m.joined_at ?? "", dni: m.dni ?? "" });
    setError(null);
    setOk(false);
  };

  useEffect(() => {
    if (selected) {
      setForm({ notes: selected.notes ?? "", joined_at: selected.joined_at ?? "", dni: selected.dni ?? "" });
    }
  }, [selected?.id, selected?.notes, selected?.joined_at, selected?.dni]);

  const guardar = async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    setOk(false);
    try {
      await gymFetch(`/api/gym/members/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          notes: form.notes,
          joined_at: form.joined_at,
          ...(form.dni.trim() ? { dni: form.dni.trim() } : {}),
        }),
      });
      await onReload();
      setOk(true);
    } catch (e: any) {
      setError(e?.message ?? "No se pudo guardar la ficha");
    } finally {
      setSaving(false);
    }
  };

  const rows = members.filter((m) => {
    if (filtro !== "todos" && m.quota_status !== filtro) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      m.nombre.toLowerCase().includes(q) ||
      (m.dni ?? "").includes(q) ||
      (m.email ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-3 md:items-center">
        <input
          type="text"
          placeholder="Buscar por nombre, DNI o email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input flex-1"
        />
        <select
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          aria-label="Filtrar por estado de cuota"
          className="input md:w-56"
        >
          <option value="todos">Todos los estados</option>
          <option value="vigente">Vigente</option>
          <option value="proxima_a_vencer">Próxima a vencer</option>
          <option value="vence_hoy">Vence hoy</option>
          <option value="vencida">Vencida</option>
          <option value="sin_pago">Sin pago vigente</option>
        </select>
      </div>

      {rows.length === 0 ? (
        <div className="card text-center py-10 text-sm text-white/40">
          {members.length === 0 ? "Todavía no hay socios vinculados a este gimnasio." : "No hay socios que coincidan con el filtro."}
        </div>
      ) : (
        <div className="space-y-2">
          {rows.map((m) => (
            <button
              key={m.id}
              onClick={() => openFicha(m)}
              className="card w-full text-left p-4 hover:border-accent/30 transition-all"
            >
              <div className="flex flex-col md:flex-row md:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white">{m.nombre}</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${claseEstadoCuota(m.quota_status)}`}>
                      {etiquetaEstadoCuota(m.quota_status)}
                    </span>
                  </div>
                  <p className="text-xs text-white/40 mt-1">
                    DNI {m.dni ?? "Sin registrar"} · Ingreso {formatFechaCorta(m.joined_at)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
                  <div>
                    <span className="block text-white/30">Último pago</span>
                    <span className="text-white/80">
                      {formatFechaCorta(m.last_paid_on)} · {formatMonto(m.last_amount)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-white/30">Vencimiento</span>
                    <span className="text-white/80">{formatFechaCorta(m.due_date)}</span>
                  </div>
                  <div>
                    <span className="block text-white/30">Último ingreso</span>
                    <span className="text-white/80">{formatFechaHora(m.last_entry_at)}</span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="card w-full max-w-lg p-6 space-y-4 my-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white">{selected.nombre}</h2>
                <p className="text-xs text-white/40">{selected.email}</p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Cerrar ficha"
                className="text-white/40 hover:text-white text-xl leading-none"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                <span className="block text-white/35">Estado de cuota</span>
                <span className={`inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${claseEstadoCuota(selected.quota_status)}`}>
                  {etiquetaEstadoCuota(selected.quota_status)}
                </span>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                <span className="block text-white/35">Vencimiento</span>
                <span className="text-sm text-white font-medium block mt-1">{formatFechaCorta(selected.due_date)}</span>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                <span className="block text-white/35">Último pago / importe</span>
                <span className="text-sm text-white font-medium block mt-1">
                  {formatFechaCorta(selected.last_paid_on)} · {formatMonto(selected.last_amount)}
                </span>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                <span className="block text-white/35">Último ingreso permitido</span>
                <span className="text-sm text-white font-medium block mt-1">{formatFechaHora(selected.last_entry_at)}</span>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <label className="label block mb-1.5">DNI (7 u 8 dígitos, sin puntos)</label>
                <input
                  className="input font-mono"
                  inputMode="numeric"
                  maxLength={8}
                  value={form.dni}
                  onChange={(e) => setForm({ ...form, dni: e.target.value })}
                  placeholder="Sin DNI registrado"
                />
              </div>
              <div>
                <label className="label block mb-1.5">Fecha de ingreso al gimnasio</label>
                <input
                  type="date"
                  className="input"
                  value={form.joined_at}
                  onChange={(e) => setForm({ ...form, joined_at: e.target.value })}
                />
              </div>
              <div>
                <label className="label block mb-1.5">Notas libres</label>
                <textarea
                  className="input min-h-[90px] resize-y"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Condiciones, acuerdos o datos varios (texto libre)"
                />
              </div>
            </div>

            {error && <p className="text-xs text-red-400">{error}</p>}
            {ok && <p className="text-xs text-green-400">Ficha actualizada. El historial de pagos e ingresos no se modificó.</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button className="btn-secondary" onClick={() => setSelectedId(null)}>Cerrar</button>
              <button className="btn-primary" disabled={saving} onClick={guardar}>
                {saving ? "Guardando..." : "Guardar ficha"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
