import { describe, expect, it } from "vitest";
import { clearCachedFrameState, loadCachedFrameState, saveCachedFrameState } from "./offline-store";

describe("offline-store", () => {
  it("persists and loads cached frame state cleanly using fallback when IndexedDB is unavailable", async () => {
    await clearCachedFrameState();
    expect(await loadCachedFrameState()).toBeNull();

    const sample = {
      settings: {
        frameId: "00000000-0000-4000-8000-000000000001",
        senderName: "Alex",
        recipientLabel: "casa",
        familyMembers: ["Mamá"],
        setupCompleted: true,
        albumMode: "slideshow" as const,
        pinnedMemoryId: null,
        slideshowIntervalSec: 25,
        returnDate: null,
        erasmusCity: "Cracovia",
        erasmusLat: 50.06,
        erasmusLon: 19.94,
        homeCity: null,
        homeLat: null,
        homeLon: null,
        nightStart: "23:00",
        nightEnd: "08:00",
        welcomeLetter: "Hola",
        welcomeOpenedAt: "2026-12-25T10:00:00Z",
        lastSeenFrameAt: null,
        lastPushSentAt: null,
        reloadNonce: 0,
        syncVersion: 7,
        updatedAt: "2026-12-25T10:00:00Z",
      },
      memories: [],
      savedAt: "2026-12-25T10:00:00Z",
    };

    await saveCachedFrameState(sample);
    const loaded = await loadCachedFrameState();
    expect(loaded?.settings.syncVersion).toBe(7);
    expect(loaded?.settings.senderName).toBe("Alex");
  });
});
