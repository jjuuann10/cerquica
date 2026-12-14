import { describe, expect, it } from "vitest";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import {
  buildSlideshowDeck,
  calculateDaysUntilReturn,
  getUnreadQueue,
  isNightTime,
  resolveFrameMode,
} from "./frame-logic";

function makeSettings(overrides: Partial<FrameSettingsRecord> = {}): FrameSettingsRecord {
  return {
    frameId: "00000000-0000-4000-8000-000000000001",
    senderName: "Alex",
    recipientLabel: "casa",
    familyMembers: ["Mamá", "Papá"],
    setupCompleted: true,
    albumMode: "slideshow",
    pinnedMemoryId: null,
    slideshowIntervalSec: 25,
    returnDate: "2027-02-01",
    erasmusCity: "Cracovia",
    erasmusLat: 50.0647,
    erasmusLon: 19.945,
    homeCity: "Madrid",
    homeLat: 40.4168,
    homeLon: -3.7038,
    nightStart: "23:00",
    nightEnd: "08:00",
    welcomeLetter: "Hola familia",
    welcomeOpenedAt: "2026-12-25T09:00:00Z",
    lastSeenFrameAt: null,
    lastPushSentAt: null,
    reloadNonce: 0,
    syncVersion: 1,
    updatedAt: "2026-12-25T09:00:00Z",
    ...overrides,
  };
}

function makeMemory(id: string, overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id,
    type: "photo",
    caption: `Foto ${id}`,
    location: null,
    locationLat: null,
    locationLon: null,
    mediaKey: `media/${id}.webp`,
    thumbKey: `thumbs/${id}.jpg`,
    mimeType: "image/webp",
    width: 1200,
    height: 800,
    durationSec: null,
    forMorning: false,
    seenAt: "2026-12-25T10:00:00Z",
    createdAt: `2026-12-25T10:0${id.slice(0, 1)}:00Z`,
    ...overrides,
  };
}

describe("isNightTime (Europe/Madrid)", () => {
  it("evaluates cross-midnight 23:00-08:00 in Europe/Madrid regardless of server UTC", () => {
    // 22:30 UTC in December = 23:30 CET (Madrid) -> night
    expect(isNightTime(new Date("2026-12-20T22:30:00Z"), "23:00", "08:00")).toBe(true);
    // 23:00 UTC in December = 00:00 CET -> night
    expect(isNightTime(new Date("2026-12-20T23:00:00Z"), "23:00", "08:00")).toBe(true);
    // 02:15 UTC = 03:15 CET -> night
    expect(isNightTime(new Date("2026-12-21T02:15:00Z"), "23:00", "08:00")).toBe(true);
    // 07:00 UTC = 08:00 CET -> day (end exclusive)
    expect(isNightTime(new Date("2026-12-21T07:00:00Z"), "23:00", "08:00")).toBe(false);
    // 13:00 UTC = 14:00 CET -> day
    expect(isNightTime(new Date("2026-12-21T13:00:00Z"), "23:00", "08:00")).toBe(false);
  });

  it("handles same-day quiet windows too", () => {
    expect(isNightTime(new Date("2026-12-21T13:30:00Z"), "14:00", "16:00")).toBe(true);
    expect(isNightTime(new Date("2026-12-21T15:30:00Z"), "14:00", "16:00")).toBe(false);
  });
});

describe("resolveFrameMode & FIFO cumulative gift inbox", () => {
  const noon = new Date("2026-12-25T11:00:00Z");

  it("shows welcome first when welcomeOpenedAt is null", () => {
    const res = resolveFrameMode(makeSettings({ welcomeOpenedAt: null }), [makeMemory("1", { seenAt: null })], noon);
    expect(res.mode).toBe("welcome");
  });

  it("shows night before gifts during night hours, unless temporarily woken for 15 minutes", () => {
    const lateNight = new Date("2026-12-25T23:15:00Z"); // 00:15 Madrid
    const gift = makeMemory("1", { seenAt: null });

    const sleeping = resolveFrameMode(makeSettings(), [gift], lateNight);
    expect(sleeping.mode).toBe("night");

    // Woken for 15 minutes -> exits night mode and reveals pending gift
    const wakeUntil = lateNight.getTime() + 15 * 60_000;
    const awake = resolveFrameMode(makeSettings(), [gift], lateNight, { wakeOverrideUntilMs: wakeUntil });
    expect(awake.mode).toBe("gift_inbox");

    // Once 15 minutes expire -> returns to night mode
    const after15m = new Date(wakeUntil + 1000);
    const backToSleep = resolveFrameMode(makeSettings(), [gift], after15m, { wakeOverrideUntilMs: wakeUntil });
    expect(backToSleep.mode).toBe("night");
  });

  it("orders unread gifts FIFO and stays locked in gift_inbox when a 3rd gift arrives mid-unboxing", () => {
    const m1 = makeMemory("1", { seenAt: null, createdAt: "2026-12-25T10:00:00Z" });
    const m2 = makeMemory("2", { seenAt: null, createdAt: "2026-12-25T10:05:00Z" });
    const m3 = makeMemory("3", { seenAt: null, createdAt: "2026-12-25T10:10:00Z" });

    const r1 = resolveFrameMode(makeSettings(), [m2, m1], noon);
    expect(r1.mode).toBe("gift_inbox");
    expect(r1.unreadQueue.map((m) => m.id)).toEqual(["1", "2"]);

    // Gift 1 opened, Gift 3 arrives while Gift 2 is still unseen -> stays in gift_inbox [2, 3]
    const r2 = resolveFrameMode(makeSettings(), [m3, m2, { ...m1, seenAt: "2026-12-25T11:01:00Z" }], noon);
    expect(r2.mode).toBe("gift_inbox");
    expect(r2.unreadQueue.map((m) => m.id)).toEqual(["2", "3"]);

    // Once all 3 are seen -> returns to normal frame mode
    const r3 = resolveFrameMode(
      makeSettings(),
      [
        { ...m3, seenAt: "2026-12-25T11:03:00Z" },
        { ...m2, seenAt: "2026-12-25T11:02:00Z" },
        { ...m1, seenAt: "2026-12-25T11:01:00Z" },
      ],
      noon
    );
    expect(r3.mode).toBe("frame");
    expect(getUnreadQueue([])).toEqual([]);
  });

  it("flags isMorningGift when any unread item has forMorning=true", () => {
    const morning = makeMemory("1", { type: "note", mediaKey: null, forMorning: true, seenAt: null });
    const res = resolveFrameMode(makeSettings(), [morning], noon);
    expect(res.mode).toBe("gift_inbox");
    expect(res.isMorningGift).toBe(true);
  });
});

describe("buildSlideshowDeck & calculateDaysUntilReturn", () => {
  it("interleaves a countdown slide every 5 memories when returnDate is today or future", () => {
    const items = Array.from({ length: 6 }, (_, i) =>
      makeMemory(String(i + 1), { createdAt: `2026-12-25T10:0${i}:00Z` })
    );
    const deck = buildSlideshowDeck(
      items,
      makeSettings({ returnDate: "2027-01-10" }),
      new Date("2026-12-25T12:00:00Z")
    );
    expect(deck).toHaveLength(7);
    expect(deck[5]).toEqual({ kind: "countdown", daysLeft: 16 });
    expect(calculateDaysUntilReturn("2026-12-25", new Date("2026-12-25T12:00:00Z"))).toBe(0);
    expect(calculateDaysUntilReturn("2026-12-20", new Date("2026-12-25T12:00:00Z"))).toBe(-5);
  });

  it("returns only the pinned memory when albumMode is pinned", () => {
    const m1 = makeMemory("1");
    const m2 = makeMemory("2");
    const deck = buildSlideshowDeck(
      [m1, m2],
      makeSettings({ albumMode: "pinned", pinnedMemoryId: "2" }),
      new Date("2026-12-25T12:00:00Z")
    );
    expect(deck).toEqual([{ kind: "memory", memory: m2 }]);
  });
});
