"use client";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { gymFetch } from "./gym-api";

interface Props {
  slug: string | null;
  gymName: string;
  brandName: string | null;
  brandLogoUrl: string | null;
  onSlugChange: (slug: string) => void;
}

function siteOrigin(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
  if (configured) return configured;
  if (typeof window !== "undefined") return window.location.origin;
  return "https://viking.fit";
}

export default function GymLoginPanel({ slug, gymName, brandName, brandLogoUrl, onSlugChange }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [editSlug, setEditSlug] = useState(false);
  const [slugInput, setSlugInput] = useState(slug ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  useEffect(() => {
    setSlugInput(slug ?? "");
  }, [slug]);

  // Se resuelve el origen en cliente para no mezclar dominios de preview/producción.
  useEffect(() => {
    if (!slug) { setUrl(null); setQrDataUrl(null); return; }
    const fullUrl = `${siteOrigin()}/g/${encodeURIComponent(slug)}`;
    setUrl(fullUrl);
    QRCode.toDataURL(fullUrl, {
      width: 1024,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null));
  }, [slug]);

  const copyLink = useCallback(async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setError("No se pudo copiar el enlace. Copialo manualmente del campo.");
    }
  }, [url]);

  const downloadQr = useCallback(() => {
    if (!qrDataUrl || !slug) return;
    const a = document.createElement("a");
    a.href = qrDataUrl;
    a.download = `viking-${slug}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, [qrDataUrl, slug]);

  const saveSlug = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setOk(false);
    try {
      const data = await gymFetch<{ slug: string }>("/api/gym/slug", {
        method: "PATCH",
        body: JSON.stringify({ slug: slugInput }),
      });
      onSlugChange(data.slug);
      setSlugInput(data.slug);
      setEditSlug(false);
      setOk(true);
      setTimeout(() => setOk(false), 2500);
    } catch (err: any) {
      setError(err?.message ?? "No se pudo guardar el identificador");
    } finally {
      setSaving(false);
    }
  }, [slugInput, onSlugChange]);

  const displayName = brandName || gymName || "Gimnasio";

  return (
    <div className="space-y-6">
      <div className="card p-5 md:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-white">Acceso exclusivo de socios</h2>
          <p className="text-sm text-white/45 mt-1">
            Compartí este enlace o el QR para que tus socios accedan y se vinculen automáticamente a {displayName}.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>
        )}
        {ok && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm">
            Identificador actualizado.
          </div>
        )}

        <div>
          <label className="label block mb-1.5">Link de acceso del gimnasio</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              readOnly
              value={url ?? "Generando enlace…"}
              className="input flex-1 font-mono text-xs sm:text-sm"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              onClick={copyLink}
              disabled={!url}
              className="btn-primary shrink-0 disabled:opacity-40"
            >
              {copied ? "✓ Copiado" : "Copiar enlace"}
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-white/[0.06]">
          {!editSlug ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-white/40">
                Identificador público: <span className="font-mono text-white/70">{slug ?? "pendiente"}</span>
              </div>
              <button
                type="button"
                onClick={() => { setEditSlug(true); setError(null); }}
                className="text-xs text-accent hover:underline"
              >
                Personalizar identificador
              </button>
            </div>
          ) : (
            <form onSubmit={saveSlug} className="space-y-2">
              <label className="label block">Identificador público (letras minúsculas, números y guiones)</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex items-center flex-1 rounded-xl bg-white/[0.04] border border-white/10 overflow-hidden">
                  <span className="px-3 text-xs text-white/35 font-mono whitespace-nowrap">/g/</span>
                  <input
                    value={slugInput}
                    onChange={(e) => setSlugInput(e.target.value)}
                    placeholder="reygimnasio"
                    className="w-full bg-transparent py-2.5 pr-3 text-sm text-white outline-none font-mono"
                    required
                    autoFocus
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={saving} className="btn-primary disabled:opacity-40">
                    {saving ? "Guardando…" : "Guardar"}
                  </button>
                  <button type="button" onClick={() => setEditSlug(false)} className="btn-secondary">
                    Cancelar
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Vista previa prolija del QR, lista para imprimir */}
      <div className="card p-5 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white">Código QR</h2>
            <p className="text-sm text-white/45 mt-1">Apuntá la cámara para abrir el acceso de socios.</p>
          </div>
          <button
            type="button"
            onClick={downloadQr}
            disabled={!qrDataUrl}
            className="btn-primary shrink-0 disabled:opacity-40"
          >
            Descargar QR
          </button>
        </div>

        <div className="flex justify-center">
          <div className="w-full max-w-xs rounded-3xl bg-white text-zinc-900 p-6 flex flex-col items-center text-center shadow-xl shadow-black/40">
            <div className="w-16 h-16 rounded-2xl bg-zinc-100 flex items-center justify-center overflow-hidden mb-3">
              {brandLogoUrl ? (
                <img src={brandLogoUrl} alt={displayName} className="w-14 h-14 object-contain" />
              ) : (
                <span className="text-2xl font-black text-zinc-800">{displayName.charAt(0).toUpperCase()}</span>
              )}
            </div>
            <p className="text-base font-extrabold tracking-tight leading-tight">{displayName}</p>
            <p className="text-[11px] uppercase tracking-widest text-zinc-500 mt-1">Acceso de socios</p>

            <div className="mt-5 w-full aspect-square rounded-2xl bg-white border border-zinc-200 p-3 flex items-center justify-center">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Código QR de acceso" className="w-full h-full object-contain" />
              ) : (
                <div className="w-8 h-8 border-2 border-zinc-300 border-t-transparent rounded-full animate-spin" />
              )}
            </div>

            <p className="text-[11px] text-zinc-500 mt-4 break-all">{url ?? ""}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
