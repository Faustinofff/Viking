"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizarDni, formatFechaCorta } from "@/lib/gym";
import { gymFetch, randomKey } from "./gym-api";

interface EntryResult {
  allowed: boolean;
  result: "allowed" | "denied";
  reason: string;
  quota_status: string;
  days_remaining?: number | null;
  due_date?: string | null;
  member_name?: string | null;
  member_id?: string | null;
  duplicate?: boolean;
}

export default function GymEntryControl({ onRegistered }: { onRegistered?: () => void }) {
  const [dni, setDni] = useState("");
  const [result, setResult] = useState<EntryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = useCallback(async () => {
    if (inFlight.current) return;
    const raw = dni.trim();
    const limpio = normalizarDni(raw);
    if (!limpio || raw !== limpio) {
      setError("Ingresá un DNI válido de 7 u 8 dígitos, solo números.");
      setResult(null);
      inputRef.current?.focus();
      return;
    }

    inFlight.current = true;
    setLoading(true);
    setError(null);
    setResult(null);
    const key = randomKey();

    try {
      const data = await gymFetch<EntryResult>("/api/gym/entries", {
        method: "POST",
        body: JSON.stringify({ dni: limpio, idempotency_key: key }),
      });
      if (data?.duplicate) {
        setError("Este intento ya fue procesado. Ingresá el DNI nuevamente.");
      } else {
        setResult(data);
        onRegistered?.();
      }
    } catch (e: any) {
      setError(e?.message ?? "No se pudo registrar el ingreso.");
    } finally {
      inFlight.current = false;
      setLoading(false);
      setDni("");
      inputRef.current?.focus();
    }
  }, [dni, onRegistered]);

  const tone = !result
    ? null
    : !result.allowed
      ? "red"
      : result.quota_status === "proxima_a_vencer" || result.quota_status === "vence_hoy"
        ? "blue"
        : "green";

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="card p-5 md:p-7">
        <h2 className="text-lg font-bold text-white">Control de ingreso</h2>
        <p className="text-xs text-white/40 mt-1">
          Ingresá el DNI del socio y presioná Enter. El acceso se valida contra pagos confirmados y vencimiento individual.
        </p>

        <form
          className="mt-5 flex flex-col sm:flex-row gap-3"
          onSubmit={(e) => { e.preventDefault(); submit(); }}
        >
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={dni}
            onChange={(e) => { setDni(e.target.value); setError(null); }}
            placeholder="DNI (7 u 8 dígitos)"
            aria-label="DNI del socio"
            className="input text-2xl font-mono tracking-[0.2em] flex-1 py-4 text-center sm:text-left"
            maxLength={8}
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading}
            className="btn-primary py-4 px-8 text-base font-bold sm:min-w-[180px] disabled:opacity-60"
          >
            {loading ? "Verificando..." : "Registrar ingreso"}
          </button>
        </form>

        {error && (
          <div className="mt-4 rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}
      </div>

      {result && tone && (
        <div
          role="status"
          aria-live="assertive"
          className={`rounded-2xl border-2 p-7 md:p-10 text-center animate-fade-in ${
            tone === "green"
              ? "bg-green-500/10 border-green-500/40"
              : tone === "blue"
                ? "bg-blue-500/10 border-blue-500/40"
                : "bg-red-500/10 border-red-500/40"
          }`}
        >
          <div className={`text-5xl md:text-6xl font-black tracking-tight ${
            tone === "green" ? "text-green-400" : tone === "blue" ? "text-blue-400" : "text-red-400"
          }`}>
            {result.allowed ? "INGRESO PERMITIDO" : "INGRESO DENEGADO"}
          </div>
          {result.member_name && (
            <p className="text-xl font-semibold text-white mt-3">{result.member_name}</p>
          )}
          <p className={`text-lg md:text-xl font-medium mt-2 ${
            tone === "green" ? "text-green-300" : tone === "blue" ? "text-blue-300" : "text-red-300"
          }`}>
            {result.reason}
          </p>
          {result.due_date && (
            <p className="text-sm text-white/50 mt-2">
              Vencimiento: {formatFechaCorta(result.due_date)}
            </p>
          )}
        </div>
      )}

      <p className="text-[11px] text-white/30 text-center">
        Pantalla continua: queda lista para el próximo DNI sin recargar la página. Cada intento queda registrado de forma inmutable.
      </p>
    </div>
  );
}
