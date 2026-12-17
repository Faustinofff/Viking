"use client";

/**
 * Selector compartido de modalidad de rutinas (manual / con IA).
 *
 * Es puramente de presentación: NUNCA define el importe a cobrar. El precio lo
 * calcula el backend a partir del plan + `incluye_ia`, y el webhook activa el
 * beneficio recién cuando Mercado Pago confirma el pago.
 *
 * La elección se guarda en el navegador para que sobreviva al login (landing →
 * Premium → checkout) sin depender de parámetros de URL manipulables.
 */

import { IA_ADDON_PRECIO, IA_GENERACIONES_POR_PERIODO, formatearPrecio } from "@/lib/experimental";

export type ModalidadRutinas = "manual" | "ia";

export const STORAGE_KEY_MODALIDAD_RUTINAS = "viking_modalidad_rutinas";

export function modalidadDesdeBooleano(incluyeIA: boolean | null | undefined): ModalidadRutinas {
  return incluyeIA === true ? "ia" : "manual";
}

export function leerModalidadGuardada(): ModalidadRutinas {
  if (typeof window === "undefined") return "manual";
  try {
    return window.localStorage.getItem(STORAGE_KEY_MODALIDAD_RUTINAS) === "ia" ? "ia" : "manual";
  } catch {
    return "manual";
  }
}

export function guardarModalidad(modalidad: ModalidadRutinas): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY_MODALIDAD_RUTINAS, modalidad);
  } catch {
    // Navegador sin almacenamiento: la suscripción sigue funcionando igual.
  }
}

export function SelectorModalidadRutinas({
  modalidad,
  onChange,
  className = "",
}: {
  modalidad: ModalidadRutinas;
  onChange: (modalidad: ModalidadRutinas) => void;
  className?: string;
}) {
  const elegir = (siguiente: ModalidadRutinas) => {
    guardarModalidad(siguiente);
    onChange(siguiente);
  };

  return (
    <div className={className}>
      <div
        role="radiogroup"
        aria-label="Modalidad de rutinas"
        className="inline-flex w-full max-w-md rounded-xl border border-white/[0.10] bg-white/[0.03] p-1"
      >
        <button
          type="button"
          role="radio"
          aria-checked={modalidad === "manual"}
          onClick={() => elegir("manual")}
          className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-center transition-colors duration-200 ${
            modalidad === "manual"
              ? "bg-accent text-bg-primary"
              : "text-white/55 hover:text-white/80 hover:bg-white/[0.04]"
          }`}
        >
          <span className="block text-[11px] sm:text-xs font-bold leading-tight">Rutinas manuales</span>
          <span className={`block text-[9px] sm:text-[10px] leading-tight mt-0.5 ${modalidad === "manual" ? "text-bg-primary/70" : "text-white/35"}`}>
            Sin generador de IA
          </span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={modalidad === "ia"}
          onClick={() => elegir("ia")}
          className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-center transition-colors duration-200 ${
            modalidad === "ia"
              ? "bg-accent text-bg-primary"
              : "text-white/55 hover:text-white/80 hover:bg-white/[0.04]"
          }`}
        >
          <span className="block text-[11px] sm:text-xs font-bold leading-tight">Rutinas con IA</span>
          <span className={`block text-[9px] sm:text-[10px] leading-tight mt-0.5 ${modalidad === "ia" ? "text-bg-primary/70" : "text-white/35"}`}>
            +${formatearPrecio(IA_ADDON_PRECIO)} ARS/mes
          </span>
        </button>
      </div>
      <p
        aria-live="polite"
        className="h-5 mt-2 overflow-hidden text-center text-[10px] sm:text-[11px] text-white/40 leading-5"
      >
        {modalidad === "ia"
          ? `Incluye el generador de rutinas con IA · ${IA_GENERACIONES_POR_PERIODO} generaciones por período`
          : "Incluye todas las funciones del plan, sin generador de rutinas con IA"}
      </p>
    </div>
  );
}
