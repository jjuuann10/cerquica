import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import {
  clampGlobeZoom,
  computeEffectiveDpr,
  findNearestPin,
  GloboInteractivo,
  HIGH_DETAIL_ZOOM_THRESHOLD,
  MAX_GLOBE_ZOOM,
  MIN_GLOBE_ZOOM,
  selectGlobeDetailLevel,
} from "./GloboInteractivo";

const SETTINGS: FrameSettingsRecord = {
  frameId: "00000000-0000-4000-8000-000000000001",
  senderName: "Alex",
  recipientLabel: "casa",
  familyMembers: ["Mamá"],
  setupCompleted: true,
  albumMode: "slideshow",
  pinnedMemoryId: null,
  slideshowIntervalSec: 25,
  returnDate: "2027-06-01",
  erasmusCity: "Cracovia",
  erasmusLat: 50.0647,
  erasmusLon: 19.945,
  homeCity: "Murcia",
  homeLat: 37.9922,
  homeLon: -1.1307,
  nightStart: "23:00",
  nightEnd: "08:00",
  welcomeLetter: "Hola",
  welcomeOpenedAt: "2026-12-25T10:00:00Z",
  lastSeenFrameAt: null,
  lastPushSentAt: null,
  reloadNonce: 0,
  syncVersion: 1,
  updatedAt: "2026-12-25T10:00:00Z",
};

const MEMORIES: MemoryRecord[] = [
  {
    id: "m1",
    type: "photo",
    caption: "Plaza del Mercado",
    location: "Cracovia",
    locationLat: 50.0647,
    locationLon: 19.945,
    mediaKey: "media/m1.webp",
    thumbKey: "thumbs/m1.jpg",
    mimeType: "image/webp",
    width: 1200,
    height: 800,
    durationSec: null,
    forMorning: false,
    seenAt: "2026-12-25T10:00:00Z",
    createdAt: "2026-12-25T10:00:00Z",
  },
  {
    id: "m2",
    type: "video",
    caption: "Nevando en el castillo",
    location: "Cracovia",
    locationLat: 50.054,
    locationLon: 19.935,
    mediaKey: "media/m2.mp4",
    thumbKey: "thumbs/m2.jpg",
    mimeType: "video/mp4",
    width: 1280,
    height: 720,
    durationSec: 12,
    forMorning: false,
    seenAt: "2026-12-25T10:05:00Z",
    createdAt: "2026-12-25T10:05:00Z",
  },
  {
    id: "m3",
    type: "photo",
    caption: "Puente de Carlos",
    location: "Praga",
    locationLat: 50.0865,
    locationLon: 14.4114,
    mediaKey: "media/m3.webp",
    thumbKey: "thumbs/m3.jpg",
    mimeType: "image/webp",
    width: 1200,
    height: 800,
    durationSec: null,
    forMorning: false,
    seenAt: "2026-12-25T10:10:00Z",
    createdAt: "2026-12-25T10:10:00Z",
  },
];

describe("GloboInteractivo", () => {
  it("findNearestPin returns closest visible pin within 36px and ignores backside pins", () => {
    const p1 = { pin: { id: "1", name: "Cracovia", lat: 50, lon: 19, count: 2, latestThumbKey: null, memoryIds: ["m1"] }, x: 100, y: 100, visible: true };
    const p2 = { pin: { id: "2", name: "Oculto", lat: -30, lon: -120, count: 1, latestThumbKey: null, memoryIds: ["m9"] }, x: 102, y: 102, visible: false };

    expect(findNearestPin(115, 110, [p2, p1], 36)?.name).toBe("Cracovia");
    expect(findNearestPin(200, 200, [p2, p1], 36)).toBeNull();
  });

  it("lists destination chips, opens the place drawer with km distance, and selects a memory", () => {
    const onSelectMemory = vi.fn();
    const onClose = vi.fn();

    render(
      <GloboInteractivo
        memories={MEMORIES}
        settings={SETTINGS}
        r2PublicUrl="https://cdn.example.com"
        onSelectMemory={onSelectMemory}
        onClose={onClose}
      />
    );

    const krakowBtn = screen.getByRole("button", { name: /Cracovia/i });
    expect(krakowBtn).toHaveTextContent("2");

    fireEvent.click(krakowBtn);
    expect(screen.getByText(/Plaza del Mercado/i)).toBeInTheDocument();
    expect(screen.getByText(/km de casa/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Plaza del Mercado/i));
    expect(onSelectMemory).toHaveBeenCalledWith("m1");
  });

  it("supports deep zoom up to MAX_GLOBE_ZOOM (40x) via zoom buttons and clampGlobeZoom", () => {
    expect(MAX_GLOBE_ZOOM).toBeGreaterThanOrEqual(40);
    expect(clampGlobeZoom(0.1)).toBe(MIN_GLOBE_ZOOM);
    expect(clampGlobeZoom(99)).toBe(MAX_GLOBE_ZOOM);
    expect(clampGlobeZoom(25.5)).toBe(25.5);

    render(
      <GloboInteractivo
        memories={MEMORIES}
        settings={SETTINGS}
        r2PublicUrl="https://cdn.example.com"
        onSelectMemory={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const zoomIn = screen.getByRole("button", { name: /Acercar/i });
    for (let i = 0; i < 8; i++) {
      fireEvent.click(zoomIn);
    }
    expect(screen.getByText(`${MAX_GLOBE_ZOOM.toFixed(1)}×`)).toBeInTheDocument();
    expect(zoomIn).toBeDisabled();
  });

  it("selects adaptive LOD (110m while moving or low zoom; 50m only when settled at >= 2.5x) and caps DPR", () => {
    expect(HIGH_DETAIL_ZOOM_THRESHOLD).toBe(2.5);
    expect(selectGlobeDetailLevel(1.5, true, true)).toBe("110m");
    expect(selectGlobeDetailLevel(2.49, true, true)).toBe("110m");
    expect(selectGlobeDetailLevel(4.0, false, true)).toBe("110m");
    expect(selectGlobeDetailLevel(4.0, true, false)).toBe("110m");
    expect(selectGlobeDetailLevel(2.5, true, true)).toBe("50m");
    expect(selectGlobeDetailLevel(8.0, true, true)).toBe("50m");

    expect(computeEffectiveDpr(3, false)).toBe(1.5);
    expect(computeEffectiveDpr(2.75, false)).toBe(1.5);
    expect(computeEffectiveDpr(1.25, false)).toBe(1.25);
    expect(computeEffectiveDpr(3, true)).toBe(1.75);
    expect(computeEffectiveDpr(2, true)).toBe(1.75);
    expect(computeEffectiveDpr(1, true)).toBe(1);
    expect(computeEffectiveDpr(0, true)).toBe(1);
  });

  it("renders on demand instead of running an infinite idle 60fps rAF loop", () => {
    vi.useFakeTimers();
    const rafQueue: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const cafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const flushRafOnce = () => {
      const pending = rafQueue.splice(0, rafQueue.length);
      for (const cb of pending) cb(performance.now());
    };

    try {
      render(
        <GloboInteractivo
          memories={MEMORIES}
          settings={SETTINGS}
          r2PublicUrl="https://cdn.example.com"
          onSelectMemory={vi.fn()}
          onClose={vi.fn()}
        />
      );

      // Initial mount schedules a single coalesced frame
      expect(rafQueue.length).toBe(1);
      flushRafOnce();

      // Once drawn and idle, NO additional rAF is scheduled
      expect(rafQueue.length).toBe(0);

      // Clicking zoom triggers on-demand animation frames until target is reached, then stops after settle
      fireEvent.click(screen.getByRole("button", { name: /Acercar/i }));
      expect(rafQueue.length).toBe(1);

      let safety = 0;
      while (rafQueue.length > 0 && safety < 100) {
        flushRafOnce();
        safety += 1;
      }
      expect(safety).toBeGreaterThan(0);
      expect(safety).toBeLessThan(100);
      expect(rafQueue.length).toBe(0);

      // Settle timer fires one final crisp redraw and stops completely
      act(() => {
        vi.advanceTimersByTime(150);
      });
      expect(rafQueue.length).toBe(1);
      flushRafOnce();
      expect(rafQueue.length).toBe(0);
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("updates zoom badge directly during pinch touchMove and syncs zoom controls on touchEnd", () => {
    const { container } = render(
      <GloboInteractivo
        memories={MEMORIES}
        settings={SETTINGS}
        r2PublicUrl="https://cdn.example.com"
        onSelectMemory={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const canvas = container.querySelector("canvas");
    expect(canvas).not.toBeNull();

    // Start 2-finger pinch 100px apart (initial zoom 1.5x)
    fireEvent.touchStart(canvas!, {
      touches: [
        { clientX: 100, clientY: 200 },
        { clientX: 200, clientY: 200 },
      ],
    });

    // Spread fingers to 300px apart -> 3x scale -> 4.5x zoom
    fireEvent.touchMove(canvas!, {
      touches: [
        { clientX: 50, clientY: 200 },
        { clientX: 350, clientY: 200 },
      ],
    });
    expect(screen.getByText("4.5×")).toBeInTheDocument();

    // Spread further to hit MAX_GLOBE_ZOOM (40.0x)
    fireEvent.touchMove(canvas!, {
      touches: [
        { clientX: 0, clientY: 200 },
        { clientX: 3000, clientY: 200 },
      ],
    });
    expect(screen.getByText(`${MAX_GLOBE_ZOOM.toFixed(1)}×`)).toBeInTheDocument();

    // Lift fingers -> React zoom state syncs and disables zoom-in button
    fireEvent.touchEnd(canvas!, { touches: [] });
    expect(screen.getByRole("button", { name: /Acercar/i })).toBeDisabled();
  });
});
