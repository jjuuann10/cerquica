"use client";

import { useState } from "react";
import { Check, Gift, MapPin, Sparkles } from "lucide-react";
import { CerquicaWordmark } from "@/components/CerquicaBrand";
import type { MemoryRecord } from "@/db/repository";
import { formatMemoryMetaDate } from "@/lib/date-utils";

interface RegaloPendienteProps {
  senderName: string;
  unreadQueue: MemoryRecord[];
  isMorningGift: boolean;
  r2PublicUrl: string;
  onMarkSeen: (memoryId: string) => Promise<void>;
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function formatGiftHeadline(unreadQueue: MemoryRecord[], fallbackSender: string): string {
  const names: string[] = [];
  for (const m of unreadQueue) {
    const name = m.authorName?.trim() || fallbackSender;
    if (name && !names.includes(name)) names.push(name);
  }
  if (names.length <= 1) {
    return `${names[0] || fallbackSender} os ha mandado algo`;
  }
  if (names.length === 2) {
    return `${names[0]} y ${names[1]} os han mandado algo`;
  }
  return `${names[0]}, ${names[1]} y ${names.length - 2} más os han mandado algo`;
}

export function RegaloPendiente({
  senderName,
  unreadQueue,
  isMorningGift,
  r2PublicUrl,
  onMarkSeen,
}: RegaloPendienteProps) {
  const [unboxing, setUnboxing] = useState(false);
  const [busy, setBusy] = useState(false);

  const current = unreadQueue[0];
  if (!current) return null;

  const remainingAfterThis = unreadQueue.length - 1;
  const currentAuthor = current.authorName?.trim() || senderName;

  if (!unboxing) {
    return (
      <div className="fixed inset-0 z-30 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-[radial-gradient(circle_at_center,#2E1F21_0%,#161211_78%)] p-4 text-center text-paper [@media(min-height:540px)]:gap-5 [@media(min-height:540px)]:p-8">
        <button
          type="button"
          onClick={() => setUnboxing(true)}
          aria-label="Abrir regalo"
          className="group relative flex max-w-xl flex-col items-center rounded-[1.75rem] border border-paper/15 bg-[#221A1A] px-7 py-5 shadow-2xl transition active:scale-95 [@media(min-height:540px)]:rounded-[2rem] [@media(min-height:540px)]:px-10 [@media(min-height:540px)]:py-12"
        >
          {/* Ribbon & Gift Box illustration */}
          <div className="relative mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-paper shadow-xl animate-soft-pulse [@media(min-height:540px)]:mb-7 [@media(min-height:540px)]:h-28 [@media(min-height:540px)]:w-28 [@media(min-height:540px)]:rounded-3xl">
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-2 -translate-x-1/2 bg-gold/85 [@media(min-height:540px)]:w-3" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 bg-gold/85 [@media(min-height:540px)]:h-3" />
            <Gift className="relative z-10 h-8 w-8 drop-shadow [@media(min-height:540px)]:h-14 [@media(min-height:540px)]:w-14" />
          </div>

          {isMorningGift && (
            <span className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-3 py-0.5 text-xs font-medium text-gold [@media(min-height:540px)]:mb-2 [@media(min-height:540px)]:px-4 [@media(min-height:540px)]:py-1 [@media(min-height:540px)]:text-sm">
              <Sparkles className="h-3.5 w-3.5 [@media(min-height:540px)]:h-4 [@media(min-height:540px)]:w-4" />
              Buenos días
            </span>
          )}

          {/* Gift Tag */}
          <div className="rounded-2xl border border-paper-border/30 bg-paper px-5 py-2 text-ink shadow [@media(min-height:540px)]:px-6 [@media(min-height:540px)]:py-3">
            <p className="font-serif text-xl italic [@media(min-height:540px)]:text-3xl md:[@media(min-height:540px)]:text-4xl">
              {formatGiftHeadline(unreadQueue, senderName)}
            </p>
          </div>

          <p className="mt-2.5 text-sm text-paper/75 [@media(min-height:540px)]:mt-5 [@media(min-height:540px)]:text-base">
            {unreadQueue.length === 1
              ? "1 recuerdo nuevo por abrir"
              : `${unreadQueue.length} recuerdos nuevos por abrir`}
          </p>

          <span className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-7 text-base font-semibold text-paper shadow-lg transition group-hover:bg-accent-dark [@media(min-height:540px)]:mt-8 [@media(min-height:540px)]:min-h-14 [@media(min-height:540px)]:px-9 [@media(min-height:540px)]:text-lg">
            Toca para abrir
          </span>
        </button>

        <div className="pointer-events-none shrink-0 flex justify-center">
          <CerquicaWordmark size="sm" className="opacity-55" />
        </div>
      </div>
    );
  }

  const mediaUrl = current.mediaKey ? `${r2PublicUrl}/${current.mediaKey}` : null;
  const isPortrait = Boolean(current.width && current.height && current.height > current.width);
  const giftMetaLine = [current.location, formatMemoryMetaDate(current.createdAt)].filter(Boolean).join(" · ");

  const handleAdvance = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onMarkSeen(current.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-canvas text-paper">
      {/* Main gift content */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {current.type === "note" && (
          <div className="mx-6 max-w-2xl rounded-3xl border border-paper-border bg-paper p-8 text-ink shadow-2xl md:p-12">
            {current.location && (
              <p className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-ink-muted">
                <MapPin className="h-3.5 w-3.5 text-accent" />
                {current.location}
              </p>
            )}
            <p className="whitespace-pre-line font-serif text-2xl leading-relaxed italic md:text-4xl">
              {current.caption}
            </p>
            <div className="mt-8 flex items-center justify-between text-sm text-ink-muted">
              <span>{formatShortDate(current.createdAt)}</span>
              <span className="font-serif text-xl italic text-accent">— {currentAuthor}</span>
            </div>
          </div>
        )}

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
              src={mediaUrl}
              crossOrigin="anonymous"
              alt={current.caption ?? "Foto nueva"}
              className={`relative z-10 h-full w-full ${isPortrait ? "object-contain" : "object-cover"}`}
            />
          </>
        )}

        {current.type === "video" && mediaUrl && (
          <video
            key={current.id}
            src={mediaUrl}
            autoPlay
            controls
            playsInline
            className="relative z-10 h-full w-full object-contain"
          />
        )}

        {/* Sleek low-profile bottom fade + compact editorial caption */}
        {current.type !== "note" && (current.caption || giftMetaLine) && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-[15] h-24 bg-gradient-to-t from-black/75 via-black/30 to-transparent sm:h-28 lg:h-36"
            />
            <div className="pointer-events-none absolute bottom-3 right-4 z-20 max-w-[78%] text-right sm:bottom-3.5 sm:right-5 sm:max-w-[60%] lg:bottom-5 lg:right-6 lg:max-w-md">
              {current.caption && (
                <p className="font-serif text-sm leading-snug text-paper [text-shadow:0_1px_2px_rgba(0,0,0,0.8)] sm:text-base lg:text-xl">
                  {current.caption}
                </p>
              )}
              {giftMetaLine && (
                <p className="mt-0.5 text-[11px] font-medium tracking-wide text-paper/80 [text-shadow:0_1px_2px_rgba(0,0,0,0.8)] sm:text-xs">
                  {giftMetaLine}
                </p>
              )}
            </div>
          </>
        )}

        {/* Subtle badge showing progress */}
        <div className="absolute left-5 top-5 z-20 rounded-full bg-canvas/75 px-4 py-2 text-sm font-medium text-paper backdrop-blur">
          Regalo de {currentAuthor} · {unreadQueue.length === 1 ? "Último" : `Quedan ${unreadQueue.length}`}
        </div>
      </div>

      {/* Mandatory advance bar */}
      <div className="flex items-center justify-center border-t border-paper/10 bg-[#1B1615] px-6 py-4">
        <button
          type="button"
          disabled={busy}
          onClick={handleAdvance}
          className="inline-flex min-h-14 items-center gap-2 rounded-full bg-accent px-10 text-lg font-semibold text-paper shadow-lg transition hover:bg-accent-dark active:scale-95 disabled:opacity-60"
        >
          <Check className="h-5 w-5" />
          {remainingAfterThis > 0
            ? `Abrir siguiente (${remainingAfterThis === 1 ? "queda 1" : `quedan ${remainingAfterThis}`})`
            : "¡Todo visto! Volver al marco"}
        </button>
      </div>
    </div>
  );
}
