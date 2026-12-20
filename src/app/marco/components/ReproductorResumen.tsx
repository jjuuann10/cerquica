"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { AutoRecap } from "@/lib/recap-logic";

interface ReproductorResumenProps {
  recap: AutoRecap;
  senderName: string;
  r2PublicUrl: string;
  onClose: () => void;
}

const PHOTO_DURATION_MS = 5500;
const NOTE_DURATION_MS = 6500;

function formatSlideDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function ReproductorResumen({
  recap,
  senderName,
  r2PublicUrl,
  onClose,
}: ReproductorResumenProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [muted, setMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const total = recap.memories.length;
  const current = recap.memories[index] ?? null;

  const goNext = useCallback(() => {
    if (index + 1 >= total) {
      setFinished(true);
      setPaused(true);
    } else {
      setIndex((i) => i + 1);
    }
  }, [index, total]);

  const goPrev = useCallback(() => {
    setFinished(false);
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  const handleRestart = () => {
    setIndex(0);
    setFinished(false);
    setPaused(false);
  };

  // Auto-advance timer for photos and notes
  useEffect(() => {
    if (paused || finished || !current || current.type === "video") return;
    const ms = current.type === "note" ? NOTE_DURATION_MS : PHOTO_DURATION_MS;
    const id = setTimeout(goNext, ms);
    return () => clearTimeout(id);
  }, [paused, finished, current, goNext]);

  // Sync video play/pause & mute state
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !current || current.type !== "video") return;
    el.muted = muted;
    if (paused) {
      el.pause();
    } else {
      el.play().catch(() => {
        // Fallback if browser blocks unmuted autoplay
        el.muted = true;
        setMuted(true);
        el.play().catch(() => {});
      });
    }
  }, [paused, muted, current]);

  if (!current) return null;

  const mediaUrl = current.mediaKey ? `${r2PublicUrl}/${current.mediaKey}` : "";
  const thumbUrl = current.thumbKey ? `${r2PublicUrl}/${current.thumbKey}` : null;
  const isPortrait = Boolean(current.width && current.height && current.height > current.width);

  return (
    <div
      role="dialog"
      aria-label={`Resumen: ${recap.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-canvas text-paper select-none"
    >
      {/* Top segmented progress bar + controls */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-canvas/85 via-canvas/45 to-transparent px-5 pb-8 pt-4">
        <div className="flex gap-1.5">
          {recap.memories.map((m, i) => (
            <div
              key={m.id}
              className="h-1 flex-1 overflow-hidden rounded-full bg-paper/25"
            >
              <div
                className={`h-full rounded-full bg-paper transition-all duration-500 ${
                  i < index || finished
                    ? "w-full"
                    : i === index
                      ? "w-full opacity-90"
                      : "w-0"
                }`}
              />
            </div>
          ))}
        </div>

        <div className="pointer-events-auto mt-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.2em] text-gold">
              <Sparkles className="h-3.5 w-3.5" />
              {recap.kind === "trip"
                ? "Resumen de viaje"
                : recap.kind === "month"
                  ? "Resumen del mes"
                  : "Resumen automático"}
            </p>
            <h2 className="truncate font-serif text-xl italic text-paper md:text-2xl">
              {recap.title}
            </h2>
            <p className="truncate text-xs text-paper/70">
              {recap.subtitle} · {Math.min(index + 1, total)} / {total}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {current.type === "video" && !finished && (
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? "Activar sonido" : "Silenciar"}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-canvas/60 text-paper backdrop-blur hover:bg-canvas/80"
              >
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5 text-accent" />}
              </button>
            )}

            {!finished && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? "Reanudar resumen" : "Pausar resumen"}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-canvas/60 text-paper backdrop-blur hover:bg-canvas/80"
              >
                {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar resumen"
              className="flex h-12 w-12 items-center justify-center rounded-full bg-canvas/60 text-paper backdrop-blur hover:bg-canvas/80"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main slide canvas */}
      <div className="relative flex-1 overflow-hidden">
        {finished ? (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#261E1D_0%,#161211_75%)] px-6 text-center">
            <Sparkles className="mb-4 h-10 w-10 text-gold" />
            <h3 className="font-serif text-3xl italic text-paper md:text-4xl">{recap.title}</h3>
            <p className="mt-2 text-base text-paper/70">
              {total === 1 ? "1 recuerdo revivido" : `${total} recuerdos revividos`}
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleRestart}
                className="flex min-h-14 items-center gap-2 rounded-full bg-accent px-7 text-base font-semibold text-paper transition hover:bg-accent-dark active:scale-95"
              >
                <RotateCcw className="h-5 w-5" />
                Volver a ver
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-14 rounded-full bg-paper/10 px-7 text-base font-medium text-paper transition hover:bg-paper/20 active:scale-95"
              >
                Volver a la galería
              </button>
            </div>
          </div>
        ) : current.type === "note" ? (
          <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_center,#241C1B_0%,#161211_80%)] p-8 pt-28">
            <article className="w-full max-w-2xl rounded-3xl border border-paper-border bg-paper p-9 text-ink shadow-2xl md:p-12">
              {current.location && (
                <p className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">
                  <MapPin className="h-3.5 w-3.5 text-accent" />
                  {current.location}
                </p>
              )}
              <p className="whitespace-pre-line font-serif text-2xl leading-relaxed italic text-ink md:text-3xl">
                {current.caption}
              </p>
              <div className="mt-8 flex items-center justify-between text-sm text-ink-muted">
                <span>{formatSlideDate(current.createdAt)}</span>
                <span className="font-serif text-xl italic text-accent">— {senderName}</span>
              </div>
            </article>
          </div>
        ) : (
          <div className="relative h-full w-full overflow-hidden bg-canvas">
            {current.type === "photo" && mediaUrl && (
              <>
                {isPortrait && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaUrl}
                    crossOrigin="anonymous"
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-2xl"
                  />
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={current.id}
                  src={mediaUrl}
                  crossOrigin="anonymous"
                  alt={current.caption ?? recap.title}
                  className={`relative z-10 h-full w-full ${
                    isPortrait ? "object-contain" : "object-cover"
                  } ${paused ? "" : "animate-ken-burns"}`}
                />
              </>
            )}

            {current.type === "video" && (
              <video
                ref={videoRef}
                key={current.id}
                src={mediaUrl}
                poster={thumbUrl ?? undefined}
                autoPlay
                playsInline
                muted={muted}
                onEnded={goNext}
                onError={goNext}
                className="relative z-10 h-full w-full object-contain"
              />
            )}

            {/* Compact caption on bottom-right corner over feathered dark shading */}
            {(current.caption || current.location) && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-[15]"
                  style={{
                    background:
                      "radial-gradient(ellipse 48% 36% at 100% 100%, rgba(12,9,8,0.78) 0%, rgba(12,9,8,0.38) 52%, rgba(12,9,8,0) 100%)",
                  }}
                />
                <div className="pointer-events-none absolute bottom-3.5 right-4 z-20 max-w-[78%] text-right sm:bottom-5 sm:right-5 sm:max-w-[58%] lg:bottom-7 lg:right-7 lg:max-w-md">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-5 -inset-y-3 -z-10 rounded-3xl bg-canvas/70 blur-xl"
                  />
                  {current.caption && (
                    <p className="font-serif text-base leading-snug text-paper [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_2px_12px_rgba(0,0,0,0.85)] sm:text-lg lg:text-2xl">
                      {current.caption}
                    </p>
                  )}
                  <p className="mt-0.5 text-[11px] font-medium tracking-wide text-paper/85 [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_1px_8px_rgba(0,0,0,0.85)] sm:text-xs lg:text-sm">
                    {[current.location, formatSlideDate(current.createdAt)].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        {/* Touch-friendly prev/next side controls */}
        {!finished && total > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              disabled={index === 0}
              aria-label="Recuerdo anterior"
              className="absolute left-3 top-1/2 z-20 flex h-14 w-14 -translate-y-1/2 items-center justify-center rounded-full bg-canvas/45 text-paper/90 backdrop-blur transition hover:bg-canvas/70 disabled:opacity-25"
            >
              <ChevronLeft className="h-7 w-7" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Siguiente recuerdo"
              className="absolute right-3 top-1/2 z-20 flex h-14 w-14 -translate-y-1/2 items-center justify-center rounded-full bg-canvas/45 text-paper/90 backdrop-blur transition hover:bg-canvas/70"
            >
              <ChevronRight className="h-7 w-7" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
