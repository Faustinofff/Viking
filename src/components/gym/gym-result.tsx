"use client";
import { formatFechaCorta } from "@/lib/gym";

export type EntryResultData = {
  allowed: boolean;
  result: "allowed" | "denied";
  reason: string;
  quota_status: string;
  days_remaining?: number | null;
  due_date?: string | null;
  member_name?: string | null;
  member_id?: string | null;
  duplicate?: boolean;
};

type Tone = "green" | "blue" | "red";

export function resultTone(r: EntryResultData): Tone {
  if (!r.allowed) return "red";
  if (r.quota_status === "proxima_a_vencer" || r.quota_status === "vence_hoy") return "blue";
  return "green";
}

/** Dibuja un círculo + check (verde) o X (roja) de forma progresiva con SVG. */
function AnimatedRing({ tone }: { tone: Tone }) {
  const color =
    tone === "green" ? "#34d399" : tone === "blue" ? "#38bdf8" : "#f87171";
  const ring = 260; // ≈ 2πr con r=41.5
  const mark = 80;

  return (
    <svg
      viewBox="0 0 100 100"
      className="h-24 w-24 md:h-28 md:w-28"
      role="img"
      aria-hidden="true"
      focusable="false"
    >
      {/* Contorno del círculo */}
      <circle
        cx="50"
        cy="50"
        r="41.5"
        fill="none"
        stroke={color}
        strokeWidth="5"
        strokeLinecap="round"
        className="gym-result-ring"
        style={{ strokeDasharray: ring }}
      />
      {tone === "red" ? (
        <path
          d="M 34 34 L 66 66 M 66 34 L 34 66"
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="gym-result-mark"
          style={{ strokeDasharray: mark }}
        />
      ) : (
        <path
          d="M 32 52 L 45 65 L 70 38"
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="gym-result-mark"
          style={{ strokeDasharray: mark }}
        />
      )}
    </svg>
  );
}

export default function GymResult({ result }: { result: EntryResultData }) {
  const tone = resultTone(result);
  const ringColor =
    tone === "green" ? "text-green-400" : tone === "blue" ? "text-blue-400" : "text-red-400";
  const cardBorder =
    tone === "green"
      ? "border-green-500/40 bg-green-500/[0.07]"
      : tone === "blue"
        ? "border-blue-500/40 bg-blue-500/[0.07]"
        : "border-red-500/40 bg-red-500/[0.07]";

  const titulo = tone === "red" ? "Acceso denegado" : "¡Bienvenido!";

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`gym-result-pop rounded-3xl border-2 p-8 md:p-12 text-center ${cardBorder}`}
    >
      <div className="flex justify-center">
        <AnimatedRing tone={tone} />
      </div>

      <h2 className={`text-3xl md:text-4xl font-black tracking-tight mt-5 ${ringColor}`}>
        {titulo}
      </h2>

      {result.member_name && (
        <p className="text-xl md:text-2xl font-semibold text-white mt-3">{result.member_name}</p>
      )}

      <p className={`text-base md:text-lg font-medium mt-2 ${ringColor}`}>{result.reason}</p>

      {result.allowed && result.due_date && (
        <p className="text-sm text-white/50 mt-3">
          Vencimiento: {formatFechaCorta(result.due_date)}
          {typeof result.days_remaining === "number" && result.days_remaining >= 0 && (
            <> · {result.days_remaining === 0 ? "vence hoy" : `quedan ${result.days_remaining} días`}</>
          )}
        </p>
      )}
    </div>
  );
}
