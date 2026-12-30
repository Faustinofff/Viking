"use client";
import { create } from "zustand";

/**
 * Estado de UI del módulo GYM que sobrevive al desmontaje de la página.
 *
 * Next.js desmonta el segmento `/dashboard/gym` al navegar a otra ruta y lo
 * vuelve a montar al regresar; el estado de React (`useState`) se pierde y la
 * página refetcha todo. Este store vive a nivel de módulo (no se desmonta con
 * el componente), por lo que conserva pestaña, DNI, búsqueda, filtros y los
 * datos ya cargados, evitando el "refresco" visual al volver.
 *
 * No es cache de autorización: cada ingreso sigue validándose en el backend.
 */

export type GymTab = "ingreso" | "socios" | "pagos" | "vencimientos" | "historial" | "login";

interface GymUiState {
  tab: GymTab;
  // Datos cargados (se conservan entre navegaciones; se refetchean vía reload).
  gymId: string | null;
  gymName: string | null;
  gymSlug: string | null;
  gymTimezone: string;
  brandName: string | null;
  brandLogoUrl: string | null;
  members: any[];
  payments: any[];
  due: any;
  entries: any;
  loaded: boolean;

  // Estados de interacción que también sobreviven al desmontaje.
  dni: string;
  paymentsSearch: string;
  membersSearch: string;
  membersFiltro: string;
  // Último resultado del control de ingreso y el instante en que se mostró
  // (para restaurar el temporizador de auto-ocultado al volver a la sección).
  lastResult: any | null;
  lastResultAt: number | null;

  setTab: (t: GymTab) => void;
  setDni: (v: string) => void;
  setPaymentsSearch: (v: string) => void;
  setMembersSearch: (v: string) => void;
  setMembersFiltro: (v: string) => void;
  setResult: (r: any | null) => void;
  clearResult: () => void;
  setGymData: (d: Partial<Pick<GymUiState, "gymId" | "gymName" | "gymSlug" | "gymTimezone" | "brandName" | "brandLogoUrl" | "members" | "payments" | "due" | "entries" | "loaded">>) => void;
  reset: () => void;
}

const initialState = {
  tab: "ingreso" as GymTab,
  gymId: null,
  gymName: null,
  gymSlug: null,
  gymTimezone: "America/Argentina/Buenos_Aires",
  brandName: null,
  brandLogoUrl: null,
  members: [] as any[],
  payments: [] as any[],
  due: null,
  entries: { entries: [], stats: { total_attempts: 0, allowed_count: 0, denied_count: 0, unique_members: 0 } },
  loaded: false,
  dni: "",
  paymentsSearch: "",
  membersSearch: "",
  membersFiltro: "todos",
  lastResult: null,
  lastResultAt: null,
};

export const useGymUiStore = create<GymUiState>((set) => ({
  ...initialState,
  setTab: (tab) => set({ tab }),
  setDni: (dni) => set({ dni }),
  setPaymentsSearch: (paymentsSearch) => set({ paymentsSearch }),
  setMembersSearch: (membersSearch) => set({ membersSearch }),
  setMembersFiltro: (membersFiltro) => set({ membersFiltro }),
  setResult: (lastResult) => set({ lastResult, lastResultAt: lastResult ? Date.now() : null }),
  clearResult: () => set({ lastResult: null, lastResultAt: null }),
  setGymData: (d) => set(d),
  reset: () => set({ ...initialState }),
}));
