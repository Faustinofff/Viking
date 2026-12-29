"use client";
import { useState, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

type Tab = "iphone" | "android";

function getIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function subscribeStandalone(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(display-mode: standalone)");
  const handler = () => callback();
  // Modern browsers
  if (mq.addEventListener) mq.addEventListener("change", handler);
  else mq.addListener(handler);
  // iOS Safari exposes navigator.standalone but no event; recheck on focus/visibility as a safe fallback.
  window.addEventListener("visibilitychange", handler);
  window.addEventListener("focus", handler);
  return () => {
    if (mq.removeEventListener) mq.removeEventListener("change", handler);
    else mq.removeListener(handler);
    window.removeEventListener("visibilitychange", handler);
    window.removeEventListener("focus", handler);
  };
}

export function useIsStandalone(): boolean {
  return useSyncExternalStore(subscribeStandalone, getIsStandalone, () => false);
}

function isAndroid(): boolean {
  if (typeof window === "undefined") return false;
  return /Android/i.test(navigator.userAgent);
}

function isIos(): boolean {
  if (typeof window === "undefined") return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** Navegador de escritorio: sin soporte táctil y sin UA móvil. */
function isDesktop(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const mobileUa = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const narrow = window.matchMedia?.("(hover: none) and (max-width: 820px)").matches ?? false;
  // Escritorio = no es un dispositivo móvil conocido, tiene pointer fino y no es tablet.
  return !mobileUa && !coarse && !narrow;
}

function isInAppBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Instagram|FBAN|FBAV|FB_IAB|Line\/|Twitter|TikTok|; wv\)|WebView/i.test(ua);
}

export function InstallTutorialModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("iphone");

  useEffect(() => {
    if (!open) return;
    if (isAndroid()) setTab("android");
    else setTab("iphone");
  }, [open]);

  if (!open) return null;
  if (typeof document === "undefined") return null;

  const inApp = isInAppBrowser();
  const ios = isIos();

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-sm rounded-3xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-2xl p-5 shadow-2xl animate-fade-in max-h-[92dvh] overflow-y-auto">
        <button onClick={onClose} className="absolute top-4 right-4 text-white/20 hover:text-white/60 text-xl leading-none" aria-label="Cerrar">&times;</button>

        {inApp && (
          <div className="mb-4 rounded-2xl border border-amber-400/25 bg-amber-400/10 px-3 py-2.5 text-[12px] leading-relaxed text-amber-100/90">
            Estás usando un navegador interno (por ejemplo Instagram). Para instalar Viking, abrí este enlace en {ios ? "Safari" : "Chrome"} y volvé a intentar.
          </div>
        )}

        <div className="flex items-center gap-1.5 mb-4 p-1 rounded-2xl bg-white/[0.05] border border-white/[0.06]">
          {(["iphone", "android"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all ${
                tab === t ? "bg-accent/15 text-accent border border-accent/30" : "text-white/50 hover:text-white"
              }`}
            >
              {t === "iphone" ? "iPhone" : "Android"}
            </button>
          ))}
        </div>

        {tab === "iphone" ? (
          <>
            <h2 className="text-lg font-bold text-white mb-4 text-center">Instalar Viking en tu iPhone</h2>

            <div className="flex justify-center mb-4">
              <div className="relative rounded-[2.2rem] border-[6px] border-black bg-black overflow-hidden shadow-2xl">
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-20 h-[20px] bg-black rounded-b-xl z-10" />
                <video
                  src="/videos/install-iphone.mp4"
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-[44vh] w-auto object-contain rounded-[1.6rem]"
                />
                <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-[96px] h-[4px] rounded-full bg-white/40" />
              </div>
            </div>

            <div className="space-y-2.5 mb-5">
              {[
                { num: "1️⃣", text: 'Tocar "..."' },
                { num: "2️⃣", text: 'Tocar "Compartir"' },
                { num: "3️⃣", text: 'Tocar "Agregar a pantalla de inicio"' },
                { num: "4️⃣", text: 'Tocar "Agregar"' },
              ].map((step) => (
                <div key={step.num} className="flex items-center gap-3 text-sm text-white/70">
                  <span className="text-base">{step.num}</span>
                  <span>{step.text}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 className="text-lg font-bold text-white mb-4 text-center">Instalar Viking en tu Android</h2>

            <div className="flex justify-center mb-4">
              <video
                src="/videos/install-android.mp4"
                autoPlay
                muted
                loop
                playsInline
                className="h-[44vh] w-auto object-contain rounded-[2rem] shadow-2xl"
              />
            </div>

            <div className="space-y-2.5 mb-5">
              {[
                { num: "1️⃣", text: 'Presioná "..."' },
                { num: "2️⃣", text: 'Presioná "Agregar a pantalla de inicio"' },
              ].map((step) => (
                <div key={step.num} className="flex items-center gap-3 text-sm text-white/70">
                  <span className="text-base">{step.num}</span>
                  <span>{step.text}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <button
          onClick={onClose}
          className="w-full btn-primary text-center"
        >
          Entendido
        </button>
      </div>
    </div>,
    document.body
  );
}

/** Botón discreto para el header del sistema autenticado. Se oculta cuando la app ya corre como PWA instalada o se usa un navegador de escritorio. */
export default function InstallHeaderButton({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const standalone = useIsStandalone();
  const [open, setOpen] = useState(false);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    setDesktop(isDesktop());
  }, []);

  if (standalone || desktop) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[10px] sm:text-xs font-medium text-white/70 hover:text-white hover:border-accent/30 hover:bg-white/[0.07] transition-all whitespace-nowrap ${className}`}
        aria-label="Instalar Viking"
        title="Instalar Viking"
      >
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 15V3" />
          <path d="M7 10l5 5 5-5" />
          <path d="M5 21h14" />
        </svg>
        {compact ? <span className="sr-only">Instalar Viking</span> : <span>Instalar Viking</span>}
      </button>
      <InstallTutorialModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
