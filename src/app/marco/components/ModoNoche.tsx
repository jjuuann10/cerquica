"use client";

import { useState } from "react";

export function ModoNoche() {
  const [showClock, setShowClock] = useState(false);

  const timeString = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const handleTap = () => {
    setShowClock(true);
    setTimeout(() => setShowClock(false), 5000);
  };

  return (
    <div
      onClick={handleTap}
      className="fixed inset-0 z-20 flex items-center justify-center bg-[#050404] text-paper/25 select-none"
    >
      {showClock && (
        <div className="text-center">
          <p className="font-serif text-6xl font-light tracking-widest">{timeString}</p>
          <p className="mt-2 text-xs uppercase tracking-[0.25em] text-paper/20">Modo noche</p>
        </div>
      )}
    </div>
  );
}
