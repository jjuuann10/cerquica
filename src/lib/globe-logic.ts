import type { MemoryRecord } from "@/db/repository";

export interface GlobePin {
  id: string;
  name: string;
  lat: number;
  lon: number;
  count: number;
  latestThumbKey: string | null;
  memoryIds: string[];
}

export interface SavedLocation {
  name: string;
  lat: number | null;
  lon: number | null;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function clusterMemoriesForGlobe(memories: MemoryRecord[], radiusKm = 15): GlobePin[] {
  const sorted = [...memories]
    .filter(
      (m): m is MemoryRecord & { locationLat: number; locationLon: number } =>
        typeof m.locationLat === "number" &&
        Number.isFinite(m.locationLat) &&
        typeof m.locationLon === "number" &&
        Number.isFinite(m.locationLon)
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const clusters: {
    nameCounts: Map<string, number>;
    fallbackName: string;
    latSum: number;
    lonSum: number;
    count: number;
    latestThumbKey: string | null;
    memoryIds: string[];
  }[] = [];

  for (const memory of sorted) {
    const label = memory.location?.trim() || "Lugar visitado";
    let matched = clusters.find((c) => {
      const cLat = c.latSum / c.count;
      const cLon = c.lonSum / c.count;
      return haversineKm(cLat, cLon, memory.locationLat, memory.locationLon) <= radiusKm;
    });

    if (!matched) {
      matched = {
        nameCounts: new Map<string, number>(),
        fallbackName: label,
        latSum: 0,
        lonSum: 0,
        count: 0,
        latestThumbKey: memory.thumbKey ?? (memory.type === "photo" ? memory.mediaKey : null),
        memoryIds: [],
      };
      clusters.push(matched);
    }

    matched.latSum += memory.locationLat;
    matched.lonSum += memory.locationLon;
    matched.count += 1;
    matched.memoryIds.push(memory.id);
    if (!matched.latestThumbKey && (memory.thumbKey || memory.type === "photo")) {
      matched.latestThumbKey = memory.thumbKey ?? memory.mediaKey;
    }
    matched.nameCounts.set(label, (matched.nameCounts.get(label) ?? 0) + 1);
  }

  return clusters.map((c, idx) => {
    let bestName = c.fallbackName;
    let bestCount = -1;
    for (const [name, cnt] of c.nameCounts.entries()) {
      if (cnt > bestCount) {
        bestName = name;
        bestCount = cnt;
      }
    }
    return {
      id: `pin-${idx}-${bestName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name: bestName,
      lat: c.latSum / c.count,
      lon: c.lonSum / c.count,
      count: c.count,
      latestThumbKey: c.latestThumbKey,
      memoryIds: c.memoryIds,
    };
  });
}

export function getRecentLocations(memories: MemoryRecord[], limit = 6): SavedLocation[] {
  const seen = new Set<string>();
  const result: SavedLocation[] = [];
  const sorted = [...memories].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  for (const m of sorted) {
    const name = m.location?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ name, lat: m.locationLat, lon: m.locationLon });
    if (result.length >= limit) break;
  }
  return result;
}
