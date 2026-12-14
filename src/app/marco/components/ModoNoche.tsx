"use client";

import { useEffect, useRef, useState } from "react";
import { Sun } from "lucide-react";

interface ModoNocheProps {
  onWake: () => void;
  pendingGiftCount?: number;
}

const CLOCK_VISIBLE_MS = 6000;

export function ModoNoche({ onWake, pendingGiftCount = 0 }: ModoNocheProps) {
  const [showClock, setShowClock] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  const timeString = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const handleTap = () => {
    setShowClock(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setShowClock(false), CLOCK_VISIBLE_MS);
  };

  return (
    <div
      data-testid="night-mode-screen"
      onClick={handleTap}
      className="fixed inset-0 z-20 flex items-center justify-center bg-[#050404] text-paper/30 select-none"
    >
      {showClock && (
        <div className="flex flex-col items-center px-6 text-center">
          <p className="font-serif text-6xl font-light tracking-widest text-paper/35">{timeString}</p>
          <p className="mt-2 text-xs uppercase tracking-[0.25em] text-paper/25">Modo noche</p>

          {pendingGiftCount > 0 && (
            <p className="mt-5 text-sm text-gold/75">
              {pendingGiftCount === 1
                ? "Hay 1 regalo nuevo esperando"
                : `Hay ${pendingGiftCount} regalos nuevos esperando`}
            </p>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
              onWake();
            }}
            className="mt-6 flex min-h-14 items-center gap-2.5 rounded-full border border-paper/15 bg-paper/10 px-6 text-sm font-medium text-paper/80 transition hover:bg-paper/15 active:scale-95"
          >
            <Sun className="h-4 w-4 text-gold/85" />
            Despertar 15 min
          </button>
        </div>
      )}
    </div>
  );
}
