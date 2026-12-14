"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { registrarAperturaEscaner, mostrarNovedadEscaner } from "@/lib/escaner-novedad";
import { ESCANER_TEST_EMAIL } from "@/lib/meal-log";
import ChatDialog from "@/components/chat";
import StudentBranding from "@/components/student-branding";
import { ThemeToggle, useThemeMode } from "@/components/theme-toggle";
import InstallHeaderButton from "@/components/install-prompt";

const NAV = [
  { href: "/alumno", label: "Inicio", icon: <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9.5 12 3l9 6.5V20a2 2 0 0 1-2 2h-5v-6h-4v6H5a2 2 0 0 1-2-2z"/></svg> },
  { href: "/alumno/entrenos", label: "Entrenos", icon: <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="10" width="4" height="4" rx="1"/><rect x="18" y="10" width="4" height="4" rx="1"/><rect x="6" y="11" width="12" height="2" rx="1"/></svg> },
  { href: "/alumno/nutricion", label: "Nutrición", icon: <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="14" r="5.5"/><path d="M12 8.5a3 3 0 0 0-3 3"/><path d="M12 8.5a3 3 0 0 1 3 3"/><line x1="12" y1="4" x2="12" y2="8.5"/><line x1="12" y1="4" x2="13.5" y2="5.5"/></svg> },
  { href: "/alumno/progreso", label: "Progreso", icon: <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6" rx="1"/><rect x="12" y="8" width="3" height="10" rx="1"/><rect x="17" y="5" width="3" height="13" rx="1"/></svg> },
];

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const usuario = useAppStore((s) => s.usuarioActual);
  const alumnos = useAppStore((s) => s.alumnos);
  const alumno = alumnos.find((a) => a.email === usuario?.email);
  const esCuentaPrueba = (usuario?.email ?? "").toLowerCase() === ESCANER_TEST_EMAIL;
  const [novedadEscaner, setNovedadEscaner] = useState(false);
  const { light: lightMode, toggle: toggleTheme } = useThemeMode();

  useEffect(() => {
    if (usuario?.rol === "alumno") {
      useAppStore.getState().syncStudentData();
    }
  }, [usuario?.id]);

  useEffect(() => {
    if (alumno?.id) registrarAperturaEscaner(alumno.id);
  }, [alumno?.id]);

  // Relee el estado de "novedad" al cambiar de sección: así el punto de la
  // barra desaparece apenas el alumno abre "Escanear mi comida".
  useEffect(() => {
    if (alumno?.id) setNovedadEscaner(mostrarNovedadEscaner(alumno.id));
    else setNovedadEscaner(false);
  }, [alumno?.id, pathname]);

  if (!usuario || usuario.rol !== "alumno") {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center">
        <div className="card text-center p-8">
          <p className="text-white/60 mb-4">No has iniciado sesión como alumno</p>
          <Link href="/login" className="btn-primary">Ir a Login</Link>
        </div>
      </div>
    );
  }

  const isActive = (href: string) => {
    if (href === "/alumno") return pathname === "/alumno";
    return pathname.startsWith(href);
  };

  return (
    <div className="h-screen bg-bg-primary flex flex-col">
      {/* Top bar */}
      <header className="shrink-0 flex items-center justify-between px-5 border-b border-white/[0.06]" style={{ paddingTop: "calc(0.5rem + env(safe-area-inset-top, 10px))", paddingBottom: "1rem" }}>
        <div className="flex items-center gap-2.5">
          <StudentBranding />
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <InstallHeaderButton className="px-2 sm:px-2.5" />
          <ThemeToggle light={lightMode} onToggle={toggleTheme} />
          <Link href="/alumno/agenda"
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg transition-all text-xs sm:text-sm ${
              pathname === "/alumno/agenda" || pathname.startsWith("/alumno/agenda") ? "bg-accent/10 text-accent" : "text-white/40 hover:text-white/70"
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="16" cy="16" r="2"/></svg>
            <span className="hidden sm:inline">Agenda</span>
          </Link>
          <Link href="/alumno/perfil" className="flex flex-col items-center gap-0.5 rounded-lg p-1 transition-all hover:bg-white/[0.04]">
            <div className="w-8 h-8 rounded-full bg-accent/20 flex items-center justify-center text-sm font-medium text-accent">
              {usuario.nombre[0]}
            </div>
            <span className="text-[10px] text-white/30 text-center">Perfil</span>
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 overflow-y-auto pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">{children}</main>

      {/* Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none" style={{ padding: "0 1.25rem max(calc(env(safe-area-inset-bottom, 0px) - 14px), 6px)" }}>
        <div className="pointer-events-auto mx-auto max-w-md">
          <div className="flex items-stretch overflow-hidden rounded-full bg-bg-secondary/65 backdrop-blur-2xl border border-white/[0.08] shadow-[0_10px_40px_rgba(0,0,0,0.45)] px-4 py-2">
            {NAV.map((item) => {
              const active = isActive(item.href);
              return (
                <Link key={item.href} href={item.href}
                  className="relative flex-1 flex flex-col items-center justify-center gap-1 min-w-0 py-1.5 rounded-full transition-transform duration-200 active:scale-90"
                >
                  <span className={`relative flex items-center justify-center w-12 h-8 rounded-full transition-all duration-300 ${active ? "bg-accent/15 scale-110" : ""}`}>
                    <span className={`transition-all duration-300 ${active ? "text-accent" : "text-white/35"}`}>{item.icon}</span>
                    {item.href === "/alumno/nutricion" && novedadEscaner && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center shadow-[0_0_8px_rgba(239,68,68,0.7)] animate-pulse">
                        1
                      </span>
                    )}
                  </span>
                  <span className={`text-[10px] font-semibold whitespace-nowrap transition-colors duration-300 ${active ? "text-accent" : "text-white/30"}`}>{item.label}</span>
                </Link>
              );
            })}
            <div className="flex-1 flex items-center justify-center min-w-0 py-1.5">
              <ChatDialog mobile />
            </div>
          </div>
        </div>
      </nav>
    </div>
  );
}
