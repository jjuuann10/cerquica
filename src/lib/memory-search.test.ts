import { describe, expect, it } from "vitest";
import type { MemoryRecord } from "@/db/repository";
import { filterMemoriesByQuery } from "./memory-search";

function makeMem(id: string, overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id,
    type: "photo",
    caption: "Cena navideña",
    location: "Cracovia",
    locationLat: 50.06,
    locationLon: 19.94,
    mediaKey: `media/${id}.webp`,
    thumbKey: `thumbs/${id}.jpg`,
    mimeType: "image/webp",
    width: 1200,
    height: 800,
    durationSec: null,
    forMorning: false,
    seenAt: null,
    createdAt: "2026-12-14T12:00:00Z",
    ...overrides,
  };
}

describe("filterMemoriesByQuery", () => {
  const items: MemoryRecord[] = [
    makeMem("1", { caption: "Paseo nevado por el centro", location: "Cracovia", createdAt: "2026-12-14T12:00:00Z" }),
    makeMem("2", { caption: "Puente de Carlos al atardecer", location: "Praga", createdAt: "2026-11-03T12:00:00Z" }),
    makeMem("3", { caption: "Café vienés", location: "Viena", createdAt: "2027-01-20T12:00:00Z" }),
  ];

  it("matches by description (accent-insensitive), location, and date formats", () => {
    expect(filterMemoriesByQuery(items, "cafe vienes").map((m) => m.id)).toEqual(["3"]);
    expect(filterMemoriesByQuery(items, "praga").map((m) => m.id)).toEqual(["2"]);
    expect(filterMemoriesByQuery(items, "14/12/2026").map((m) => m.id)).toEqual(["1"]);
    expect(filterMemoriesByQuery(items, "noviembre").map((m) => m.id)).toEqual(["2"]);
    expect(filterMemoriesByQuery(items, "2027-01-20").map((m) => m.id)).toEqual(["3"]);
    expect(filterMemoriesByQuery(items, "cracovia dic").map((m) => m.id)).toEqual(["1"]);
  });

  it("returns all items on blank query", () => {
    expect(filterMemoriesByQuery(items, "   ")).toHaveLength(3);
  });
});
