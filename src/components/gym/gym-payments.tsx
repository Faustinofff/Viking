"use client";
import { useState } from "react";
import { formatFechaCorta, formatMonto, gymToday } from "@/lib/gym";
import { useGymUiStore } from "@/lib/gym-ui-store";
import { gymFetch } from "./gym-api";
import type { MemberRow } from "./gym-members";

export interface PaymentRow {
  id: string;
  member_id: string;
  member_name: string;
  paid_on: string;
  amount: number | string;
  due_date: string;
  notes: string;
  confirmed: boolean;
  recorded_by: string | null;
  created_at: string;
}

export default function GymPayments({
  members,
  payments,
  timezone,
  onReload,
}: {
  members: MemberRow[];
  payments: PaymentRow[];
  timezone: string;
  onReload: () => Promise<void>;
}) {
  const hoy = gymToday(timezone);
  const [memberId, setMemberId] = useState("");
  const [paidOn, setPaidOn] = useState(hoy);
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(hoy);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const search = useGymUiStore((s) => s.paymentsSearch);
  const setSearch = useGymUiStore((s) => s.setPaymentsSearch);

  const q = search.trim().toLowerCase();
  const filteredMembers = q
    ? members.filter((m) =>
        (m.nombre ?? "").toLowerCase().includes(q) ||
        (m.dni ?? "").toLowerCase().includes(q)
      )
    : members;

  const registrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOk(false);
    if (!memberId) { setError("Seleccioná un socio."); return; }
    const monto = Number(amount.replace(",", "."));
    if (!Number.isFinite(monto) || monto <= 0) { setError("Ingresá un monto mayor a 0."); return; }
    if (dueDate < paidOn) { setError("El vencimiento no puede ser anterior a la fecha de pago."); return; }

    setSaving(true);
    try {
      await gymFetch("/api/gym/payments", {
        method: "POST",
        body: JSON.stringify({
          member_id: memberId,
          paid_on: paidOn,
          amount: monto,
          due_date: dueDate,
          notes: notes.trim(),
          confirmed: true,
        }),
      });
      setAmount("");
      setNotes("");
      setOk(true);
      await onReload();
    } catch (err: any) {
      setError(err?.message ?? "No se pudo registrar el pago");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h2 className="text-lg font-bold text-white">Registrar pago confirmado</h2>
        <p className="text-xs text-white/40 mt-1">
          Cada pago es un registro independiente e inmutable. El vencimiento se define manualmente por pago y habilita el ingreso hasta esa fecha inclusive.
        </p>
        <form onSubmit={registrar} className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-5">
          <div className="md:col-span-2">
            <label className="label block mb-1.5">Socio</label>
            <div className="relative">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar socio por nombre o apellido..."
                aria-label="Buscar socio por nombre o apellido"
                className="input pr-9"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white text-lg leading-none"
                >
                  ✕
                </button>
              )}
            </div>
            <select className="input mt-2" value={memberId} onChange={(e) => setMemberId(e.target.value)} required>
              <option value="">Seleccioná un socio...</option>
              {filteredMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.nombre} · DNI {m.dni ?? "sin registrar"}</option>
              ))}
            </select>
            {q && filteredMembers.length === 0 && (
              <p className="text-[11px] text-white/35 mt-1.5">No se encontraron socios que coincidan con la búsqueda.</p>
            )}
          </div>
          <div>
            <label className="label block mb-1.5">Fecha de pago</label>
            <input type="date" className="input" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
          </div>
          <div>
            <label className="label block mb-1.5">Monto abonado (ARS)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              placeholder="Ej: 25000"
              className="input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label block mb-1.5">Vencimiento manual</label>
            <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          </div>
          <div>
            <label className="label block mb-1.5">Notas (opcional)</label>
            <input
              type="text"
              className="input"
              placeholder="Efectivo, transferencia, etc."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
            />
          </div>
          <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <button type="submit" className="btn-primary sm:w-auto px-8" disabled={saving || members.length === 0}>
              {saving ? "Registrando..." : "Confirmar pago"}
            </button>
            <span className="text-[11px] text-white/35">Zona horaria del gimnasio: {timezone} · Hoy {formatFechaCorta(hoy)}</span>
          </div>
          {error && <p className="md:col-span-2 text-xs text-red-400">{error}</p>}
          {ok && <p className="md:col-span-2 text-xs text-green-400">Pago registrado y confirmado.</p>}
        </form>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-bold text-white">Historial de pagos</h2>
          <span className="text-xs text-white/35">{payments.length} registros · solo lectura</span>
        </div>
        {payments.length === 0 ? (
          <p className="text-sm text-white/40 py-6 text-center">Todavía no se registraron pagos.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-white/35 border-b border-white/[0.06]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Socio</th>
                  <th className="py-2.5 pr-4 font-medium">Pagado</th>
                  <th className="py-2.5 pr-4 font-medium">Importe</th>
                  <th className="py-2.5 pr-4 font-medium">Vencimiento</th>
                  <th className="py-2.5 font-medium">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {payments.map((p) => (
                  <tr key={p.id} className="text-white/75">
                    <td className="py-2.5 pr-4 whitespace-nowrap font-medium text-white">{p.member_name}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatFechaCorta(p.paid_on)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatMonto(p.amount)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatFechaCorta(p.due_date)}</td>
                    <td className="py-2.5 text-white/45">{p.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
