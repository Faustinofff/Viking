"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAppStore } from "@/lib/store";
import { PLANES_TIER, esCoachGratuito } from "@/lib/data";
import {
  IA_ADDON_PRECIO,
  IA_GENERACIONES_POR_PERIODO,
  formatearPrecio,
  planSuscripcionPorId,
  precioMuestraMensual,
} from "@/lib/experimental";
import { supabase } from "@/lib/supabase";
import { EtiquetaPromo, PrecioReferencia } from "@/components/plan-promocion";
import {
  SelectorModalidadRutinas,
  leerModalidadGuardada,
  modalidadDesdeBooleano,
} from "@/components/selector-modalidad-rutinas";

interface EstadoIA {
  acceso: boolean;
  configurado?: boolean;
  motivo?: string;
  total?: number;
  usadas?: number;
  disponibles?: number;
  renovacion?: string | null;
  periodo_fin?: string | null;
  generaciones_por_periodo?: number;
}

export default function PlanesPremiumPage() {
  const usuarioActual = useAppStore((s) => s.usuarioActual);
  const premium = useAppStore((s) => s.premium);
  const cargarSuscripcion = useAppStore((s) => s.cargarSuscripcion);
  const esGratuito = esCoachGratuito(usuarioActual?.email);
  const esCoach = usuarioActual?.rol === "coach";
  const [ia, setIa] = useState<EstadoIA | null>(null);
  const [sumarIA, setSumarIA] = useState(false);

  useEffect(() => {
    cargarSuscripcion();
  }, [cargarSuscripcion]);

  // Misma preferencia que usa la landing: manual por defecto, IA si se eligió antes.
  useEffect(() => {
    setSumarIA(leerModalidadGuardada() === "ia");
  }, []);

  useEffect(() => {
    if (!esCoach) return;
    let cancelado = false;
    (async () => {
      try {
        const { data: sesion } = await supabase.auth.getSession();
        const token = sesion.session?.access_token;
        if (!token) return;
        const res = await fetch("/api/routines/generate/usage", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (res.ok && !cancelado) setIa(await res.json());
      } catch {
        // Sin estado de IA: se muestra el CTA del adicional.
      }
    })();
    return () => { cancelado = true; };
  }, [esCoach]);

  // Si ya tiene el adicional, los links a los planes deben conservarlo:
  // cambiar de plan sin marcar IA lo quitaría en el próximo período.
  useEffect(() => {
    if (ia?.acceso === true) setSumarIA(true);
  }, [ia?.acceso]);

  const expiracion = premium ? new Date(premium.premiumExpiresAt) : null;
  const activo = expiracion && expiracion > new Date();
  const diasRestantes = expiracion
    ? Math.ceil((expiracion.getTime() - Date.now()) / 86400000)
    : 0;
  const porVencer = activo && diasRestantes <= 7;

  const iaActivo = ia?.acceso === true;
  const iaTotal = ia?.total ?? ia?.generaciones_por_periodo ?? IA_GENERACIONES_POR_PERIODO;
  const iaUsadas = Math.max(0, Number(ia?.usadas ?? 0));
  const iaDisponibles = Math.max(0, Number(ia?.disponibles ?? iaTotal - iaUsadas));
  const iaRenovacion = ia?.renovacion ?? ia?.periodo_fin ?? null;
  const iaPct = iaTotal > 0 ? Math.min(Math.round((iaUsadas / iaTotal) * 100), 100) : 0;
  const hrefPlan = (planId: string) =>
    `/experimental/subscription?plan=${planId}${sumarIA ? "&ia=1" : ""}`;

  const descripcionDe = (planId: string) =>
    planId === "viking"
      ? "Funciones esenciales para entrenar a tus alumnos"
      : planId === "viking_marca"
        ? "Todo lo de Viking + tu marca personalizada"
        : "Todo lo de Viking Marca + página web profesional";

  const caracteristicasDe = (planId: string) =>
    planId === "viking"
      ? ["Gestión de alumnos", "Rutinas y ejercicios", "Videos e indicaciones", "Series, repeticiones y descansos", "Nutrición", "Seguimiento del progreso", "Viking IA"]
      : planId === "viking_marca"
        ? ["Todo lo incluido en Viking", "Logo personalizado", "Nombre e identidad personalizada", "Experiencia del alumno con tu marca", "Ícono personalizado de la app en el celular del alumno"]
        : ["Todo lo incluido en Viking Marca", "Página web profesional personalizada", "Espacio para presentar tus servicios", "Presencia online profesional"];

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-white tracking-tight">Planes Premium</h1>
        <p className="text-white/40 mt-1">Accedé a funciones avanzadas para potenciar tu negocio fitness.</p>
      </div>

      {esGratuito ? (
        <div className="card border border-green-500/20 bg-green-500/5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-green-500/20 flex items-center justify-center text-green-400 font-bold text-lg">✓</div>
            <div>
              <p className="text-lg font-bold text-white">Acceso gratuito vitalicio</p>
              <p className="text-sm text-white/50">No necesitás contratar ningún plan. Tenés acceso completo al sistema.</p>
            </div>
          </div>
        </div>
      ) : premium ? (
        <div className={`card border ${activo ? "border-accent/20 bg-accent/5" : "border-red-500/20 bg-red-500/5"}`}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-white/40">Estado de suscripción</p>
              {activo ? (
                <>
                  <p className="text-lg font-bold text-white mt-1">Plan {premium.planName}</p>
                  <p className="text-sm text-white/50">
                    Vence: {expiracion?.toLocaleDateString("es-AR")} &middot; {diasRestantes} días restantes
                  </p>
                  {porVencer && <p className="text-sm text-yellow-400 mt-1">⚠ Tu plan vence pronto</p>}
                </>
              ) : (
                <>
                  <p className="text-lg font-bold text-red-400 mt-1">❌ Plan vencido</p>
                  <p className="text-sm text-white/50">Vencido el {expiracion?.toLocaleDateString("es-AR")}</p>
                </>
              )}
            </div>
            {activo && (
              <Link href="/experimental/subscription" className="text-xs text-white/40 hover:text-white/60 shrink-0">
                Gestionar suscripción →
              </Link>
            )}
          </div>
        </div>
      ) : null}

      {esCoach && !esGratuito && (
        <div className="card border border-accent/20 bg-accent/[0.04] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-base font-bold text-white">Adicional Viking IA</p>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  iaActivo ? "bg-accent/20 text-accent" : "bg-white/[0.06] text-white/40"
                }`}>
                  {iaActivo ? "Activo" : "Opcional"}
                </span>
              </div>
              <p className="text-sm text-white/50 mt-1">
                Generá rutinas con IA a partir de tu biblioteca de ejercicios.{" "}
                <b className="text-white/70">{IA_GENERACIONES_POR_PERIODO} generaciones por período</b>.
              </p>
              <p className="text-xs text-white/35 mt-1">
                ${formatearPrecio(IA_ADDON_PRECIO)} / mes, sumado al precio de tu plan. Se cobra en el mismo pago.
              </p>
              <p className="text-[11px] text-white/45 mt-2 leading-relaxed">
                <span className="text-white/65">Importante:</span> este complemento es distinto del asistente de IA para consultas, que ya está incluido en todos los planes.
              </p>
            </div>
          </div>

          {iaActivo ? (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-white/60">{iaUsadas} de {iaTotal} generaciones usadas</span>
                <span className={iaDisponibles <= 0 ? "text-red-400" : "text-accent"}>
                  {iaDisponibles} disponible{iaDisponibles === 1 ? "" : "s"}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full rounded-full ${iaDisponibles <= 0 ? "bg-red-400" : "bg-accent"}`}
                  style={{ width: `${iaPct}%` }}
                />
              </div>
              <p className="text-[10px] text-white/35">
                {iaRenovacion
                  ? `Se renueva el ${new Date(iaRenovacion).toLocaleDateString("es-AR")} con tu próximo pago confirmado.`
                  : "Se renueva con tu próximo pago confirmado."}
              </p>
              <Link href="/dashboard/rutinas" className="inline-block text-[11px] text-accent hover:underline pt-0.5">
                Crear una rutina con IA →
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] text-white/35">
                {sumarIA
                  ? `Se suma al plan que elijas: +$${formatearPrecio(IA_ADDON_PRECIO)} / mes.`
                  : "Elegí «Rutinas con IA» arriba para sumarlo al plan que elijas."}
              </span>
              {sumarIA && (
                <Link href="/experimental/subscription?ia=1" className="text-[11px] text-accent hover:underline ml-auto">
                  Continuar con Viking IA →
                </Link>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/40 mb-3">
          Elegí la modalidad de rutinas
        </p>
        <SelectorModalidadRutinas
          modalidad={modalidadDesdeBooleano(sumarIA)}
          onChange={(m) => setSumarIA(m === "ia")}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {PLANES_TIER.map((plan) => {
          const sub = planSuscripcionPorId(plan.id);
          if (!sub) return null;
          const descripcion = descripcionDe(plan.id);
          const caracteristicas = caracteristicasDe(plan.id);
          const precioMostrado = precioMuestraMensual(sub, sumarIA);
          return (
            <div key={plan.id} className="card flex flex-col relative overflow-hidden transition-all hover:border-accent/30 hover:shadow-lg hover:shadow-accent/5">
              {plan.destacado && (
                <div className="absolute top-0 right-0">
                  <div className="bg-accent text-bg-primary text-[10px] font-bold px-3 py-1 rounded-bl-xl">{plan.destacado}</div>
                </div>
              )}
              <div className="flex-1">
                <h3 className="text-lg font-bold text-white">{plan.nombre}</h3>
                <p className="text-sm text-white/40 mt-0.5">{descripcion}</p>
                <p className="mt-3">
                  <span className="text-3xl font-extrabold text-white">${formatearPrecio(precioMostrado)}</span>
                  <span className="text-sm text-white/40 ml-1">/ mes</span>
                  <EtiquetaPromo className="ml-2 align-middle" />
                </p>
                {sumarIA && (
                  <p className="text-[11px] text-accent">${formatearPrecio(sub.precioMuestra)} plan + ${formatearPrecio(IA_ADDON_PRECIO)} Viking IA</p>
                )}
                <div className="mt-0.5 text-xs text-white/30">
                  <PrecioReferencia precio={precioMostrado} />
                </div>
                <p className="text-xs text-white/30 mt-1">Se cobra solo todos los meses. Podés cancelar cuando quieras.</p>
                <div className="mt-4 border-t border-white/[0.06] pt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 mb-2">Incluye</p>
                  <ul className="space-y-1.5">
                    {caracteristicas.filter((f) => sumarIA || f !== "Viking IA").map((f) => (
                      <li key={f} className="flex items-start gap-2 text-xs text-white/60">
                        <span className="text-accent mt-0.5 shrink-0">✓</span>
                        <span>{f}</span>
                      </li>
                    ))}
                    {sumarIA && (
                      <li className="flex items-start gap-2 text-xs text-accent">
                        <span className="mt-0.5 shrink-0">✓</span>
                        <span>Viking IA ({IA_GENERACIONES_POR_PERIODO} generaciones / mes)</span>
                      </li>
                    )}
                  </ul>
                </div>
              </div>
              <Link
                href={hrefPlan(plan.id)}
                className="mt-4 w-full py-2.5 rounded-xl text-sm font-medium text-center bg-accent text-bg-primary hover:bg-accent/90 active:scale-[0.98] transition-all"
              >
                Suscribirme por ${formatearPrecio(precioMostrado)} / mes
              </Link>
            </div>
          );
        })}
      </div>

      <div className="card bg-white/[0.02] border border-white/5">
        <p className="text-xs text-white/30 leading-relaxed">
          Pago mensual recurrente procesado de forma segura por Mercado Pago. En el checkout el importe aparece redondeado
          (${formatearPrecio(planSuscripcionPorId("viking")!.precioCobro)}, $
          {formatearPrecio(planSuscripcionPorId("viking_marca")!.precioCobro)} o $
          {formatearPrecio(planSuscripcionPorId("viking_marca_web")!.precioCobro)} según el plan)
          {sumarIA ? `, más $${formatearPrecio(IA_ADDON_PRECIO)} de Viking IA` : ""}.
        </p>
      </div>
    </div>
  );
}