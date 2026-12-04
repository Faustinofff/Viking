import type { DiaRutina } from "@/lib/store";

export interface EjercicioCatalogoIA {
  id: string;
  nombre: string;
  grupoMuscular: string;
}

export interface DiaGeneradoIA {
  nombre?: string;
  diaSemana?: string;
  ejercicios?: Array<{
    ejercicioId?: string;
    series?: number;
    reps?: number;
    descansoSegundos?: number;
    notas?: string;
  }>;
}

export function mapearDiasIA(
  diasIA: DiaGeneradoIA[] | undefined | null,
  catalogo: EjercicioCatalogoIA[],
  tutoriales: Record<string, string> = {}
): DiaRutina[] {
  const cat = new Map(catalogo.map((e) => [e.id, e]));
  const now = Date.now();

  return (diasIA ?? [])
    .map((d, di) => {
      const ejercicios = (d?.ejercicios ?? [])
        .map((ej, ei) => {
          const base = cat.get(String(ej?.ejercicioId ?? ""));
          if (!base) return null;
          const s = Number(ej?.series) || 4;
          const r = Number(ej?.reps) || 10;
          const ds = Number(ej?.descansoSegundos) || 120;
          const notas = typeof ej?.notas === "string" ? ej.notas : "";
          return {
            id: `ej_${now}_${di}_${ei}`,
            ejercicioId: base.id,
            ejercicioNombre: base.nombre,
            grupoMuscular: base.grupoMuscular,
            series: s,
            reps: r,
            descansoSegundos: ds,
            notas,
            videoUrl: tutoriales[base.id] ?? "",
            seriesPorSemana: [s, s, s, s],
            repsPorSemana: [r, r, r, r],
            descansoPorSemana: [ds, ds, ds, ds],
            notasPorSemana: [notas, "", "", ""],
          };
        })
        .filter(Boolean) as DiaRutina["ejercicios"];

      return {
        id: `d_${now}_${di}`,
        nombre: String(d?.nombre ?? "").trim() || `Día ${di + 1}`,
        diaSemana: d?.diaSemana as DiaRutina["diaSemana"],
        ejercicios,
      } as DiaRutina;
    })
    .filter((d) => d.ejercicios.length > 0);
}
