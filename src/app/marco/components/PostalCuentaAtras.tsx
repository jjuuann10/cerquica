"use client";

import { CalendarHeart } from "lucide-react";
import { CerquicaWordmark } from "@/components/CerquicaBrand";

interface PostalCuentaAtrasProps {
  daysLeft: number;
  senderName: string;
  recipientLabel: string;
  erasmusCity: string;
}

export function PostalCuentaAtras({
  daysLeft,
  senderName,
  recipientLabel,
  erasmusCity,
}: PostalCuentaAtrasProps) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_center,#2B201E_0%,#161211_80%)] p-8 text-center">
      <div className="flex max-w-xl flex-col items-center rounded-3xl border border-paper-border/25 bg-paper px-12 py-14 text-ink shadow-2xl">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-accent/15 text-accent">
          <CalendarHeart className="h-8 w-8" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-muted">
          Desde {erasmusCity} hasta {recipientLabel}
        </p>
        {daysLeft === 0 ? (
          <h2 className="mt-4 font-serif text-5xl italic text-accent">¡Hoy vuelvo a {recipientLabel}!</h2>
        ) : (
          <>
            <p className="mt-3 font-serif text-7xl font-medium text-accent md:text-8xl">{daysLeft}</p>
            <h2 className="mt-2 font-serif text-3xl italic text-ink">
              {daysLeft === 1 ? `día para volver a ${recipientLabel}` : `días para volver a ${recipientLabel}`}
            </h2>
          </>
        )}
        <p className="mt-6 text-sm text-ink-muted">Cada día un poquito más cerquica · {senderName}</p>
        <div className="mt-5">
          <CerquicaWordmark size="sm" tone="ink" brackets className="opacity-75" />
        </div>
      </div>
    </div>
  );
}
