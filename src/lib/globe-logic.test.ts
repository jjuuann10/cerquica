import { describe, expect, it } from "vitest";
import type { MemoryRecord } from "@/db/repository";
import { clusterMemoriesForGlobe, getRecentLocations, haversineKm } from "./globe-logic";

function mem(id: string, location: string | null, lat: number | null, lon: number | null, createdAt: string): MemoryRecord {
  return {
    id,
    type: "photo",
    caption: null,
    location,
    locationLat: lat,
    locationLon: lon,
    mediaKey: `media/${id}.webp`,
    thumbKey: `thumbs/${id}.jpg`,
    mimeType: "image/webp",
    width: 800,
    height: 600,
    durationSec: null,
    forMorning: false,
    seenAt: createdAt,
    createdAt,
  };
}

describe("globe-logic", () => {
  it("clusters memories within 15 km, ignores null coordinates, and computes Haversine distance", () => {
    const memories = [
      mem("1", "Cracovia", 50.0647, 19.945, "2026-12-01T10:00:00Z"),
      mem("2", "Cracovia", 50.0619, 19.9368, "2026-12-02T10:00:00Z"),
      mem("3", "Praga", 50.0755, 14.4378, "2026-12-03T10:00:00Z"),
      mem("4", "Solo texto", null, null, "2026-12-04T10:00:00Z"),
    ];

    const pins = clusterMemoriesForGlobe(memories, 15);
    expect(pins).toHaveLength(2);
    const krakow = pins.find((p) => p.memoryIds.includes("1"));
    expect(krakow?.count).toBe(2);
    expect(krakow?.name).toBe("Cracovia");
    expect(Math.round(haversineKm(40.4168, -3.7038, 50.0647, 19.945))).toBeGreaterThan(2000);
  });

  it("extracts deduplicated recent locations preserving coordinates", () => {
    const memories = [
      mem("1", "Cracovia", 50.0647, 19.945, "2026-12-01T10:00:00Z"),
      mem("2", "Praga", 50.0755, 14.4378, "2026-12-03T10:00:00Z"),
      mem("3", "Cracovia", 50.0647, 19.945, "2026-12-05T10:00:00Z"),
    ];
    const recent = getRecentLocations(memories, 5);
    expect(recent.map((l) => l.name)).toEqual(["Cracovia", "Praga"]);
    expect(recent[0].lat).toBeCloseTo(50.0647, 3);
  });
});
