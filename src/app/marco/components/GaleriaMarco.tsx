"use client";

import { useMemo, useState } from "react";
import { Calendar, FileText, Film, MapPin, Play, Sparkles, X } from "lucide-react";
import type { MemoryRecord } from "@/db/repository";
import { buildAutoRecaps, type AutoRecap } from "@/lib/recap-logic";
import { ReproductorResumen } from "./ReproductorResumen";

interface GaleriaMarcoProps {
  memories: MemoryRecord[];
  senderName?: string;
  r2PublicUrl: string;
  onSelectMemory: (memoryId: string) => void;
  onClose: () => void;
}

type FilterType = "all" | "photo" | "video" | "note";

function monthHeading(iso: string): string {
  try {
    const label = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric" }).format(new Date(iso));
    return label.charAt(0).toUpperCase() + label.slice(1);
  } catch {
    return "Recuerdos";
  }
}

export function GaleriaMarco({
  memories,
  senderName = "Cerquica",
  r2PublicUrl,
  onSelectMemory,
  onClose,
}: GaleriaMarcoProps) {
  const [filter, setFilter] = useState<FilterType>("all");
  const [activeRecap, setActiveRecap] = useState<AutoRecap | null>(null);

  const recaps = useMemo(() => buildAutoRecaps(memories), [memories]);

  const filtered = useMemo(
    () => (filter === "all" ? memories : memories.filter((m) => m.type === filter)),
    [memories, filter]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, MemoryRecord[]>();
    for (const m of filtered) {
      const key = monthHeading(m.createdAt);
      const list = map.get(key) ?? [];
      list.push(m);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const filters: { id: FilterType; label: string }[] = [
    { id: "all", label: "Todo" },
    { id: "photo", label: "Fotos" },
    { id: "video", label: "Vídeos" },
    { id: "note", label: "Notas" },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-canvas/98 text-paper backdrop-blur-md"
      role="dialog"
      aria-label="Galería de recuerdos"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-paper/10 px-6 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`min-h-14 rounded-full px-6 text-base font-medium transition ${
                filter === f.id ? "bg-accent text-paper" : "bg-paper/10 text-paper/85 hover:bg-paper/20"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar galería"
          className="flex h-14 w-14 items-center justify-center rounded-full bg-paper/10 text-paper hover:bg-paper/20"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6">
        {filter === "all" && recaps.length > 0 && (
          <section className="mb-9" aria-label="Resúmenes automáticos">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-gold" />
              <h3 className="font-serif text-2xl italic text-paper/95">Resúmenes automáticos</h3>
            </div>
            <div className="flex gap-4 overflow-x-auto pb-2">
              {recaps.map((recap) => {
                const coverUrl = recap.coverThumbKey
                  ? `${r2PublicUrl}/${recap.coverThumbKey}`
                  : recap.coverMediaKey
                    ? `${r2PublicUrl}/${recap.coverMediaKey}`
                    : null;
                return (
                  <button
                    key={recap.id}
                    type="button"
                    onClick={() => setActiveRecap(recap)}
                    className="group relative aspect-[16/10] w-72 shrink-0 overflow-hidden rounded-3xl border border-paper/15 bg-[#231B1A] text-left shadow-xl transition active:scale-[0.98] sm:w-80"
                  >
                    {coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverUrl}
                        crossOrigin="anonymous"
                        alt={recap.title}
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="h-full w-full bg-[radial-gradient(circle_at_top_right,#3A2729_0%,#1E1716_75%)]" />
                    )}

                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-canvas/95 via-canvas/45 to-canvas/15"
                    />

                    <span className="absolute left-4 top-3.5 inline-flex items-center gap-1.5 rounded-full bg-canvas/70 px-3 py-1 text-xs font-medium text-gold backdrop-blur">
                      {recap.kind === "trip" ? (
                        <>
                          <MapPin className="h-3.5 w-3.5" />
                          Viaje
                        </>
                      ) : recap.kind === "month" ? (
                        <>
                          <Calendar className="h-3.5 w-3.5" />
                          Mes
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" />
                          Resumen
                        </>
                      )}
                    </span>

                    <div className="absolute inset-x-4 bottom-4">
                      <p className="line-clamp-1 font-serif text-xl italic text-paper drop-shadow">
                        {recap.title}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-paper/80">{recap.subtitle}</p>
                      <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-accent/90 px-3.5 py-1 text-xs font-semibold text-paper shadow">
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Ver resumen · {recap.memories.length}{" "}
                        {recap.memories.length === 1 ? "recuerdo" : "recuerdos"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {grouped.length === 0 ? (
          <div className="flex h-full items-center justify-center text-paper/60">
            <p className="font-serif text-2xl italic">Todavía no hay recuerdos aquí.</p>
          </div>
        ) : (
          <div className="space-y-8">
            {grouped.map(([month, items]) => (
              <section key={month}>
                <h3 className="mb-4 font-serif text-2xl italic text-paper/90">{month}</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {items.map((m) => {
                    const thumbUrl = m.thumbKey
                      ? `${r2PublicUrl}/${m.thumbKey}`
                      : m.type === "photo" && m.mediaKey
                        ? `${r2PublicUrl}/${m.mediaKey}`
                        : null;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onSelectMemory(m.id)}
                        className="group relative aspect-square overflow-hidden rounded-2xl bg-paper/10 text-left transition active:scale-95"
                      >
                        {thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumbUrl} crossOrigin="anonymous" alt={m.caption ?? "Recuerdo"} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center bg-paper p-4 text-ink">
                            {m.type === "video" ? (
                              <Film className="mb-2 h-8 w-8 text-accent" />
                            ) : (
                              <FileText className="mb-2 h-8 w-8 text-accent" />
                            )}
                            <p className="line-clamp-4 text-center font-serif text-sm italic">
                              {m.caption ?? "Recuerdo"}
                            </p>
                          </div>
                        )}
                        {m.type === "video" && (
                          <span className="absolute right-2.5 top-2.5 rounded-full bg-canvas/80 px-2.5 py-0.5 text-xs font-medium text-paper">
                            Vídeo
                          </span>
                        )}
                        {m.location && thumbUrl && (
                          <span className="absolute bottom-2 left-2 rounded-full bg-canvas/75 px-2.5 py-0.5 text-xs text-paper/90">
                            {m.location}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {activeRecap && (
        <ReproductorResumen
          recap={activeRecap}
          senderName={senderName}
          r2PublicUrl={r2PublicUrl}
          onClose={() => setActiveRecap(null)}
        />
      )}
    </div>
  );
}
