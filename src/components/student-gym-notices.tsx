"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatFechaCorta } from "@/lib/gym";

interface GymNotice {
  id: string;
  title: string;
  body: string;
  notif_type: string;
  due_date: string | null;
  created_at: string;
}

/** Avisos reales de vencimiento escritos por pg_cron en `notifications`. */
export default function StudentGymNotices() {
  const [notices, setNotices] = useState<GymNotice[]>([]);

  useEffect(() => {
    let activo = true;
    supabase
      .from("notifications")
      .select("id, title, body, notif_type, due_date, created_at")
      .in("notif_type", ["gym_due_soon", "gym_due_overdue"])
      .order("created_at", { ascending: false })
      .limit(5)
      .then(({ data, error }) => {
        if (activo && !error) setNotices((data ?? []) as GymNotice[]);
      });
    return () => { activo = false; };
  }, []);

  if (!notices.length) return null;

  return (
    <div className="space-y-2" aria-label="Avisos de cuota">
      {notices.map((n) => (
        <div
          key={n.id}
          className={`card p-3.5 border ${
            n.notif_type === "gym_due_overdue"
              ? "border-red-500/25 bg-red-500/[0.06]"
              : "border-blue-500/25 bg-blue-500/[0.06]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className={`text-sm font-semibold ${n.notif_type === "gym_due_overdue" ? "text-red-400" : "text-blue-400"}`}>
              {n.title}
            </p>
            {n.due_date && <span className="text-[11px] text-white/40 shrink-0">Vence {formatFechaCorta(n.due_date)}</span>}
          </div>
          <p className="text-xs text-white/60 mt-1 leading-relaxed">{n.body}</p>
        </div>
      ))}
    </div>
  );
}
