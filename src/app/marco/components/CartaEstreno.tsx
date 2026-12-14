"use client";

import { useState } from "react";
import { MailOpen, Sparkles } from "lucide-react";
import { CerquicaWordmark } from "@/components/CerquicaBrand";

interface CartaEstrenoProps {
  senderName: string;
  recipientLabel: string;
  familyMembers: string[];
  letter: string;
  isReplay?: boolean;
  onFinish: () => void;
}

export function CartaEstreno({
  senderName,
  recipientLabel,
  familyMembers,
  letter,
  isReplay = false,
  onFinish,
}: CartaEstrenoProps) {
  const [opened, setOpened] = useState(isReplay);

  const greetingTarget =
    familyMembers.length > 0
      ? familyMembers.length === 1
        ? familyMembers[0]
        : `${familyMembers.slice(0, -1).join(", ")} y ${familyMembers[familyMembers.length - 1]}`
      : recipientLabel;

  if (!opened) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,#2B201E_0%,#161211_78%)] p-8 text-center text-paper">
        <button
          type="button"
          onClick={() => setOpened(true)}
          className="group flex max-w-lg flex-col items-center rounded-3xl border border-paper-border/25 bg-paper px-10 py-12 text-ink shadow-2xl transition active:scale-95"
        >
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-accent/15 text-accent animate-soft-pulse">
            <MailOpen className="h-10 w-10" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-ink-muted">
            Para {greetingTarget}, con cariño
          </p>
          <h1 className="mt-3 font-serif text-4xl italic text-ink">Tenéis una carta</h1>
          <span className="mt-8 inline-flex min-h-14 items-center gap-2 rounded-full bg-accent px-8 text-base font-semibold text-paper shadow-md transition group-hover:bg-accent-dark">
            <Sparkles className="h-5 w-5" />
            Toca para abrir
          </span>
        </button>

        <div className="pointer-events-none fixed bottom-6 inset-x-0 flex justify-center">
          <CerquicaWordmark size="sm" brackets className="opacity-65" />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/95 p-6 backdrop-blur-sm">
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-paper-border bg-paper text-ink shadow-2xl">
        <div className="overflow-y-auto px-8 py-10 md:px-12 md:py-12">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">
            Para {greetingTarget}
          </p>
          <p className="mt-6 whitespace-pre-line font-serif text-2xl leading-relaxed italic text-ink md:text-3xl">
            {letter}
          </p>
          <p className="mt-8 text-right font-serif text-2xl italic text-accent">— {senderName}</p>
        </div>
        <div className="flex justify-center border-t border-paper-border bg-paper px-8 py-5">
          <button
            type="button"
            onClick={onFinish}
            className="min-h-14 rounded-full bg-accent px-10 text-lg font-semibold text-paper shadow-md transition hover:bg-accent-dark active:scale-95"
          >
            {isReplay ? "Volver al marco" : "Entrar a Cerquica"}
          </button>
        </div>
      </div>
    </div>
  );
}
