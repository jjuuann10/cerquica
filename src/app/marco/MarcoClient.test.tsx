import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { clearCachedFrameState } from "@/lib/offline-store";
import { MarcoClient } from "./MarcoClient";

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
    returnDate: "2027-06-01",
    erasmusCity: "Cracovia",
    erasmusLat: 50.0647,
    erasmusLon: 19.945,
    homeCity: "Murcia",
    homeLat: 37.9922,
    homeLon: -1.1307,
    nightStart: "03:00",
    nightEnd: "03:01",
    welcomeLetter: "Querida familia, felices fiestas.",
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
    caption: `Recuerdo ${id}`,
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
    seenAt: "2026-12-25T10:00:00Z",
    createdAt: `2026-12-25T10:0${id.slice(-1)}:00Z`,
    ...overrides,
  };
}

beforeEach(async () => {
  await clearCachedFrameState();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MarcoClient", () => {
  it("shows first-open Christmas envelope when welcomeOpenedAt is null and opens it via API", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(
          JSON.stringify({ settings: makeSettings({ welcomeOpenedAt: null }), memories: [makeMemory("1")], unreadQueue: [] }),
          { status: 200 }
        );
      }
      if (url.includes("/api/frame/welcome-open")) {
        return new Response(
          JSON.stringify({ settings: makeSettings({ welcomeOpenedAt: "2026-12-25T10:00:00Z" }) }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="https://cdn.example.com" />);

    const openEnvelopeBtn = await screen.findByRole("button", { name: /Toca para abrir/i });
    fireEvent.click(openEnvelopeBtn);
    expect(screen.getByText(/Querida familia, felices fiestas/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Entrar a Cerquica/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/frame/welcome-open", expect.objectContaining({ method: "POST" }));
    });
  });

  it("locks into cumulative gift inbox until every unseen item is opened in FIFO order", async () => {
    const m1 = makeMemory("1", { caption: "Primero", seenAt: null, createdAt: "2026-12-25T10:00:00Z" });
    const m2 = makeMemory("2", { caption: "Segundo", seenAt: null, createdAt: "2026-12-25T10:05:00Z" });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(JSON.stringify({ settings: makeSettings(), memories: [m2, m1], unreadQueue: [m1, m2] }), {
          status: 200,
        });
      }
      if (url.includes("/api/frame/seen")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { memoryId: string };
        return new Response(
          JSON.stringify({ memory: { ...(body.memoryId === "1" ? m1 : m2), seenAt: "2026-12-25T11:00:00Z" } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="https://cdn.example.com" />);

    expect(await screen.findByText(/Alex os ha mandado algo/i)).toBeInTheDocument();
    expect(screen.getByText(/2 recuerdos nuevos por abrir/i)).toBeInTheDocument();

    // Open gift box -> shows FIFO item #1 ("Primero")
    fireEvent.click(screen.getByRole("button", { name: /Abrir regalo/i }));
    expect(await screen.findByText("Primero")).toBeInTheDocument();

    // Confirm #1 -> must stay in gift unboxing and show #2 ("Segundo")
    fireEvent.click(screen.getByRole("button", { name: /Abrir siguiente/i }));
    expect(await screen.findByText("Segundo")).toBeInTheDocument();

    // Confirm #2 -> returns to normal frame mode
    fireEvent.click(screen.getByRole("button", { name: /Todo visto/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Todo visto/i)).not.toBeInTheDocument();
    });
  });

  it("renders clean frame mode with direct bottom-right caption, subtle tap hint, and swipe-up menu with family members + replayable letter", async () => {
    const m1 = makeMemory("1", { caption: "Atardecer bonito", location: "Cracovia" });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(JSON.stringify({ settings: makeSettings(), memories: [m1], unreadQueue: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ weather: { city: "Cracovia", tempC: 3, icon: "snow", description: "Nieve" } }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="https://cdn.example.com" />);

    // Caption + location with date visible directly on image, menu hidden initially
    expect(await screen.findByText("Atardecer bonito")).toBeInTheDocument();
    expect(screen.getByText(/Cracovia · 25 dic 2026/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Galería/i })).not.toBeInTheDocument();

    const frameStage = screen.getByTestId("frame-stage");
    // Single tap shows subtle hint without opening menu
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 200, clientY: 300 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 200, clientY: 300 }] });
    expect(await screen.findByText(/Desliza hacia arriba para abrir el menú/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Galería/i })).not.toBeInTheDocument();

    // Swipe up >= 60px opens menu with Galería, Mapa, Carta, and Te echo de menos
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 200, clientY: 400 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 200, clientY: 280 }] });
    expect(await screen.findByRole("button", { name: /Galería/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mapa/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Carta/i })).toBeInTheDocument();

    // Tapping "Te echo de menos" reveals family member buttons (Mamá, Papá)
    fireEvent.click(screen.getByRole("button", { name: /Te echo de menos/i }));
    expect(await screen.findByRole("button", { name: "Mamá" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Papá" })).toBeInTheDocument();

    // R2 image uses crossOrigin="anonymous" so Service Worker receives 200 OK instead of opaque status 0
    const img = screen.getByAltText("Atardecer bonito");
    expect(img).toHaveAttribute("crossorigin", "anonymous");
  });

  it("advances slideshow cleanly when slideshowIntervalSec >= 30 across 30s clock ticks and does not re-fetch weather on pin", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const m1 = makeMemory("1", { caption: "Slide Uno" });
    const m2 = makeMemory("2", { caption: "Slide Dos" });
    let weatherCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(
          JSON.stringify({ settings: makeSettings({ slideshowIntervalSec: 45 }), memories: [m1, m2], unreadQueue: [] }),
          { status: 200 }
        );
      }
      if (url.includes("/api/frame/weather")) {
        weatherCalls += 1;
        return new Response(JSON.stringify({ weather: { city: "Cracovia", tempC: 3, icon: "snow", description: "Nieve" } }), { status: 200 });
      }
      if (url.includes("/api/frame/pin")) {
        return new Response(
          JSON.stringify({ settings: makeSettings({ slideshowIntervalSec: 45, albumMode: "pinned", pinnedMemoryId: "2" }) }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ version: 1 }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      render(<MarcoClient r2PublicUrl="https://cdn.example.com" />);
      expect(await screen.findByText("Slide Uno")).toBeInTheDocument();

      // Advance past both a 30s clock tick AND the 45s slideshow interval
      await vi.advanceTimersByTimeAsync(46_000);
      expect(await screen.findByText("Slide Dos")).toBeInTheDocument();

      // Pinning must NOT re-trigger /api/frame/weather
      const initialWeatherCalls = weatherCalls;
      const frameStage = screen.getByTestId("frame-stage");
      fireEvent.touchStart(frameStage, { touches: [{ clientX: 200, clientY: 400 }] });
      fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 200, clientY: 280 }] });
      fireEvent.click(await screen.findByRole("button", { name: /Fijar foto/i }));
      await vi.advanceTimersByTimeAsync(200);
      expect(weatherCalls).toBe(initialWeatherCalls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows waking Night Mode for 15 minutes on tap and immediately reveals pending gifts", async () => {
    // 00:30 Europe/Madrid -> inside 23:00-08:00 night window
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-25T23:30:00Z") });
    const unseenGift = makeMemory("gift-1", { caption: "Cena en Cracovia", seenAt: null });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(
          JSON.stringify({
            settings: makeSettings({ nightStart: "23:00", nightEnd: "08:00" }),
            memories: [unseenGift],
            unreadQueue: [unseenGift],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      render(<MarcoClient r2PublicUrl="/api/media" />);

      // Standby night mode shows the clock, pending gift hint, and wake button immediately without tapping first
      await screen.findByTestId("night-mode-screen");
      expect(screen.getByText(/Hay 1 regalo nuevo esperando/i)).toBeInTheDocument();
      const wakeBtn = screen.getByRole("button", { name: /Despertar 15 min/i });
      fireEvent.click(wakeBtn);

      expect(await screen.findByText(/Alex os ha mandado algo/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows automatic trip & monthly recaps in Gallery and plays them in fullscreen ReproductorResumen", async () => {
    const m1 = makeMemory("1", {
      caption: "Puente de Carlos",
      location: "Praga",
      createdAt: "2026-12-10T10:00:00Z",
    });
    const m2 = makeMemory("2", {
      caption: "Reloj astronómico",
      location: "Praga",
      createdAt: "2026-12-11T15:00:00Z",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(
          JSON.stringify({ settings: makeSettings(), memories: [m2, m1], unreadQueue: [] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="/api/media" />);
    expect(await screen.findByText("Reloj astronómico")).toBeInTheDocument();

    // Open swipe-up menu -> Gallery
    const frameStage = screen.getByTestId("frame-stage");
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 200, clientY: 400 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 200, clientY: 280 }] });
    fireEvent.click(await screen.findByRole("button", { name: /Galería/i }));

    expect(await screen.findByText(/Resúmenes automáticos/i)).toBeInTheDocument();
    const tripRecapCard = screen.getByRole("button", { name: /Viaje a Praga/i });
    fireEvent.click(tripRecapCard);

    // Fullscreen movie player opens in chronological order (m1 first)
    const playerDialog = await screen.findByRole("dialog", { name: /Resumen: Viaje a Praga/i });
    expect(playerDialog).toBeInTheDocument();
    expect(within(playerDialog).getByText("Puente de Carlos")).toBeInTheDocument();

    // Next button advances to m2 inside the recap player
    fireEvent.click(within(playerDialog).getByRole("button", { name: /Siguiente recuerdo/i }));
    expect(await within(playerDialog).findByText("Reloj astronómico")).toBeInTheDocument();
  });

  it("spawns heart at exact double-tap coordinates as a silent heart (no miss_you) and sends named miss_you cleanly from menu", async () => {
    const m1 = makeMemory("1", { caption: "Foto bonita" });
    const reactionPayloads: Array<{ kind: string; fromMember: string | null }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(JSON.stringify({ settings: makeSettings(), memories: [m1], unreadQueue: [] }), {
          status: 200,
        });
      }
      if (url.includes("/api/frame/reactions")) {
        reactionPayloads.push(JSON.parse(String(init?.body ?? "{}")) as { kind: string; fromMember: string | null });
        return new Response(JSON.stringify({ reaction: { id: "r1" }, notified: false, throttled: false }), {
          status: 201,
        });
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="/api/media" />);
    expect(await screen.findByText("Foto bonita")).toBeInTheDocument();

    const frameStage = screen.getByTestId("frame-stage");
    // Double-tap at (142, 268) on the photo -> heart spawns at (142px, 268px) and posts kind="heart"
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 142, clientY: 268 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 142, clientY: 268 }] });
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 142, clientY: 268 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 142, clientY: 268 }] });

    const burst = await screen.findByTestId("heart-burst");
    expect(burst).toHaveStyle({ left: "142px", top: "268px" });
    await waitFor(() => {
      expect(reactionPayloads).toHaveLength(1);
    });
    expect(reactionPayloads[0]).toMatchObject({ kind: "heart", fromMember: null });

    // Open menu and rapidly tap "Te echo de menos" -> "Papá" (must NOT fire ghost null miss_you)
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 200, clientY: 400 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 200, clientY: 280 }] });
    const missYouBtn = await screen.findByRole("button", { name: /Te echo de menos/i });
    fireEvent.touchStart(missYouBtn, { touches: [{ clientX: 200, clientY: 500 }] });
    fireEvent.touchEnd(missYouBtn, { changedTouches: [{ clientX: 200, clientY: 500 }] });
    fireEvent.click(missYouBtn);

    const papaBtn = await screen.findByRole("button", { name: "Papá" });
    fireEvent.touchStart(papaBtn, { touches: [{ clientX: 200, clientY: 500 }] });
    fireEvent.touchEnd(papaBtn, { changedTouches: [{ clientX: 200, clientY: 500 }] });
    fireEvent.click(papaBtn);

    await waitFor(() => {
      expect(reactionPayloads).toHaveLength(2);
    });
    expect(reactionPayloads[1]).toMatchObject({ kind: "miss_you", fromMember: "Papá" });
  });

  it("attributes multiple authors in gift inbox headline and signs postcards with the memory author", async () => {
    const m1 = makeMemory("1", {
      type: "note",
      caption: "¡Hola desde Sevilla!",
      mediaKey: null,
      thumbKey: null,
      mimeType: null,
      authorName: "Marta",
      seenAt: null,
      createdAt: "2026-12-25T10:00:00Z",
    });
    const m2 = makeMemory("2", {
      caption: "Nieve en el parque",
      authorName: "Juan",
      seenAt: null,
      createdAt: "2026-12-25T10:05:00Z",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(
          JSON.stringify({ settings: makeSettings({ senderName: "Juan" }), memories: [m2, m1], unreadQueue: [m1, m2] }),
          { status: 200 }
        );
      }
      if (url.includes("/api/frame/seen")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { memoryId: string };
        return new Response(
          JSON.stringify({ memory: { ...(body.memoryId === "1" ? m1 : m2), seenAt: "2026-12-25T11:00:00Z" } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="/api/media" />);

    expect(await screen.findByText(/Marta y Juan os han mandado algo/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Abrir regalo/i }));
    expect(await screen.findByText(/¡Hola desde Sevilla!/i)).toBeInTheDocument();
    expect(screen.getByText(/— Marta/i)).toBeInTheDocument();
    expect(screen.getByText(/Regalo de Marta/i)).toBeInTheDocument();
  });

  it("applies directional slide animation on horizontal swipe and cleans up the outgoing slide", async () => {
    const m1 = makeMemory("1", { caption: "Foto uno", createdAt: "2026-12-20T10:00:00Z" });
    const m2 = makeMemory("2", { caption: "Foto dos", createdAt: "2026-12-21T10:00:00Z" });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(
          JSON.stringify({ settings: makeSettings(), memories: [m2, m1], unreadQueue: [] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="/api/media" />);
    expect(await screen.findByText("Foto dos")).toBeInTheDocument();

    const frameStage = screen.getByTestId("frame-stage");
    // Swipe right-to-left -> next photo with slide-in-right / slide-out-left
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 300, clientY: 200 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 120, clientY: 205 }] });

    const outgoing = screen.getByTestId("slide-outgoing");
    const current = screen.getByTestId("slide-current");
    expect(outgoing.className).toContain("animate-frame-slide-out-left");
    expect(current.className).toContain("animate-frame-slide-in-right");
    expect(within(current).getByText("Foto uno")).toBeInTheDocument();

    // After transition duration (~400ms), outgoing slide is unmounted
    await waitFor(() => {
      expect(screen.queryByTestId("slide-outgoing")).not.toBeInTheDocument();
    });
  });

  it("shows honest warning feedback when miss-you reaction fails delivery or is throttled", async () => {
    const m1 = makeMemory("1", { caption: "Foto test" });
    let callCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/frame/state")) {
        return new Response(JSON.stringify({ settings: makeSettings(), memories: [m1], unreadQueue: [] }), {
          status: 200,
        });
      }
      if (url.includes("/api/frame/reactions")) {
        callCount += 1;
        if (callCount === 1) {
          return new Response(
            JSON.stringify({ reaction: { id: "r1" }, notified: false, throttled: false, delivered: 0, total: 1 }),
            { status: 201 }
          );
        }
        return new Response(
          JSON.stringify({ reaction: { id: "r2" }, notified: false, throttled: true, delivered: 0, total: 0 }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({ weather: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MarcoClient r2PublicUrl="/api/media" />);
    expect(await screen.findByText("Foto test")).toBeInTheDocument();

    const frameStage = screen.getByTestId("frame-stage");
    fireEvent.touchStart(frameStage, { touches: [{ clientX: 200, clientY: 400 }] });
    fireEvent.touchEnd(frameStage, { changedTouches: [{ clientX: 200, clientY: 280 }] });

    fireEvent.click(await screen.findByRole("button", { name: /Te echo de menos/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Mamá" }));
    expect(await screen.findByText(/no se pudo entregar al móvil/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Te echo de menos/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Papá" }));
    expect(await screen.findByText(/Aviso ya enviado hace unos segundos/i)).toBeInTheDocument();
  });
});
