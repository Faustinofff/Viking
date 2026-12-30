"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizarDni } from "@/lib/gym";
import { useGymUiStore } from "@/lib/gym-ui-store";
import { gymFetch, randomKey } from "./gym-api";
import GymResult, { resultTone, type EntryResultData } from "./gym-result";

export interface GymContext {
  id: string;
  name: string;
  timezone: string;
  logo_url: string | null;
}

interface Props {
  gym: GymContext | null;
  reception: boolean;
  onToggleReception: () => void;
  onRegistered?: () => void;
}

const RESULT_VISIBLE_MS = 4000;

export default function GymEntryControl({ gym, reception, onToggleReception, onRegistered }: Props) {
  const dni = useGymUiStore((s) => s.dni);
  const setDni = useGymUiStore((s) => s.setDni);
  const result = useGymUiStore((s) => s.lastResult);
  const lastResultAt = useGymUiStore((s) => s.lastResultAt);
  const setResult = useGymUiStore((s) => s.setResult);
  const clearResult = useGymUiStore((s) => s.clearResult);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Monotónico para reiniciar la animación ante resultados consecutivos iguales.
  const resultSeq = useRef(0);

  const clearDismissTimer = useCallback(() => {
    if (dismissTimer.current) {
      clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
  }, []);

  // Limpia el temporizador al desmontar.
  useEffect(() => () => clearDismissTimer(), [clearDismissTimer]);

  const focusInput = useCallback(() => {
    // Sin perder el foco si el usuario está en el modo recepción o tecleando.
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    focusInput();
  }, [focusInput]);

  // Restaura el temporizador de auto-ocultado si al volver a la sección
  // quedaba un resultado visible dentro de la ventana de 4 segundos.
  useEffect(() => {
    if (!result || !lastResultAt) return;
    const remaining = RESULT_VISIBLE_MS - (Date.now() - lastResultAt);
    if (remaining <= 0) {
      clearResult();
      setDni("");
      return;
    }
    clearDismissTimer();
    dismissTimer.current = setTimeout(() => {
      clearResult();
      setDni("");
      focusInput();
    }, remaining);
    return () => clearDismissTimer();
  }, []); // solo al montar: restaura el estado previo una vez

  // Al salir del modo recepción, recuperar el foco.
  useEffect(() => {
    if (!reception) focusInput();
  }, [reception, focusInput]);

  const showResult = useCallback(
    (data: EntryResultData) => {
      resultSeq.current += 1;
      setResult(data);
      // Cada nuevo resultado reinicia el temporizador de auto-ocultado.
      clearDismissTimer();
      dismissTimer.current = setTimeout(() => {
        clearResult();
        dismissTimer.current = null;
        setDni("");
        focusInput();
      }, RESULT_VISIBLE_MS);
    },
    [clearDismissTimer, clearResult, setResult, setDni, focusInput]
  );

  const submit = useCallback(async () => {
    if (inFlight.current) return;
    const raw = dni.trim();
    const limpio = normalizarDni(raw);
    if (!limpio || raw !== limpio) {
      setError("Ingresá un DNI válido de 7 u 8 dígitos, solo números.");
      clearResult();
      focusInput();
      return;
    }

    inFlight.current = true;
    setLoading(true);
    setError(null);
    // No se borra el DNI hasta que el backend termina de procesarlo.
    const key = randomKey();

    try {
      const data = await gymFetch<EntryResultData>("/api/gym/entries", {
        method: "POST",
        body: JSON.stringify({ dni: limpio, idempotency_key: key }),
      });
      if (data?.duplicate) {
        setError("Este intento ya fue procesado. Ingresá el DNI nuevamente.");
        clearResult();
      } else {
        showResult(data);
        onRegistered?.();
      }
    } catch (e: any) {
      setError(e?.message ?? "No se pudo registrar el ingreso.");
      clearResult();
    } finally {
      inFlight.current = false;
      setLoading(false);
      setDni("");
      focusInput();
    }
  }, [dni, onRegistered, showResult, focusInput, clearResult, setDni]);

  const statusText = loading
    ? "Procesando ingreso…"
    : result
      ? (resultTone(result) === "red" ? "Acceso denegado" : "Acceso permitido")
      : "Sistema activo";

  return (
    <div className="w-full">
      {/* Cabecera: logo + nombre + indicador + pantalla completa */}
      <header className="flex items-center gap-4 md:gap-5">
        <div className="flex items-center gap-3.5 min-w-0">
          {gym?.logo_url ? (
            <img
              src={gym.logo_url}
              alt={`Logo de ${gym.name}`}
              className="h-12 w-12 md:h-14 md:w-14 object-contain shrink-0 rounded-xl bg-white/[0.04] p-1 border border-white/[0.06]"
            />
          ) : (
            <div className="h-12 w-12 md:h-14 md:w-14 shrink-0 rounded-xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-white/40 text-lg font-bold">
              {(gym?.name ?? "G").charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-lg md:text-xl font-bold text-white truncate">{gym?.name ?? "Gimnasio"}</h1>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-accent" />
              </span>
              <span className="text-[11px] text-white/45">{statusText}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleReception}
          className="ml-auto inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-white/70 hover:text-white hover:border-accent/30 hover:bg-white/[0.07] transition-all shrink-0"
          aria-label={reception ? "Salir del modo recepción" : "Activar modo recepción"}
          title={reception ? "Salir del modo recepción" : "Pantalla completa de recepción"}
        >
          {reception ? (
            <>
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 3v3a2 2 0 01-2 2H3M21 8h-3a2 2 0 01-2-2V3M3 16h3a2 2 0 012 2v3M16 21v-3a2 2 0 012-2h3" />
              </svg>
              <span>Salir de recepción</span>
            </>
          ) : (
            <>
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3v6h6M3 3l6 6M21 21v-6h-6M21 21l-6-6" />
              </svg>
              <span>Pantalla completa</span>
            </>
          )}
        </button>
      </header>

      {/* Tarjeta central protagonista */}
      <div className="card p-8 md:p-12 mt-5 text-center">
        <h2 className="text-2xl md:text-3xl font-black tracking-tight text-white">Control de acceso</h2>
        <p className="text-sm md:text-base text-white/45 mt-2">
          Ingresá tu DNI para validar tu ingreso
        </p>

        <form
          className="mt-8 max-w-xl mx-auto"
          onSubmit={(e) => { e.preventDefault(); submit(); }}
        >
          {error && (
            <div className="mb-5 rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-400">
              {error}
            </div>
          )}

          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={dni}
            onChange={(e) => { setDni(e.target.value); setError(null); }}
            placeholder="DNI del socio"
            aria-label="DNI del socio"
            className="input text-3xl md:text-4xl font-mono tracking-[0.25em] w-full py-6 text-center"
            maxLength={8}
            disabled={loading}
            autoFocus
          />

          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full mt-5 py-4 md:py-5 text-lg md:text-xl font-bold tracking-wide disabled:opacity-60"
          >
            {loading ? "VERIFICANDO…" : "REGISTRAR INGRESO"}
          </button>
        </form>
      </div>

      {/* Resultado */}
      {result && (
        <div className="mt-6 max-w-xl mx-auto">
          <GymResult key={resultSeq.current} result={result} />
        </div>
      )}

      {/* Pie discreto */}
      <p className="text-[11px] text-white/30 text-center mt-6">
        Sistema de acceso activo · Preparado para el próximo socio
      </p>
    </div>
  );
}
