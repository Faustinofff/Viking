"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

type BeforeAfterSliderProps = {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  className?: string;
};

const clamp = (value: number) => Math.min(100, Math.max(0, value));

export default function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeLabel = "Antes",
  afterLabel = "Después",
  className = "",
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const userInteractedRef = useRef(false);
  const hasAnimatedRef = useRef(false);
  const [position, setPosition] = useState(50);
  const [dragging, setDragging] = useState(false);

  const updateFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    setPosition(clamp(((clientX - rect.left) / rect.width) * 100));
  };

  // Micro-animación de descubrimiento: 50% → 65% → 35% → 50% la primera vez que entra en pantalla.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let frame = 0;
    const keyframes = [50, 65, 35, 50];
    const segmentMs = 420;
    const totalMs = segmentMs * (keyframes.length - 1);
    let startedAt = 0;

    const tick = (now: number) => {
      if (userInteractedRef.current) return;
      if (!startedAt) startedAt = now;
      const elapsed = now - startedAt;

      if (elapsed >= totalMs) {
        setPosition(50);
        return;
      }

      const segment = Math.floor(elapsed / segmentMs);
      const local = (elapsed - segment * segmentMs) / segmentMs;
      const eased = local < 0.5 ? 2 * local * local : 1 - Math.pow(-2 * local + 2, 2) / 2;
      setPosition(keyframes[segment] + (keyframes[segment + 1] - keyframes[segment]) * eased);
      frame = requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasAnimatedRef.current) {
          hasAnimatedRef.current = true;
          observer.disconnect();
          frame = requestAnimationFrame(tick);
        }
      },
      { threshold: 0.4 }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    userInteractedRef.current = true;
    draggingRef.current = true;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(event.clientX);
  };

  const endDrag = () => {
    draggingRef.current = false;
    setDragging(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 2;
    let next: number | null = null;

    if (event.key === "ArrowLeft") next = position - step;
    else if (event.key === "ArrowRight") next = position + step;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = 100;

    if (next === null) return;
    event.preventDefault();
    userInteractedRef.current = true;
    setPosition(clamp(next));
  };

  return (
    <div className={`relative w-full ${className}`}>
      <div
        ref={containerRef}
        className="relative mx-auto aspect-[9/16] w-full max-w-[360px] select-none overflow-hidden rounded-3xl border border-white/[0.08] bg-bg-secondary sm:max-w-[400px]"
      >
        {/* Capa base: después (Viking) */}
        <img
          src={afterSrc}
          alt={afterLabel}
          className="absolute inset-0 h-full w-full object-cover"
          draggable={false}
          loading="lazy"
          decoding="async"
        />

        {/* Capa recortada: antes (Excel) */}
        <img
          src={beforeSrc}
          alt={beforeLabel}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
          draggable={false}
          loading="lazy"
          decoding="async"
        />

        {/* Etiquetas */}
        <span className="pointer-events-none absolute left-3 top-3 z-10 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur">
          {beforeLabel}
        </span>
        <span className="pointer-events-none absolute right-3 top-3 z-10 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-bg-primary">
          {afterLabel}
        </span>

        {/* Línea divisoria */}
        <div
          className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-accent"
          style={{ left: `${position}%` }}
        />

        {/* Manija arrastrable */}
        <div
          className={`pointer-events-none absolute top-1/2 z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-accent text-bg-primary shadow-[0_4px_20px_rgba(0,212,170,0.45)] transition-transform duration-150 ${
            dragging ? "scale-110" : "scale-100"
          }`}
          style={{ left: `${position}%` }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} className="h-5 w-5" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7l-4 5 4 5M16 7l4 5-4 5M4 12h16" />
          </svg>
        </div>

        {/* Superficie interactiva (mouse + touch) */}
        <div
          role="slider"
          aria-label="Comparador antes y después"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${Math.round(position)}% Excel, ${100 - Math.round(position)}% Viking`}
          tabIndex={0}
          className="absolute inset-0 z-20 cursor-ew-resize touch-pan-y outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={handleKeyDown}
        />
      </div>
    </div>
  );
}
