"use client";

import { useEffect, useState } from "react";
import { MapPin, X } from "lucide-react";
import type { SavedLocation } from "@/lib/globe-logic";
import type { GeocodeResult } from "@/lib/weather";

interface SelectorUbicacionProps {
  value: string;
  lat: number | null;
  lon: number | null;
  recentLocations?: SavedLocation[];
  placeholder?: string;
  label?: string;
  onChange: (next: { name: string; lat: number | null; lon: number | null }) => void;
}

export function SelectorUbicacion({
  value,
  lat,
  lon,
  recentLocations = [],
  placeholder = "Ej. Cracovia, Praga, Viena...",
  label = "Ubicación (para el globo terráqueo)",
  onChange,
}: SelectorUbicacionProps) {
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const q = value.trim();
    if (q.length < 2 || !open) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/sender/geocode?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const json = (await res.json()) as { results: GeocodeResult[] };
        setResults(json.results ?? []);
      } catch {
        setResults([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [value, open]);

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-paper/80">{label}</label>
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-accent" />
        <input
          type="text"
          value={value}
          maxLength={60}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setOpen(true);
            onChange({ name: e.target.value, lat: null, lon: null });
          }}
          placeholder={placeholder}
          className="w-full rounded-2xl border border-paper/15 bg-canvas py-3 pl-10 pr-10 text-base text-paper outline-none focus:border-accent"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange({ name: "", lat: null, lon: null });
              setResults([]);
            }}
            aria-label="Borrar ubicación"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-paper/50 hover:text-paper"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {open && results.length > 0 && (
          <div className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-2xl border border-paper/15 bg-[#231C1B] shadow-2xl">
            {results.map((r) => (
              <button
                key={`${r.lat}-${r.lon}-${r.label}`}
                type="button"
                onClick={() => {
                  onChange({ name: r.name, lat: r.lat, lon: r.lon });
                  setOpen(false);
                  setResults([]);
                }}
                className="flex w-full items-center gap-2 border-b border-paper/10 px-4 py-3 text-left text-sm text-paper last:border-none hover:bg-paper/10"
              >
                <MapPin className="h-4 w-4 shrink-0 text-accent" />
                <span className="truncate">{r.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {lat !== null && lon !== null && (
        <p className="text-xs text-emerald-300/80">✓ Ubicación lista para aparecer en el globo terráqueo</p>
      )}

      {recentLocations.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {recentLocations.map((loc) => (
            <button
              key={loc.name}
              type="button"
              onClick={() => {
                onChange({ name: loc.name, lat: loc.lat, lon: loc.lon });
                setOpen(false);
              }}
              className="rounded-full bg-paper/10 px-3 py-1 text-xs text-paper/80 hover:bg-paper/20"
            >
              {loc.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
