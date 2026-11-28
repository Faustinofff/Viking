/**
 * Presentación de la promoción del 15% OFF.
 *
 * Es puramente visual: no modifica ningún precio real ni interviene en el
 * checkout. El precio de referencia se calcula para que el precio vigente sea
 * exactamente un 15% menor (ej.: 16999 → referencia 19999) y se rotula como
 * "referencia comercial", sin afirmar que alguna vez fue cobrado.
 */
import { formatearPrecio } from "@/lib/experimental";

export const PORCENTAJE_PROMOCION = 15;

export function precioReferencia(precioVigente: number): number {
  return Math.round(precioVigente / (1 - PORCENTAJE_PROMOCION / 100));
}

export function PrecioReferencia({
  precio,
  className = "",
}: {
  precio: number;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex flex-wrap items-baseline gap-x-1 ${className}`}
      title="Precio de referencia comercial. No corresponde a un precio cobrado anteriormente."
    >
      <span className="line-through decoration-white/40">${formatearPrecio(precioReferencia(precio))}</span>
      <span className="text-[9px] font-normal normal-case tracking-normal text-white/30">
        (referencia comercial)
      </span>
    </span>
  );
}

export function EtiquetaPromo({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-accent ring-1 ring-inset ring-accent/30 ${className}`}
      title="15% de descuento sobre el precio de referencia comercial"
    >
      {PORCENTAJE_PROMOCION}% OFF
    </span>
  );
}
