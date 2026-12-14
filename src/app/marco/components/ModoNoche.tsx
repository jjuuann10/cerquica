"use client";

import { useEffect, useState } from "react";
import { Sun } from "lucide-react";

interface ModoNocheProps {
  onWake: () => void;
  pendingGiftCount?: number;
}

function formatMadridClock(date: Date): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function ModoNoche({ onWake, pendingGiftCount = 0 }: ModoNocheProps) {
  const [clockText, setClockText] = useState(() => formatMadridClock(new Date()));

  useEffect(() => {
    const id = setInterval(() => {
      setClockText(formatMadridClock(new Date()));
    }, 15_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      data-testid="night-mode-screen"
      className="fixed inset-0 z-20 flex items-center justify-center bg-[#050404] text-paper/30 select-none"
    >
      <div className="flex flex-col items-center px-6 text-center">
        <p className="font-serif text-7xl font-light tracking-widest text-paper/35 md:text-8xl">
          {clockText}
        </p>
        <p className="mt-2 text-xs uppercase tracking-[0.25em] text-paper/25">Modo reposo</p>

        {pendingGiftCount > 0 && (
          <p className="mt-5 text-sm text-gold/75">
            {pendingGiftCount === 1
              ? "Hay 1 regalo nuevo esperando"
              : `Hay ${pendingGiftCount} regalos nuevos esperando`}
          </p>
        )}

        <button
          type="button"
          onClick={onWake}
          className="mt-7 flex min-h-14 items-center gap-2.5 rounded-full border border-paper/15 bg-paper/10 px-6 text-sm font-medium text-paper/80 transition hover:bg-paper/15 active:scale-95"
        >
          <Sun className="h-4 w-4 text-gold/85" />
          Despertar 15 min
        </button>
      </div>
    </div>
  );
}
