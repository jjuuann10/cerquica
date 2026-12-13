"use client";

import { useMemo, useState } from "react";
import { FileText, Film, X } from "lucide-react";
import type { MemoryRecord } from "@/db/repository";

interface GaleriaMarcoProps {
  memories: MemoryRecord[];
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

export function GaleriaMarco({ memories, r2PublicUrl, onSelectMemory, onClose }: GaleriaMarcoProps) {
  const [filter, setFilter] = useState<FilterType>("all");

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
    </div>
  );
}
