import { describe, expect, it } from "vitest";
import type { MemoryRecord } from "@/db/repository";
import { buildAutoRecaps } from "./recap-logic";

function mem(id: string, overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id,
    type: "photo",
    caption: `Foto ${id}`,
    location: "Cracovia",
    locationLat: 50.0647,
    locationLon: 19.945,
    mediaKey: `media/${id}.webp`,
    thumbKey: `thumbs/${id}.jpg`,
    mimeType: "image/webp",
    width: 1200,
    height: 800,
    durationSec: null,
    forMorning: false,
    seenAt: "2026-12-20T10:00:00Z",
    createdAt: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

describe("buildAutoRecaps", () => {
  it("groups memories into automatic trip recaps (by location >= 2) and monthly recaps (by month >= 2) in chronological playback order", () => {
    const memories: MemoryRecord[] = [
      mem("1", { location: "Praga", createdAt: "2026-12-10T10:00:00Z" }),
      mem("2", { location: "Praga", createdAt: "2026-12-11T15:00:00Z" }),
      mem("3", { location: "Cracovia", createdAt: "2027-01-05T10:00:00Z" }),
      mem("4", { location: "Cracovia", createdAt: "2027-01-12T10:00:00Z" }),
      mem("5", { location: "Viena", createdAt: "2027-01-15T10:00:00Z" }),
    ];

    const recaps = buildAutoRecaps(memories);

    const prague = recaps.find((r) => r.kind === "trip" && r.title.includes("Praga"));
    expect(prague).toBeDefined();
    expect(prague?.memories.map((m) => m.id)).toEqual(["1", "2"]); // chronological for movie playback
    expect(prague?.coverThumbKey).toBe("thumbs/2.jpg");

    const krakow = recaps.find((r) => r.kind === "trip" && r.title.includes("Cracovia"));
    expect(krakow?.memories).toHaveLength(2);

    // Viena only has 1 memory -> no trip recap yet
    expect(recaps.find((r) => r.kind === "trip" && r.title.includes("Viena"))).toBeUndefined();

    // Monthly recaps for December 2026 (2 items) and January 2027 (3 items)
    const months = recaps.filter((r) => r.kind === "month");
    expect(months).toHaveLength(2);
    expect(months[0].memories).toHaveLength(3); // newest month first (Jan 2027)
  });

  it("provides a single highlight recap when there is at least 1 memory but fewer than 2 per trip/month", () => {
    const recaps = buildAutoRecaps([mem("only", { location: "Cracovia" })]);
    expect(recaps).toHaveLength(1);
    expect(recaps[0].kind).toBe("all");
    expect(recaps[0].memories).toHaveLength(1);
  });

  it("returns empty array when there are no memories", () => {
    expect(buildAutoRecaps([])).toEqual([]);
  });
});
