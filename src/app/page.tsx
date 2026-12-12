"use client";
import { useState, useEffect, useLayoutEffect, useRef, ReactNode } from "react";
import Link from "next/link";
import BeforeAfterSlider from "@/components/before-after-slider";
import { EtiquetaPromo, PrecioReferencia } from "@/components/plan-promocion";
import { formatearPrecio, IA_ADDON_PRECIO, IA_GENERACIONES_POR_PERIODO } from "@/lib/experimental";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function FadeIn({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className} style={{ opacity: visible ? 1 : 0, transform: visible ? "translateY(0)" : "translateY(24px)", transition: `opacity 0.7s ease-out, transform 0.7s ease-out`, transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

function Chrome() {
  return (
    <div className="h-7 sm:h-9 bg-zinc-900/80 flex items-center gap-1.5 px-4 border-b border-white/[0.06]">
      <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-red-500/60" />
      <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-yellow-500/60" />
      <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-green-500/60" />
    </div>
  );
}

function ExpandHint({ label = "Ampliar" }: { label?: string }) {
  return (
    <span className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur px-2.5 py-1 text-[11px] font-medium text-white/80 opacity-0 group-hover:opacity-100 transition-opacity">
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" />
      </svg>
      {label}
    </span>
  );
}

function LaptopFrame({ src, alt, ratio = 1.78, onClick }: { src: string; alt: string; ratio?: number; onClick?: () => void }) {
  return (
    <div className="relative mx-auto w-full max-w-4xl cursor-pointer group" onClick={onClick}>
      <div className="relative rounded-xl sm:rounded-2xl overflow-hidden border border-white/[0.1] bg-bg-secondary shadow-2xl shadow-black/60 transition-transform duration-300 group-hover:scale-[1.005]">
        <Chrome />
        <div className="w-full bg-black" style={{ aspectRatio: String(ratio), maxHeight: "75vh" }}>
          <img src={src} alt={alt} className="w-full h-full object-contain block" />
        </div>
      </div>
      <ExpandHint />
    </div>
  );
}

function PhoneFrame({ src, alt, large = false, onClick }: { src: string; alt: string; large?: boolean; onClick?: () => void }) {
  return (
    <div className="relative mx-auto w-full max-w-[340px] sm:max-w-[400px] cursor-pointer group" onClick={onClick}>
      <div className={`rounded-[2rem] sm:rounded-[2.5rem] border-2 bg-black shadow-2xl shadow-black/50 transition-transform duration-300 group-hover:scale-[1.01] ${large ? "border-accent/25 shadow-glow" : "border-white/[0.1]"}`}>
        <div className="p-2 sm:p-3">
          <div className="aspect-[9/16]">
            <img src={src} alt={alt} className="w-full h-full object-contain block rounded-lg" />
          </div>
        </div>
      </div>
      <ExpandHint />
    </div>
  );
}

function VideoFrame({ src, ratio = 1.68, onClick }: { src: string; ratio?: number; onClick?: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (v) { v.muted = true; v.play().catch(() => {}); }
  }, []);

  return (
    <div className="relative mx-auto w-full max-w-4xl cursor-pointer group" onClick={onClick}>
      <div className="relative rounded-xl sm:rounded-2xl overflow-hidden border border-white/[0.1] bg-black shadow-2xl shadow-black/60 transition-transform duration-300 group-hover:scale-[1.005]">
        <Chrome />
        <div className="relative w-full bg-black" style={{ aspectRatio: String(ratio), maxHeight: "75vh" }}>
          <video ref={videoRef} src={src} className="w-full h-full object-contain" autoPlay muted loop playsInline preload="metadata" />
        </div>
      </div>
      <ExpandHint label="Ver en grande" />
    </div>
  );
}

function Lightbox({ media, onClose }: { media: { src: string; alt: string; kind: "image" | "video" }; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", handler); document.body.style.overflow = ""; };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-sm p-4 animate-fade-in"
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 text-white/50 hover:text-white text-3xl p-2 transition-colors z-20"
        aria-label="Cerrar"
      >
        ✕
      </button>
      <div className="max-w-[96vw] max-h-[92vh] overflow-auto flex items-center justify-center">
        {media.kind === "video" ? (
          <video
            src={media.src}
            controls
            autoPlay
            playsInline
            className="max-w-full max-h-[88vh] w-auto h-auto rounded-xl shadow-2xl bg-black"
          />
        ) : (
          <img
            src={media.src}
            alt={media.alt}
            onClick={() => setZoom((z) => !z)}
            className={`${zoom ? "max-w-none max-h-none cursor-zoom-out" : "max-w-full max-h-[85vh] cursor-zoom-in"} w-auto h-auto object-contain rounded-xl shadow-2xl`}
          />
        )}
      </div>
      {media.kind === "image" && (
        <span className="absolute bottom-5 left-1/2 -translate-x-1/2 text-white/40 text-xs pointer-events-none">
          {zoom ? "Tocá para reducir" : "Tocá la imagen para hacer zoom"}
        </span>
      )}
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 sm:h-6 sm:w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      {dir === "left" ? <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /> : <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />}
    </svg>
  );
}

type Shot = { src: string; title: string; desc: string; large?: boolean; ratio?: number };

function Carousel({ items, frame, onImage }: { items: Shot[]; frame: "laptop" | "phone"; onImage: (src: string, alt: string) => void }) {
  const n = items.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [height, setHeight] = useState<number>();
  const touchX = useRef<number | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);

  const goTo = (k: number) => setIndex(((k % n) + n) % n);
  const move = (delta: number) => setIndex((p) => (p + delta + n) % n);

  useEffect(() => {
    if (paused || n <= 1) return;
    const t = setTimeout(() => setIndex((p) => (p + 1) % n), 6000);
    return () => clearTimeout(t);
  }, [index, paused, n]);

  useEffect(() => {
    items.forEach((it) => { const img = new Image(); img.src = it.src; });
  }, [items]);

  useIsoLayoutEffect(() => {
    const el = slideRefs.current[index];
    if (el) setHeight(el.offsetHeight);
  }, [index]);

  useEffect(() => {
    const onResize = () => {
      const el = slideRefs.current[index];
      if (el) setHeight(el.offsetHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [index]);

  const active = items[index];

  return (
    <div className="relative" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div
        className="w-full"
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 50) move(dx < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        <div
          className="relative w-full overflow-hidden"
          style={{ height: height !== undefined ? `${height}px` : undefined, transition: "height 560ms cubic-bezier(0.4, 0, 0.2, 1)" }}
        >
          {items.map((it, k) => (
            <div
              key={it.src}
              ref={(el) => { slideRefs.current[k] = el; }}
              aria-hidden={k !== index}
              className={`absolute inset-x-0 top-0 flex justify-center will-change-[opacity] ${k === index ? "opacity-100" : "opacity-0 pointer-events-none"}`}
              style={{ transition: "opacity 560ms cubic-bezier(0.4, 0, 0.2, 1)" }}
            >
              {frame === "laptop" ? (
                <LaptopFrame src={it.src} alt={it.title} ratio={it.ratio} onClick={() => { if (k === index) onImage(it.src, it.title); }} />
              ) : (
                <PhoneFrame src={it.src} alt={it.title} large={it.large} onClick={() => { if (k === index) onImage(it.src, it.title); }} />
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="text-center mt-8 sm:mt-10 max-w-2xl mx-auto min-h-[6.5rem] sm:min-h-[6rem]" aria-live="polite">
        <div key={index} className="animate-caption-in">
          <h3 className="text-2xl sm:text-3xl font-bold text-white mb-3">{active.title}</h3>
          <p className="text-base sm:text-lg text-white/50 leading-relaxed">{active.desc}</p>
        </div>
      </div>

      <div className="flex items-center justify-center gap-4 sm:gap-6 mt-6">
        <button
          type="button"
          onClick={() => move(-1)}
          aria-label="Anterior"
          className="shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white/60 hover:text-white flex items-center justify-center transition-colors"
        >
          <Chevron dir="left" />
        </button>
        <div className="flex items-center gap-2.5">
          {items.map((it, k) => (
            <button
              key={it.title}
              type="button"
              onClick={() => goTo(k)}
              aria-label={`Ir a ${it.title}`}
              aria-current={k === index}
              className={`h-2 rounded-full transition-all duration-300 ${k === index ? "w-6 bg-accent" : "w-2 bg-white/20 hover:bg-white/40"}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => move(1)}
          aria-label="Siguiente"
          className="shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-white/60 hover:text-white flex items-center justify-center transition-colors"
        >
          <Chevron dir="right" />
        </button>
      </div>

      <p className="text-center text-white/30 text-xs mt-5">Tocá una imagen para ampliarla</p>
    </div>
  );
}

const studentShots = [
  { src: "/images/landing/inicioAlumno.webp", title: "Inicio del alumno", desc: "Rutina de hoy, nutrición, peso, agua, racha y progreso semanal en una sola pantalla." },
  { src: "/images/landing/entrenosAlumno1.webp", title: "Entrenos diarios", desc: "Cada día con su entrenamiento listo. Solo abrí y empezá." },
  { src: "/images/landing/entrenosAlumno2.webp", title: "Sesión de entrenamiento", desc: "Ejercicio guiado con indicaciones semanales y tutorial. Al terminar cada serie, el temporizador de descanso arranca solo.", large: true },
  { src: "/images/landing/nutricion.webp", title: "Nutrición diaria", desc: "El plan de comidas del día siempre disponible. Sabé qué comer en cada momento." },
  { src: "/images/landing/progresoAlumno.webp", title: "Progreso automático", desc: "Peso, agua y entrenos completados. Cada actualización se refleja al instante en el coach." },
  { src: "/images/landing/AlumnoIA.webp", title: "Asistente IA", desc: "Consultá dudas de entrenamiento, ejercicios o nutrición. Respuestas al instante." },
];

const benefits = [
  { title: "Tu propio logo", desc: "Tu nombre e ícono de la app. Tus alumnos abren la app y ven tu marca, no la nuestra." },
  { title: "Tu propia página web", desc: "Una web con tu información e imágenes, lista para compartir en tu Instagram y atraer más alumnos." },
  { title: "Tu app en el celular de tus alumnos", desc: "La app queda instalada con tu ícono y tu nombre en el teléfono de cada alumno." },
  { title: "App completa para entrenar", desc: "Rutinas guiadas, videos, temporizador y nutrición. Todo con tu identidad, dentro de tu app." },
];

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string; kind: "image" | "video" } | null>(null);
  const pricingRef = useRef<HTMLElement>(null);
  const assistantVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = assistantVideoRef.current;
    if (!video) return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const resetVideo = () => {
      video.pause();
      try {
        video.currentTime = 0;
      } catch {
        // Ignore seek errors before metadata is ready.
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            const playPromise = video.play();
            if (playPromise && typeof playPromise.catch === "function") {
              playPromise.catch(() => {});
            }
          }, 1000);
        } else {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          resetVideo();
        }
      },
      { threshold: 0.35 }
    );

    observer.observe(video);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
      resetVideo();
    };
  }, []);

  return (
    <div className="min-h-screen bg-bg-primary flex flex-col">
      {/* ─── HERO ─── */}
      <section className="relative min-h-screen flex flex-col">
        <div className="absolute inset-0">
          <img
            src="/images/landing/hero-desktop.webp"
            alt=""
            className="hidden sm:block w-full h-full object-cover"
          />
          <img
            src="/images/landing/hero-mobile.webp"
            alt=""
            className="sm:hidden w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-bg-primary/60 via-bg-primary/20 to-bg-primary/60" />
        </div>
        <nav className="relative z-10 flex items-center justify-between px-4 md:px-8 py-3 md:py-5 max-w-6xl mx-auto w-full">
          <Link href="/" className="flex items-center gap-2.5">
            <img src="/Viking.png" alt="Viking" className="w-10 h-10 md:w-12 md:h-12 object-contain" />
            <span className="text-white font-bold text-lg md:text-xl tracking-tight">Viking</span>
          </Link>
          <div className="hidden md:flex items-center gap-3">
            <Link href="/login" className="text-white/70 hover:text-white text-sm transition-colors">Iniciar Sesión</Link>
            <Link href="/login" className="btn-primary text-sm">Comenzar</Link>
          </div>
          <button onClick={() => setMenuOpen(!menuOpen)} className="md:hidden text-white/60 hover:text-white p-1" aria-label="Menú">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
        </nav>
        {menuOpen && (
          <div className="relative z-10 md:hidden flex flex-col items-center gap-3 px-4 pb-6 border-b border-white/[0.06] bg-bg-primary">
            <Link href="/login" className="text-white/70 hover:text-white text-sm w-full text-center py-2" onClick={() => setMenuOpen(false)}>Iniciar Sesión</Link>
            <Link href="/login" className="btn-primary text-sm w-full text-center" onClick={() => setMenuOpen(false)}>Comenzar</Link>
          </div>
        )}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 text-center max-w-2xl mx-auto">
          <FadeIn delay={100}>
            <h1 className="text-4xl sm:text-5xl md:text-7xl font-extrabold text-white leading-[1.05] tracking-tight">
              Tu negocio de
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-accent via-accent/80 to-accent/60">
                entrenamiento
              </span>
              <br />
              en un solo lugar
            </h1>
          </FadeIn>
          <FadeIn delay={200}>
            <p className="text-base sm:text-lg text-white/60 mt-5 max-w-lg leading-relaxed">
              Gestioná alumnos, rutinas, planes nutricionales, progreso y agenda 
              desde una única plataforma profesional.
            </p>
          </FadeIn>
          <FadeIn delay={300}>
            <div className="flex flex-col sm:flex-row gap-3 mt-8 w-full sm:w-auto">
              <Link href="/login" className="btn-primary text-base px-7 py-3 w-full sm:w-auto text-center shadow-glow hover:shadow-glow-strong transition-shadow">
                Probar Gratis
              </Link>
            </div>
          </FadeIn>
          <FadeIn delay={400}>
            <div className="flex items-center gap-4 sm:gap-6 mt-6 text-white/40 text-xs">
              <span className="flex items-center gap-1.5">✓ Rutinas</span>
              <span className="flex items-center gap-1.5">✓ Nutrición</span>
              <span className="flex items-center gap-1.5">✓ Progreso</span>
              <span className="flex items-center gap-1.5">✓ Agenda</span>
            </div>
          </FadeIn>
        </div>
      </section>

      {/* ─── SECTION 1.5: ECOSISTEMA COACH + ALUMNO ─── */}
      <section className="py-24 sm:py-32 px-6">
        <div className="max-w-5xl mx-auto">
          <FadeIn className="text-center">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-tight max-w-3xl mx-auto">
              Vos armás el plan en segundos.{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-accent to-accent/60">
                Tu alumno entrena desde tu app.
              </span>
            </h2>
            <p className="text-base sm:text-lg text-white/50 mt-4 max-w-2xl mx-auto leading-relaxed">
              Creá y asigná rutinas desde tu celular y se sincronizan al instante en la app de cada alumno con videos tutoriales incluidos.
            </p>
          </FadeIn>

          <FadeIn delay={150}>
            <div className="mt-12 sm:mt-16 flex justify-center">
              <img
                src="/images/landing/viking-dual-phones.png"
                alt="App Viking: vista del coach y vista del alumno en dos celulares"
                className="w-full max-w-[560px] h-auto select-none object-contain drop-shadow-[0_28px_60px_rgba(0,0,0,0.55)]"
                draggable={false}
                loading="lazy"
                decoding="async"
              />
            </div>
          </FadeIn>
        </div>
      </section>

      {/* ─── SECTION 2: COACH SHOWCASE ─── */}
      <section className="py-24 sm:py-32 px-6">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-12 sm:mb-16">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              Recorrido del sistema
            </h2>
            <p className="text-base sm:text-lg text-white/50 mt-4 max-w-2xl mx-auto">
              Mirá Viking desde el lado del coach: alumnos, rutinas, nutrición y seguimiento en una sola plataforma. Tocá el video para verlo en grande.
            </p>
          </FadeIn>

          <FadeIn delay={100}>
            <VideoFrame
              src="/videos/coach-demo.mp4"
              ratio={16 / 9}
              onClick={() => setLightbox({ src: "/videos/coach-demo.mp4", alt: "Recorrido del sistema", kind: "video" })}
            />
          </FadeIn>

        </div>
      </section>

      {/* ─── SECCIÓN: ASISTENTE IA ─── */}
      <section className="py-24 sm:py-32 px-6 border-t border-white/[0.04]">
        <div className="max-w-5xl mx-auto">
          <FadeIn className="text-center mb-10 sm:mb-14">
            <p className="text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-accent/80 mb-4">
              Asistente con inteligencia artificial
            </p>
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              Tu propio asistente personal
            </h2>
          </FadeIn>

          <FadeIn delay={100}>
            <div className="relative mx-auto w-full" style={{ maxWidth: "min(100%, calc(78svh * 740 / 1400))" }}>
              {/* Recorte exacto a la silueta del celular: el video original (840x1484)
                  trae bandas negras (50px a los lados, 42px arriba/abajo). El contenedor
                  mide 740x1400 y el video se escala 113.51% x 106% y se desplaza
                  -6.7568% / -3% para que coincida con el marco del teléfono. */}
              <div
                className="relative w-full overflow-hidden"
                style={{ aspectRatio: "740 / 1400", borderRadius: "14.78% / 7.81%" }}
              >
                <video
                  ref={assistantVideoRef}
                  className="pointer-events-none absolute block max-w-none select-none"
                  style={{ width: "113.51%", height: "106%", left: "-6.7568%", top: "-3%" }}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  poster="/videos/asistente-viking-poster.jpg"
                  disablePictureInPicture
                  disableRemotePlayback
                  controlsList="nodownload noplaybackrate noremoteplayback nofullscreen"
                  tabIndex={-1}
                  aria-hidden="true"
                >
                  <source src="/videos/asistente-viking.mp4" type="video/mp4" />
                </video>
              </div>
            </div>
          </FadeIn>

          <FadeIn delay={180} className="text-center mt-8 sm:mt-10 max-w-2xl mx-auto">
            <p className="text-base sm:text-lg text-white/70 leading-relaxed">
              {"Decí \"Viking\" y tu asistente te escucha: pedile una rutina en segundos o preguntale lo que necesites sobre entrenamiento."}
            </p>
            <div className="mt-8">
              <Link
                href="/login"
                className="btn-primary text-base px-8 py-3 inline-flex items-center justify-center shadow-glow hover:shadow-glow-strong transition-shadow"
              >
                Quiero probarlo
              </Link>
            </div>
          </FadeIn>
        </div>
      </section>
      {/* ─── SECTION 3: STUDENT EXPERIENCE ─── */}
      <section className="py-24 sm:py-32 px-6 border-t border-white/[0.04]">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-16 sm:mb-24">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white leading-tight tracking-tight">
              Tus alumnos ya no reciben una rutina.
            </h2>
            <p className="text-3xl sm:text-5xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-accent to-accent/60 mt-2">
              Reciben una experiencia de entrenamiento.
            </p>
          </FadeIn>

          <FadeIn delay={100}>
            <Carousel items={studentShots} frame="phone" onImage={(src, alt) => setLightbox({ src, alt, kind: "image" })} />
          </FadeIn>
        </div>
      </section>

      {/* ─── SECTION 4: BEFORE / AFTER SLIDER ─── */}
      <section className="py-24 sm:py-32 px-6 border-t border-white/[0.04]">
        <div className="max-w-5xl mx-auto">
          <FadeIn className="text-center mb-12 sm:mb-16">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              De Excel a Viking en segundos
            </h2>
            <p className="text-base sm:text-lg text-white/50 mt-4 max-w-2xl mx-auto leading-relaxed">
              Deslizá para ver la diferencia entre mandar una planilla incómoda y entregar una experiencia profesional.
            </p>
          </FadeIn>

          <BeforeAfterSlider
            beforeSrc="/images/landing/slider-excel-before.jpg"
            afterSrc="/images/landing/slider-viking-after.jpg"
            beforeLabel="Antes: Excel"
            afterLabel="Con Viking"
          />
        </div>
      </section>

      {/* ─── SECTION 7: PRICING ─── */}
      <section id="precios" ref={pricingRef} className="py-24 sm:py-32 px-6 border-t border-white/[0.04] scroll-mt-24">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-16">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              Planes para tu negocio
            </h2>
            <p className="text-base sm:text-lg text-white/50 mt-4 max-w-2xl mx-auto">
              Elegí el plan que mejor se adapte a tu ritmo de trabajo
            </p>
          </FadeIn>

          {/* FREE PLAN */}
          <FadeIn delay={0}>
            <div className="relative rounded-2xl border border-white/[0.1] bg-gradient-to-br from-white/[0.05] to-white/[0.01] p-6 sm:p-8 mb-6 flex flex-col lg:flex-row items-start gap-6">
              <div className="flex-1 w-full">
                <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[10px] font-semibold uppercase tracking-wider text-white/50 mb-3">
                  Sin cargo
                </div>
                <h3 className="text-xl font-bold text-white">Gratuito</h3>
                <p className="text-sm text-white/50 mt-1">Ideal para empezar a conocer Viking.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1.5 mt-4">
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Hasta <strong className="text-white font-semibold">2 alumnos</strong></span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Hasta <strong className="text-white font-semibold">3 rutinas</strong></span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Todas las funciones disponibles</span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Rutinas</span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Planes alimenticios</span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Viking IA opcional</span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Seguimiento del progreso</span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Redes de entrenamiento</span>
                  <span className="text-xs text-white/60 flex items-center gap-1.5"><span className="text-accent shrink-0">✓</span>Gestión de alumnos</span>
                </div>
                <p className="text-[11px] text-white/30 mt-4 border-t border-white/[0.06] pt-3 leading-relaxed">
                  La prueba gratuita incluye hasta 2 alumnos y 3 rutinas. Si querés gestionar más alumnos y rutinas, necesitás un plan Premium (alumnos y rutinas ilimitadas).
                </p>
              </div>
              <div className="text-center lg:text-right shrink-0 w-full lg:w-auto">
                <div className="text-3xl font-extrabold text-white">Gratis</div>
                <p className="text-xs text-white/40 mt-1">Sin límite de tiempo</p>
                <Link
                  href="/login"
                  className="mt-4 inline-flex items-center bg-accent text-bg-primary font-semibold px-8 py-3 rounded-xl text-sm hover:bg-accent/90 transition-all"
                >
                  Empezar Gratis
                </Link>
              </div>
            </div>
          </FadeIn>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { name: "Viking", price: 16999, desc: "El plan completo para entrenar a tus alumnos sin límites.", period: "/mes", badge: null, popular: false, features: ["Gestión de alumnos", "Rutinas y ejercicios", "Videos e indicaciones", "Series, repeticiones y descansos", "Nutrición", "Seguimiento del progreso", "Viking IA opcional"], cta: "Elegir Viking" },
              { name: "Viking Marca", price: 24999, desc: "Todo lo de Viking, con tu identidad en la app de tus alumnos.", period: "/mes", badge: "Más popular", popular: true, features: ["Todo lo incluido en Viking", "Logo personalizado", "Nombre e identidad personalizada", "Experiencia del alumno con tu marca", "Ícono personalizado de la app en el celular del alumno"], cta: "Elegir Viking Marca" },
              { name: "Viking Marca + Página web", price: 34999, desc: "Todo lo de Viking Marca, más tu página web profesional.", period: "/mes", badge: null, popular: false, features: ["Todo lo incluido en Viking Marca", "Página web profesional personalizada", "Espacio para presentar tus servicios", "Presencia online profesional"], cta: "Elegir Viking Marca + Página web" },
            ].map((plan, i) => (
              <FadeIn key={plan.name} delay={i * 80}>
                <div className={`relative flex flex-col rounded-2xl border p-5 transition-all duration-300 hover:scale-[1.02] ${
                  plan.popular
                    ? "border-accent bg-accent/[0.04]"
                    : "border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.05]"
                }`}>
                  {plan.badge && (
                    <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-accent text-bg-primary">
                      {plan.badge}
                    </div>
                  )}
                  <div className="mb-4">
                    <h3 className="text-base font-bold text-white">{plan.name}</h3>
                    <p className="text-xs text-white/40 mt-1 leading-relaxed">{plan.desc}</p>
                  </div>
                  <div className="mb-5">
                    <div className="flex items-baseline gap-1">
                      <span className="text-sm text-white/40">$</span>
                      <span className="text-2xl font-extrabold text-white">{formatearPrecio(plan.price)}</span>
                      <span className="text-xs text-white/40">{plan.period}</span>
                      <EtiquetaPromo className="ml-1" />
                    </div>
                    <div className="mt-0.5">
                      <PrecioReferencia precio={plan.price} className="text-xs text-white/30" />
                    </div>
                  </div>
                  <ul className="space-y-2 mb-6 flex-1">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-xs text-white/60">
                        <span className="text-accent mt-0.5 shrink-0">✓</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/login"
                    className={`w-full text-center text-sm font-semibold py-2.5 rounded-xl transition-all ${
                      plan.popular
                        ? "bg-accent text-bg-primary hover:bg-accent/90"
                        : "bg-white/[0.08] text-white hover:bg-white/[0.12] border border-white/[0.1]"
                    }`}
                  >
                    {plan.cta}
                  </Link>
                </div>
              </FadeIn>
            ))}
          </div>

          <FadeIn delay={120} className="mt-6 text-center">
            <p className="text-xs text-white/40 max-w-2xl mx-auto leading-relaxed">
              <span className="text-accent font-semibold">Viking IA</span> es un adicional opcional de $
              {formatearPrecio(IA_ADDON_PRECIO)}/mes: {IA_GENERACIONES_POR_PERIODO} generaciones de rutinas por período,
              sumadas al precio de tu plan y cobradas en el mismo pago.
            </p>
          </FadeIn>

          <FadeIn delay={200} className="mt-16 text-center">
            <div className="flex items-center justify-center gap-2 mb-3">
              <span className="text-white/40 text-sm">Pagos 100% seguros mediante</span>
              <span className="text-white font-semibold text-sm">Mercado Pago</span>
            </div>
            <p className="text-xs text-white/30 max-w-md mx-auto">
              Podés pagar con tarjetas de crédito, débito y todos los medios de pago disponibles en Mercado Pago.
            </p>
          </FadeIn>
        </div>
      </section>

      {/* ─── SECTION 8: TESTIMONIALS ─── */}
      <section className="py-24 sm:py-32 px-6 border-t border-white/[0.04]">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-16">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              Lo que opinan los entrenadores
            </h2>
            <p className="text-base sm:text-lg text-white/50 mt-4 max-w-2xl mx-auto">
              Entrenadores que ya profesionalizaron su forma de trabajar con Viking.
            </p>
          </FadeIn>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            {[
              { avatar: "ML", gradient: "bg-gradient-to-br from-accent/40 to-accent/10", name: "María L.", review: "La verdad me sorprendió. Me ahorra un montón de tiempo armando rutinas y gestionando a mis alumnos. Encima ellos tienen todo organizado. Está muy buena." },
              { avatar: "LM", gradient: "bg-gradient-to-br from-blue-500/30 to-purple-600/10", name: "Lucas M.", review: "Está buenísima. Antes manejaba todo por WhatsApp y Excel. Ahora tengo todo mucho más ordenado y mis alumnos encuentran todo al toque." },
              { avatar: "CR", gradient: "bg-gradient-to-br from-emerald-500/30 to-teal-600/10", name: "Carla R.", review: "Muy cómoda y práctica. Mis alumnos están re conformes y yo dejo de perder tiempo respondiendo siempre las mismas preguntas. La recomiendo." },
            ].map((t, i) => (
              <FadeIn key={t.name} delay={i * 100}>
                <div className="card h-full flex flex-col transition-all duration-300 hover:scale-[1.02]">
                  <div className="text-sm tracking-wider mb-4 text-[#f59e0b]">⭐⭐⭐⭐⭐</div>
                  <p className="text-sm sm:text-base text-white/70 leading-relaxed flex-1">
                    &ldquo;{t.review}&rdquo;
                  </p>
                  <div className="flex items-center gap-3 mt-6 pt-4 border-t border-white/[0.06]">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 ${t.gradient}`}>
                      {t.avatar}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{t.name}</p>
                      <p className="text-xs text-white/40">Entrenador Personal</p>
                    </div>
                  </div>
                </div>
              </FadeIn>
            ))}
          </div>
        </div>
      </section>

      {/* ─── SECTION 5: BENEFITS ─── */}
      <section className="py-24 sm:py-32 px-6 border-t border-white/[0.04]">
        <div className="max-w-6xl mx-auto">
          <FadeIn className="text-center mb-16">
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              Tu marca, en todo
            </h2>
            <p className="text-base sm:text-lg text-white/50 mt-4 max-w-2xl mx-auto">
              Una app, una web y una experiencia con tu nombre. Tus alumnos ven tu marca en cada detalle.
            </p>
          </FadeIn>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
            {benefits.map((b, i) => (
              <FadeIn key={b.title} delay={i * 100}>
                <div className="card h-full hover:bg-white/[0.06] transition-all duration-300">
                  <h3 className="text-lg sm:text-xl font-bold text-white mb-2">{b.title}</h3>
                  <p className="text-sm sm:text-base text-white/50 leading-relaxed">{b.desc}</p>
                </div>
              </FadeIn>
            ))}
          </div>
        </div>
      </section>

      {/* ─── SECTION 6: CTA ─── */}
      <section className="py-24 sm:py-32 px-6 border-t border-white/[0.04]">
        <FadeIn className="max-w-2xl mx-auto text-center">
          <h2 className="text-4xl sm:text-6xl font-extrabold text-white tracking-tight mb-4">
            Empezá gratis.
          </h2>
          <p className="text-lg sm:text-xl text-white/50 mb-10">
            Probá Viking gratis con hasta 2 alumnos y 3 rutinas.
          </p>
          <Link href="/login" className="btn-primary text-base sm:text-lg px-10 py-4 inline-block">
            Comenzar ahora
          </Link>
        </FadeIn>
      </section>

      {/* ─── LIGHTBOX ─── */}
      {lightbox && <Lightbox media={lightbox} onClose={() => setLightbox(null)} />}

      {/* ─── FOOTER ─── */}
      <footer className="border-t border-white/[0.06] py-8 md:py-10 px-4 md:px-8">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <img src="/Viking.png" alt="Viking" className="w-6 h-6 object-contain opacity-30" />
            <span className="text-white/20 text-xs">Viking Fit © {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="https://instagram.com/viking.app" target="_blank" rel="noopener noreferrer" className="text-white/30 hover:text-accent text-xs sm:text-sm transition-colors flex items-center gap-1.5">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
              @viking.app
            </a>
            <a href="mailto:fitviking8@gmail.com" className="text-white/30 hover:text-accent text-xs sm:text-sm transition-colors flex items-center gap-1.5">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
              fitviking8@gmail.com
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
