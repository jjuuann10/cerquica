"use client";

import { useState } from "react";
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Globe,
  Heart,
  Images,
  MailOpen,
  Moon,
  Pin,
  Play,
  Sun,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import { CerquicaWordmark } from "@/components/CerquicaBrand";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { calculateDaysUntilReturn } from "@/lib/frame-logic";
import type { WeatherInfo } from "@/lib/weather";

interface ControlesMarcoProps {
  settings: FrameSettingsRecord;
  currentMemory: MemoryRecord | null;
  weather: WeatherInfo | null;
  isOffline: boolean;
  videoUnmuted: boolean;
  onClose: () => void;
  onOpenGallery: () => void;
  onOpenGlobe: () => void;
  onReplayLetter: () => void;
  onTogglePin: () => void;
  onToggleVideoSound: () => void;
  onSendMissYou: (fromMember?: string) => Promise<void>;
}

function WeatherGlyph({ icon }: { icon: WeatherInfo["icon"] }) {
  switch (icon) {
    case "sun":
      return <Sun className="h-4 w-4 text-gold" />;
    case "moon":
      return <Moon className="h-4 w-4 text-gold" />;
    case "fog":
      return <CloudFog className="h-4 w-4 text-paper/80" />;
    case "rain":
      return <CloudRain className="h-4 w-4 text-sky-300" />;
    case "snow":
      return <CloudSnow className="h-4 w-4 text-sky-200" />;
    case "storm":
      return <CloudLightning className="h-4 w-4 text-amber-300" />;
    default:
      return <Cloud className="h-4 w-4 text-paper/80" />;
  }
}

export function ControlesMarco({
  settings,
  currentMemory,
  weather,
  isOffline,
  videoUnmuted,
  onClose,
  onOpenGallery,
  onOpenGlobe,
  onReplayLetter,
  onTogglePin,
  onToggleVideoSound,
  onSendMissYou,
}: ControlesMarcoProps) {
  const [pickingMember, setPickingMember] = useState(false);
  const [sentFeedback, setSentFeedback] = useState<string | null>(null);

  const daysLeft = calculateDaysUntilReturn(settings.returnDate, new Date());
  const isPinned = settings.albumMode === "pinned";

  const triggerMissYou = async (member?: string) => {
    setPickingMember(false);
    await onSendMissYou(member);
    setSentFeedback(
      member
        ? `Aviso enviado a ${settings.senderName} de parte de ${member}`
        : `Aviso enviado a ${settings.senderName}`
    );
    setTimeout(() => setSentFeedback(null), 3500);
  };

  const handleMissYouClick = () => {
    if (settings.familyMembers.length > 0) {
      setPickingMember((prev) => !prev);
      return;
    }
    void triggerMissYou(undefined);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col justify-between bg-gradient-to-b from-black/70 via-black/15 to-black/85 p-6 text-paper"
      onClick={onClose}
    >
      {/* Top info bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          {daysLeft !== null && daysLeft >= 0 && (
            <span className="rounded-full border border-paper/12 bg-canvas/75 px-4 py-2 text-sm font-medium text-paper backdrop-blur">
              {daysLeft === 0
                ? `¡Hoy vuelvo a ${settings.recipientLabel}!`
                : `Faltan ${daysLeft} ${daysLeft === 1 ? "día" : "días"} para volver a ${settings.recipientLabel}`}
            </span>
          )}
          {weather && (
            <span className="inline-flex items-center gap-2 rounded-full border border-paper/12 bg-canvas/75 px-4 py-2 text-sm text-paper backdrop-blur">
              <WeatherGlyph icon={weather.icon} />
              <span>
                {weather.tempC} °C · {weather.city}
              </span>
            </span>
          )}
          {isOffline && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-900/75 px-3.5 py-2 text-xs font-medium text-amber-100 backdrop-blur">
              <WifiOff className="h-3.5 w-3.5" />
              Sin Wi-Fi
            </span>
          )}
        </div>

        <div className="flex items-center gap-4">
          <CerquicaWordmark size="md" className="opacity-90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]" />
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 rounded-full border border-paper/15 bg-canvas/70 px-5 text-sm font-medium text-paper backdrop-blur transition hover:bg-paper/20"
          >
            Cerrar menú
          </button>
        </div>
      </div>

      {/* Bottom action dock */}
      <div className="flex flex-col items-center gap-4" onClick={(e) => e.stopPropagation()}>
        {sentFeedback && (
          <div className="rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-paper shadow-lg">
            ❤️ {sentFeedback}
          </div>
        )}

        {pickingMember && settings.familyMembers.length > 0 && (
          <div className="flex flex-col items-center gap-3 rounded-3xl border border-paper/15 bg-canvas/90 px-6 py-5 backdrop-blur-md">
            <p className="font-serif text-lg italic text-paper">¿Quién le manda un abrazo a {settings.senderName}?</p>
            <div className="flex flex-wrap justify-center gap-2.5">
              {settings.familyMembers.map((member) => (
                <button
                  key={member}
                  type="button"
                  onClick={() => void triggerMissYou(member)}
                  className="min-h-14 rounded-full bg-accent px-6 text-base font-semibold text-paper shadow transition hover:bg-accent-dark active:scale-95"
                >
                  {member}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 rounded-[2rem] border border-paper/15 bg-canvas/85 p-3 shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={handleMissYouClick}
            className="inline-flex min-h-14 items-center gap-2.5 rounded-full bg-accent px-6 text-base font-semibold text-paper shadow transition hover:bg-accent-dark active:scale-95"
          >
            <Heart className="h-5 w-5 fill-current" />
            <span>Te echo de menos</span>
          </button>

          <button
            type="button"
            onClick={onOpenGlobe}
            className="inline-flex min-h-14 items-center gap-2.5 rounded-full bg-paper/15 px-6 text-base font-medium text-paper transition hover:bg-paper/25 active:scale-95"
          >
            <Globe className="h-5 w-5" />
            <span>Mapa</span>
          </button>

          <button
            type="button"
            onClick={onOpenGallery}
            className="inline-flex min-h-14 items-center gap-2.5 rounded-full bg-paper/15 px-6 text-base font-medium text-paper transition hover:bg-paper/25 active:scale-95"
          >
            <Images className="h-5 w-5" />
            <span>Galería</span>
          </button>

          <button
            type="button"
            onClick={onReplayLetter}
            className="inline-flex min-h-14 items-center gap-2.5 rounded-full bg-paper/15 px-6 text-base font-medium text-paper transition hover:bg-paper/25 active:scale-95"
          >
            <MailOpen className="h-5 w-5" />
            <span>Carta</span>
          </button>

          {currentMemory && (
            <button
              type="button"
              onClick={onTogglePin}
              className={`inline-flex min-h-14 items-center gap-2.5 rounded-full px-6 text-base font-medium transition active:scale-95 ${
                isPinned ? "bg-gold text-ink" : "bg-paper/15 text-paper hover:bg-paper/25"
              }`}
            >
              {isPinned ? <Play className="h-5 w-5" /> : <Pin className="h-5 w-5" />}
              <span>{isPinned ? "Seguir pasando" : "Fijar foto"}</span>
            </button>
          )}

          {currentMemory?.type === "video" && (
            <button
              type="button"
              onClick={onToggleVideoSound}
              className="inline-flex min-h-14 items-center gap-2.5 rounded-full bg-paper/15 px-6 text-base font-medium text-paper transition hover:bg-paper/25 active:scale-95"
            >
              {videoUnmuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              <span>{videoUnmuted ? "Silenciar" : "Escuchar"}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
