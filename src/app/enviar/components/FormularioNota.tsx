"use client";

import { useState } from "react";
import { Calendar, Check, Moon, Send } from "lucide-react";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { dateInputToIso, getMadridDateInput } from "@/lib/date-utils";
import { isNightTime } from "@/lib/frame-logic";
import type { SavedLocation } from "@/lib/globe-logic";
import { SelectorUbicacion } from "./SelectorUbicacion";

interface FormularioNotaProps {
  settings: FrameSettingsRecord;
  recentLocations: SavedLocation[];
  onCreated: (memory: MemoryRecord) => void;
}

export function FormularioNota({ settings, recentLocations, onCreated }: FormularioNotaProps) {
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState(settings.erasmusCity === "Erasmus" ? "" : settings.erasmusCity);
  const [locationLat, setLocationLat] = useState<number | null>(settings.erasmusLat);
  const [locationLon, setLocationLon] = useState<number | null>(settings.erasmusLon);
  const [memoryDate, setMemoryDate] = useState(() => getMadridDateInput());
  const [forMorning, setForMorning] = useState(() =>
    isNightTime(new Date(), settings.nightStart, settings.nightEnd)
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caption.trim() || sending) return;
    setSending(true);
    setError(null);
    setSent(false);

    try {
      const createdAtIso = dateInputToIso(memoryDate);
      const res = await fetch("/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "note",
          caption: caption.trim(),
          location: location.trim() || null,
          locationLat,
          locationLon,
          forMorning,
          ...(createdAtIso ? { createdAt: createdAtIso } : {}),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error ?? "No se pudo enviar la nota");
      }
      const { memory } = (await res.json()) as { memory: MemoryRecord };
      onCreated(memory);
      setCaption("");
      setMemoryDate(getMadridDateInput());
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error enviando nota");
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="rounded-3xl border border-paper-border bg-paper p-5 text-ink shadow-xl">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-ink-muted">
          Postal para {settings.recipientLabel}
        </p>
        <textarea
          rows={6}
          maxLength={600}
          value={caption}
          onChange={(e) => {
            setCaption(e.target.value);
            setSent(false);
          }}
          placeholder="Escribe una nota o mensaje del día para casa..."
          className="w-full resize-none bg-transparent font-serif text-xl italic text-ink outline-none placeholder:text-ink-muted/60"
        />
        <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
          <span>{caption.length}/600</span>
          <span className="font-serif text-base italic text-accent">— {settings.senderName}</span>
        </div>
      </div>

      <SelectorUbicacion
        label="Ubicación opcional"
        value={location}
        lat={locationLat}
        lon={locationLon}
        recentLocations={recentLocations}
        onChange={(next) => {
          setLocation(next.name);
          setLocationLat(next.lat);
          setLocationLon(next.lon);
        }}
      />

      <div>
        <label className="mb-1.5 flex items-center justify-between text-sm font-medium text-paper/80">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-accent" />
            Fecha de la nota
          </span>
          <span className="text-xs font-normal text-paper/50">Hoy por defecto</span>
        </label>
        <input
          type="date"
          aria-label="Fecha de la nota"
          value={memoryDate}
          onChange={(e) => setMemoryDate(e.target.value)}
          className="block w-full min-w-0 max-w-full appearance-none rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
        />
      </div>

      <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-paper/15 bg-[#1F1A19] px-4 py-3.5">
        <div className="flex items-center gap-3">
          <Moon className="h-5 w-5 text-gold" />
          <div>
            <p className="text-sm font-medium text-paper">Mostrar al despertar</p>
            <p className="text-xs text-paper/60">Aparece con etiqueta &ldquo;Buenos días&rdquo; al salir del modo noche</p>
          </div>
        </div>
        <input
          type="checkbox"
          checked={forMorning}
          onChange={(e) => setForMorning(e.target.checked)}
          className="h-5 w-5 accent-accent"
        />
      </label>

      {error && <p className="rounded-2xl bg-accent/15 px-4 py-3 text-sm text-accent">{error}</p>}
      {sent && (
        <p className="inline-flex w-full items-center gap-2 rounded-2xl bg-emerald-500/15 px-4 py-3 text-sm text-emerald-300">
          <Check className="h-4 w-4" />
          Nota enviada al marco
        </p>
      )}

      <button
        type="submit"
        disabled={!caption.trim() || sending}
        className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-paper shadow-lg transition hover:bg-accent-dark disabled:opacity-45"
      >
        <Send className="h-5 w-5" />
        {sending ? "Enviando…" : "Enviar nota al marco"}
      </button>
    </form>
  );
}
