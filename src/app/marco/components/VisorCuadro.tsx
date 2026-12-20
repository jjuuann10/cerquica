"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Volume2, VolumeX } from "lucide-react";
import type { MemoryRecord } from "@/db/repository";
import { formatMemoryMetaDate } from "@/lib/date-utils";

interface VisorCuadroProps {
  memory: MemoryRecord;
  senderName: string;
  r2PublicUrl: string;
  isOffline: boolean;
  videoUnmuted: boolean;
  onToggleVideoSound: () => void;
  onVideoEnded: () => void;
  onVideoError: () => void;
}

function formatNoteDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function VisorCuadro({
  memory,
  senderName,
  r2PublicUrl,
  isOffline,
  videoUnmuted,
  onToggleVideoSound,
  onVideoEnded,
  onVideoError,
}: VisorCuadroProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoErrorHint, setVideoErrorHint] = useState<string | null>(null);

  useEffect(() => {
    setVideoFailed(false);
    setVideoErrorHint(null);
  }, [memory.id]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || memory.type !== "video") return;
    el.muted = !videoUnmuted;
    if (videoUnmuted) {
      el.currentTime = 0;
      el.play().catch(() => {});
    }
  }, [videoUnmuted, memory.id, memory.type]);

  const effectiveAuthor = memory.authorName?.trim() || senderName;

  if (memory.type === "note") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_center,#241C1B_0%,#161211_80%)] p-8">
        <article className="w-full max-w-2xl rounded-3xl border border-paper-border bg-paper p-10 text-ink shadow-2xl md:p-14">
          {memory.location && (
            <p className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">
              <MapPin className="h-3.5 w-3.5 text-accent" />
              {memory.location}
            </p>
          )}
          <p className="whitespace-pre-line font-serif text-3xl leading-relaxed italic text-ink md:text-4xl">
            {memory.caption}
          </p>
          <div className="mt-10 flex items-center justify-between text-sm text-ink-muted">
            <span>{formatNoteDate(memory.createdAt)}</span>
            <span className="font-serif text-2xl italic text-accent">— {effectiveAuthor}</span>
          </div>
        </article>
      </div>
    );
  }

  const mediaUrl = memory.mediaKey ? `${r2PublicUrl}/${memory.mediaKey}` : "";
  const thumbUrl = memory.thumbKey ? `${r2PublicUrl}/${memory.thumbKey}` : null;
  const isPortrait = Boolean(memory.width && memory.height && memory.height > memory.width);
  const showAuthorInMeta = Boolean(memory.authorName?.trim() && memory.authorName.trim() !== senderName);
  const metaLine = [
    showAuthorInMeta ? memory.authorName?.trim() : null,
    memory.location,
    formatMemoryMetaDate(memory.createdAt),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas">
      {memory.type === "photo" && mediaUrl && (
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
            src={mediaUrl}
            crossOrigin="anonymous"
            alt={memory.caption ?? "Recuerdo"}
            className={`relative z-10 h-full w-full transition-opacity duration-700 ${
              isPortrait ? "object-contain" : "object-cover"
            }`}
          />
        </>
      )}

      {memory.type === "video" && (
        <>
          {videoFailed && thumbUrl ? (
            <div className="relative flex h-full w-full items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbUrl} crossOrigin="anonymous" alt={memory.caption ?? "Vídeo"} className="h-full w-full object-cover opacity-70" />
              <span className="absolute max-w-md rounded-2xl bg-canvas/85 px-5 py-2.5 text-center text-sm text-paper backdrop-blur">
                {isOffline ? "Vídeo disponible con Wi-Fi" : (videoErrorHint ?? "No se pudo reproducir el vídeo")}
              </span>
            </div>
          ) : (
            <video
              ref={videoRef}
              key={memory.id}
              src={mediaUrl}
              poster={thumbUrl ?? undefined}
              autoPlay
              loop={!videoUnmuted}
              muted={!videoUnmuted}
              playsInline
              onEnded={() => {
                if (videoUnmuted) onVideoEnded();
              }}
              onError={(e) => {
                const code = e.currentTarget.error?.code;
                const maxEdge = Math.max(memory.width ?? 0, memory.height ?? 0);
                const is4k = maxEdge > 2048;
                const isMov = memory.mimeType === "video/quicktime" || memory.mediaKey?.toLowerCase().endsWith(".mov");
                if (is4k && (code === 3 || code === 4 || !code)) {
                  setVideoErrorHint("Vídeo en 4K no soportado por esta pantalla (súbelo en 1080p MP4)");
                } else if (isMov && (code === 3 || code === 4 || !code)) {
                  setVideoErrorHint("Formato .mov no compatible en esta pantalla (súbelo en MP4)");
                } else {
                  setVideoErrorHint("No se pudo reproducir el vídeo");
                }
                setVideoFailed(true);
                onVideoError();
              }}
              onClick={(e) => {
                e.stopPropagation();
                onToggleVideoSound();
              }}
              className="relative z-10 h-full w-full object-contain"
            />
          )}

          {/* Discreet audio badge on video */}
          {!videoFailed && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleVideoSound();
              }}
              aria-label={videoUnmuted ? "Silenciar vídeo" : "Escuchar vídeo"}
              className="absolute left-5 top-5 z-20 inline-flex min-h-12 items-center gap-2 rounded-full bg-canvas/60 px-4 text-sm text-paper/90 backdrop-blur transition hover:bg-canvas/80"
            >
              {videoUnmuted ? <Volume2 className="h-5 w-5 text-accent" /> : <VolumeX className="h-5 w-5" />}
              <span>{videoUnmuted ? "Con sonido" : "Toca para escuchar"}</span>
            </button>
          )}
        </>
      )}

      {/* Compact caption on bottom-right corner over feathered dark shading (no solid box) */}
      {(memory.caption || metaLine) && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[15]"
            style={{
              background:
                "radial-gradient(ellipse 48% 36% at 100% 100%, rgba(12,9,8,0.78) 0%, rgba(12,9,8,0.38) 52%, rgba(12,9,8,0) 100%)",
            }}
          />
          <div className="pointer-events-none absolute bottom-3.5 right-4 z-20 max-w-[78%] text-right sm:bottom-4 sm:right-5 sm:max-w-[58%] lg:bottom-6 lg:right-7 lg:max-w-md">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-5 -inset-y-3 -z-10 rounded-3xl bg-canvas/70 blur-xl"
            />
            {memory.caption && (
              <p className="font-serif text-base leading-snug text-paper [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_2px_12px_rgba(0,0,0,0.85)] sm:text-lg lg:text-2xl">
                {memory.caption}
              </p>
            )}
            {metaLine && (
              <p className="mt-0.5 text-[11px] font-medium tracking-wide text-paper/85 [text-shadow:0_1px_3px_rgba(0,0,0,0.95),0_1px_8px_rgba(0,0,0,0.85)] sm:text-xs lg:text-sm">
                {metaLine}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
