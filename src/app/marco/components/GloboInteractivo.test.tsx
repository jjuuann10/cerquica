import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { clampGlobeZoom, findNearestPin, GloboInteractivo, MAX_GLOBE_ZOOM, MIN_GLOBE_ZOOM } from "./GloboInteractivo";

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

  it("supports deep zoom up to MAX_GLOBE_ZOOM (12x) via zoom buttons and clampGlobeZoom", () => {
    expect(MAX_GLOBE_ZOOM).toBeGreaterThanOrEqual(12);
    expect(clampGlobeZoom(0.1)).toBe(MIN_GLOBE_ZOOM);
    expect(clampGlobeZoom(99)).toBe(MAX_GLOBE_ZOOM);
    expect(clampGlobeZoom(7.5)).toBe(7.5);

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
});
