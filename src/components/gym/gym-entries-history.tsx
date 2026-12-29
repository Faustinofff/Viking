"use client";
import { useState } from "react";
import { etiquetaEstadoCuota, claseEstadoCuota, formatFechaCorta, formatFechaHora } from "@/lib/gym";
import { gymFetch } from "./gym-api";
import type { MemberRow } from "./gym-members";

export interface EntryAttemptRow {
  id: string;
  gym_id: string;
  member_id: string | null;
  processed_by: string | null;
  attempted_at: string;
  method: "dni";
  result: "allowed" | "denied";
  reason: string;
  quota_status: string;
  days_remaining: number | null;
  due_date: string | null;
  member_name: string | null;
  admin_name: string | null;
}

export interface EntriesData {
  entries: EntryAttemptRow[];
  stats: {
    total_attempts: number;
    allowed_count: number;
    denied_count: number;
    unique_members: number;
  };
}

export default function GymEntriesHistory({
  data,
  members,
  onReload,
}: {
  data: EntriesData;
  members: MemberRow[];
  onReload: (params?: URLSearchParams) => Promise<void>;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [memberId, setMemberId] = useState("");
  const [result, setResult] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const aplicar = async (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (memberId) params.set("member_id", memberId);
    if (result) params.set("result", result);
    setLoading(true);
    setError(null);
    try {
      await onReload(params);
    } catch (err: any) {
      setError(err?.message ?? "No se pudo cargar el historial");
    } finally {
      setLoading(false);
    }
  };

  const limpiar = async () => {
    setFrom("");
    setTo("");
    setMemberId("");
    setResult("");
    setLoading(true);
    try { await onReload(new URLSearchParams()); }
    catch (err: any) { setError(err?.message ?? "No se pudo cargar el historial"); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4">
          <p className="text-2xl font-bold text-white">{data.stats.allowed_count}</p>
          <p className="text-xs text-white/40 mt-0.5">Ingresos permitidos</p>
        </div>
        <div className="card p-4">
          <p className="text-2xl font-bold text-blue-400">{data.stats.unique_members}</p>
          <p className="text-xs text-white/40 mt-0.5">Socios únicos que ingresaron</p>
        </div>
        <div className="card p-4">
          <p className="text-2xl font-bold text-red-400">{data.stats.denied_count}</p>
          <p className="text-xs text-white/40 mt-0.5">Ingresos denegados</p>
        </div>
        <div className="card p-4">
          <p className="text-2xl font-bold text-white/70">{data.stats.total_attempts}</p>
          <p className="text-xs text-white/40 mt-0.5">Total de intentos</p>
        </div>
      </div>

      <form onSubmit={aplicar} className="card p-5">
        <h2 className="text-base font-bold text-white mb-3">Filtros</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="label block mb-1.5">Desde</label>
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label className="label block mb-1.5">Hasta</label>
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div>
            <label className="label block mb-1.5">Socio</label>
            <select className="input" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">Todos</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.nombre}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label block mb-1.5">Resultado</label>
            <select className="input" value={result} onChange={(e) => setResult(e.target.value)}>
              <option value="">Todos</option>
              <option value="allowed">Permitido</option>
              <option value="denied">Denegado</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button type="submit" disabled={loading} className="btn-primary flex-1 !py-2.5">
              {loading ? "..." : "Filtrar"}
            </button>
            <button type="button" onClick={limpiar} className="btn-secondary !py-2.5">Limpiar</button>
          </div>
        </div>
        {error && <p className="text-xs text-red-400 mt-3">{error}</p>}
      </form>

      <div className="card p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-bold text-white">Historial inmutable de intentos</h2>
          <span className="text-xs text-white/35">Sin DNI · máximo 500 registros por consulta</span>
        </div>
        {data.entries.length === 0 ? (
          <p className="text-sm text-white/40 py-6 text-center">No hay intentos para los filtros seleccionados.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-white/35 border-b border-white/[0.06]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Fecha y hora</th>
                  <th className="py-2.5 pr-4 font-medium">Socio</th>
                  <th className="py-2.5 pr-4 font-medium">Resultado</th>
                  <th className="py-2.5 pr-4 font-medium">Motivo</th>
                  <th className="py-2.5 pr-4 font-medium">Estado de cuota</th>
                  <th className="py-2.5 pr-4 font-medium">Vencimiento</th>
                  <th className="py-2.5 font-medium">Registrado por</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {data.entries.map((e) => (
                  <tr key={e.id} className="text-white/70">
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatFechaHora(e.attempted_at)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-white">{e.member_name ?? "No identificado"}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        e.result === "allowed"
                          ? "bg-green-500/10 text-green-400 border-green-500/20"
                          : "bg-red-500/10 text-red-400 border-red-500/20"
                      }`}>
                        {e.result === "allowed" ? "Permitido" : "Denegado"}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">{e.reason}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${claseEstadoCuota(e.quota_status)}`}>
                        {etiquetaEstadoCuota(e.quota_status)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatFechaCorta(e.due_date)}</td>
                    <td className="py-2.5 whitespace-nowrap text-white/45">{e.admin_name ?? "—"}</td>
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
