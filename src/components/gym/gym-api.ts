"use client";
import { supabase } from "@/lib/supabase";

/** Helper único para todas las llamadas del módulo GYM con Bearer token real. */
export async function gymFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const { data: sesion } = await supabase.auth.getSession();
  const token = sesion.session?.access_token;
  if (!token) throw new Error("Sesión no iniciada. Volvé a ingresar.");
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `Error ${res.status}`);
  return data as T;
}

export function randomKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `gym_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}
