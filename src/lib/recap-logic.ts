import type { MemoryRecord } from "@/db/repository";
import { DEFAULT_TIMEZONE } from "./frame-logic";

export interface AutoRecap {
  id: string;
  kind: "trip" | "month" | "all";
  title: string;
  subtitle: string;
  coverThumbKey: string | null;
  coverMediaKey: string | null;
  memories: MemoryRecord[];
}

function getMadridYearMonth(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${y}-${m}`;
}

function formatMonthTitle(iso: string): string {
  try {
    const label = new Intl.DateTimeFormat("es-ES", {
      timeZone: DEFAULT_TIMEZONE,
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
    return `Lo mejor de ${label}`;
  } catch {
    return "Resumen del mes";
  }
}

function formatDateRange(firstIso: string, lastIso: string): string {
  try {
    const fmt = new Intl.DateTimeFormat("es-ES", {
      timeZone: DEFAULT_TIMEZONE,
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const first = fmt.format(new Date(firstIso));
    const last = fmt.format(new Date(lastIso));
    return first === last ? first : `${first} – ${last}`;
  } catch {
    return "";
  }
}

function pickCover(sortedAsc: MemoryRecord[]): {
  coverThumbKey: string | null;
  coverMediaKey: string | null;
} {
  // Prefer the newest memory that has a thumbnail or photo media
  for (let i = sortedAsc.length - 1; i >= 0; i -= 1) {
    const m = sortedAsc[i];
    if (m.thumbKey) {
      return { coverThumbKey: m.thumbKey, coverMediaKey: m.mediaKey };
    }
    if (m.type === "photo" && m.mediaKey) {
      return { coverThumbKey: null, coverMediaKey: m.mediaKey };
    }
  }
  return { coverThumbKey: null, coverMediaKey: null };
}

function sortAsc(items: MemoryRecord[]): MemoryRecord[] {
  return [...items].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function buildAutoRecaps(memories: MemoryRecord[]): AutoRecap[] {
  if (memories.length === 0) return [];

  // 1. Trip recaps grouped by normalized city/location (>= 2 memories)
  const tripGroups = new Map<string, { label: string; items: MemoryRecord[] }>();
  for (const m of memories) {
    const raw = m.location?.trim();
    if (!raw) continue;
    const key = raw.toLocaleLowerCase("es-ES");
    const entry = tripGroups.get(key);
    if (entry) {
      entry.items.push(m);
    } else {
      tripGroups.set(key, { label: raw, items: [m] });
    }
  }

  const tripEntries: Array<{ recap: AutoRecap; latestMs: number }> = [];
  for (const [key, group] of tripGroups.entries()) {
    if (group.items.length < 2) continue;
    const chronological = sortAsc(group.items);
    const { coverThumbKey, coverMediaKey } = pickCover(chronological);
    const first = chronological[0];
    const last = chronological[chronological.length - 1];
    tripEntries.push({
      latestMs: Date.parse(last.createdAt) || 0,
      recap: {
        id: `trip:${key}`,
        kind: "trip",
        title: `Viaje a ${group.label}`,
        subtitle: formatDateRange(first.createdAt, last.createdAt),
        coverThumbKey,
        coverMediaKey,
        memories: chronological,
      },
    });
  }
  tripEntries.sort((a, b) => b.latestMs - a.latestMs);

  // 2. Monthly recaps grouped by YYYY-MM in Europe/Madrid (>= 2 memories)
  const monthGroups = new Map<string, MemoryRecord[]>();
  for (const m of memories) {
    const ym = getMadridYearMonth(m.createdAt);
    const list = monthGroups.get(ym) ?? [];
    list.push(m);
    monthGroups.set(ym, list);
  }

  const monthEntries: Array<{ recap: AutoRecap; ym: string }> = [];
  for (const [ym, items] of monthGroups.entries()) {
    if (items.length < 2) continue;
    const chronological = sortAsc(items);
    const { coverThumbKey, coverMediaKey } = pickCover(chronological);
    const uniqueCities = Array.from(
      new Set(
        chronological
          .map((m) => m.location?.trim())
          .filter((loc): loc is string => Boolean(loc))
      )
    );
    monthEntries.push({
      ym,
      recap: {
        id: `month:${ym}`,
        kind: "month",
        title: formatMonthTitle(chronological[0].createdAt),
        subtitle:
          uniqueCities.length > 0
            ? uniqueCities.slice(0, 3).join(" · ")
            : `${chronological.length} recuerdos`,
        coverThumbKey,
        coverMediaKey,
        memories: chronological,
      },
    });
  }
  monthEntries.sort((a, b) => b.ym.localeCompare(a.ym));

  const combined: AutoRecap[] = [
    ...tripEntries.map((e) => e.recap),
    ...monthEntries.map((e) => e.recap),
  ];

  if (combined.length > 0) return combined;

  // 3. Fallback highlight recap when there is at least 1 memory but <2 per trip/month
  const chronological = sortAsc(memories);
  const { coverThumbKey, coverMediaKey } = pickCover(chronological);
  return [
    {
      id: "all",
      kind: "all",
      title: "Tus primeros recuerdos",
      subtitle: chronological[0].location?.trim() || "Resumen hasta hoy",
      coverThumbKey,
      coverMediaKey,
      memories: chronological,
    },
  ];
}
