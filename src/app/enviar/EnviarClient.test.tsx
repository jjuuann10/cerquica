import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { EnviarClient } from "./EnviarClient";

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
    nightStart: "23:00",
    nightEnd: "08:00",
    welcomeLetter: "Hola familia",
    welcomeOpenedAt: "2026-12-25T10:00:00Z",
    lastSeenFrameAt: "2026-12-25T11:00:00Z",
    lastPushSentAt: null,
    reloadNonce: 0,
    syncVersion: 3,
    updatedAt: "2026-12-25T11:00:00Z",
    ...overrides,
  };
}

const MEMORIES: MemoryRecord[] = [
  {
    id: "m1",
    type: "photo",
    caption: "Nevando",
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
    seenAt: null,
    createdAt: "2026-12-25T10:00:00Z",
  },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EnviarClient", () => {
  it("shows 4-step onboarding wizard when setupCompleted is false and saves configuration", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/sender/settings") && (!init || init.method === "GET")) {
        return new Response(
          JSON.stringify({ settings: makeSettings({ setupCompleted: false }), pairCode: "PAIR123" }),
          { status: 200 }
        );
      }
      if (url.includes("/api/sender/settings") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({ settings: makeSettings({ ...body, setupCompleted: true }) }),
          { status: 200 }
        );
      }
      if (url.includes("/api/sender/memories")) {
        return new Response(JSON.stringify({ memories: [] }), { status: 200 });
      }
      if (url.includes("/api/sender/reactions")) {
        return new Response(JSON.stringify({ reactions: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<EnviarClient r2PublicUrl="https://cdn.example.com" vapidPublicKey="" />);

    expect(await screen.findByText(/Paso 1 de 4/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(await screen.findByText(/Paso 2 de 4/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(await screen.findByText(/Paso 3 de 4/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Guardar y continuar/i }));

    await waitFor(() => {
      expect(screen.getByText(/Paso 4 de 4/i)).toBeInTheDocument();
    });
    expect(screen.getByText("PAIR123")).toBeInTheDocument();
  });

  it("renders 3 tabs, sends a note, and shows history & reactions in Marco tab", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/sender/settings")) {
        return new Response(JSON.stringify({ settings: makeSettings(), pairCode: "PAIR123" }), { status: 200 });
      }
      if (url.includes("/api/sender/memories") && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            memory: {
              id: "n1",
              type: "note",
              caption: body.caption,
              location: body.location ?? null,
              locationLat: null,
              locationLon: null,
              mediaKey: null,
              thumbKey: null,
              mimeType: null,
              width: null,
              height: null,
              durationSec: null,
              forMorning: Boolean(body.forMorning),
              seenAt: null,
              createdAt: "2026-12-25T12:00:00Z",
            },
            syncVersion: 4,
          }),
          { status: 201 }
        );
      }
      if (url.includes("/api/sender/memories/") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            memory: {
              ...MEMORIES[0],
              caption: body.caption,
              location: body.location,
              createdAt: body.createdAt ?? MEMORIES[0].createdAt,
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/sender/memories")) {
        return new Response(JSON.stringify({ memories: MEMORIES }), { status: 200 });
      }
      if (url.includes("/api/sender/reactions")) {
        return new Response(
          JSON.stringify({
            reactions: [{ id: "r1", kind: "miss_you", fromMember: "Mamá", memoryId: "m1", createdAt: "2026-12-25T11:10:00Z" }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<EnviarClient r2PublicUrl="https://cdn.example.com" vapidPublicKey="" />);

    expect(await screen.findByRole("button", { name: /^Subir$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Nota$/i }));

    const textarea = await screen.findByPlaceholderText(/Escribe una nota/i);
    fireEvent.change(textarea, { target: { value: "Os quiero mucho" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar nota al marco/i }));

    await waitFor(() => {
      expect(screen.getByText(/Nota enviada al marco/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Marco$/i }));
    expect(await screen.findByText(/Mamá te extraña ❤️/i)).toBeInTheDocument();
    expect(screen.getByText("Nevando")).toBeInTheDocument();

    // Open overlay edit modal and update caption, location, and date
    const editButtons = screen.getAllByRole("button", { name: /^Editar$/i });
    fireEvent.click(editButtons[editButtons.length - 1]);
    const dialog = await screen.findByRole("dialog", { name: /Editar recuerdo/i });
    expect(dialog).toBeInTheDocument();

    const captionInput = screen.getByLabelText(/Pie de foto/i);
    fireEvent.change(captionInput, { target: { value: "Nevando fuerte" } });

    const dateInput = screen.getByLabelText(/Fecha del recuerdo/i);
    fireEvent.change(dateInput, { target: { value: "2026-12-20" } });

    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Editar recuerdo/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText("Nevando fuerte")).toBeInTheDocument();
  });

  it("caps hugs to latest 3, shows only latest 3 memories inline, and searches all memories inside the Ver más modal", async () => {
    const fourMemories: MemoryRecord[] = [
      { ...MEMORIES[0], id: "m1", caption: "Foto Uno", location: "Cracovia", createdAt: "2026-12-25T11:00:00Z" },
      { ...MEMORIES[0], id: "m2", caption: "Foto Dos", location: "Cracovia", createdAt: "2026-12-24T11:00:00Z" },
      { ...MEMORIES[0], id: "m3", caption: "Foto Tres", location: "Viena", createdAt: "2026-12-23T11:00:00Z" },
      { ...MEMORIES[0], id: "m4", caption: "Recuerdo antiguo Praga", location: "Praga", createdAt: "2026-11-10T11:00:00Z" },
    ];
    const fiveHugs = [
      { id: "r1", kind: "miss_you", fromMember: "Mamá", memoryId: "m1", createdAt: "2026-12-25T11:10:00Z" },
      { id: "r2", kind: "miss_you", fromMember: "Papá", memoryId: "m1", createdAt: "2026-12-25T11:09:00Z" },
      { id: "r3", kind: "miss_you", fromMember: "Andrés", memoryId: "m1", createdAt: "2026-12-25T11:08:00Z" },
      { id: "r4", kind: "miss_you", fromMember: "Gabriel", memoryId: "m1", createdAt: "2026-12-25T11:07:00Z" },
      { id: "r5", kind: "miss_you", fromMember: "Abuela", memoryId: "m1", createdAt: "2026-12-25T11:06:00Z" },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/sender/settings")) {
        return new Response(JSON.stringify({ settings: makeSettings(), pairCode: "PAIR123" }), { status: 200 });
      }
      if (url.includes("/api/sender/memories")) {
        return new Response(JSON.stringify({ memories: fourMemories }), { status: 200 });
      }
      if (url.includes("/api/sender/reactions")) {
        return new Response(JSON.stringify({ reactions: fiveHugs }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<EnviarClient r2PublicUrl="/api/media" vapidPublicKey="" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Marco$/i }));

    // Only latest 3 hugs shown (Mamá, Papá, Andrés — NOT Gabriel or Abuela)
    expect(await screen.findByText(/Mamá te extraña ❤️/i)).toBeInTheDocument();
    expect(screen.getByText(/Papá te extraña ❤️/i)).toBeInTheDocument();
    expect(screen.getByText(/Andrés te extraña ❤️/i)).toBeInTheDocument();
    expect(screen.queryByText(/Gabriel te extraña ❤️/i)).not.toBeInTheDocument();

    // Only latest 3 memories inline (4th is hidden behind "Ver más")
    expect(screen.getByText("Foto Uno")).toBeInTheDocument();
    expect(screen.queryByText("Recuerdo antiguo Praga")).not.toBeInTheDocument();

    // Open "Ver más" overlay modal and filter by location/date/text
    fireEvent.click(screen.getByRole("button", { name: /Ver más \(4 recuerdos\)/i }));
    const allDialog = await screen.findByRole("dialog", { name: /Todos los recuerdos/i });
    expect(allDialog).toBeInTheDocument();
    expect(screen.getByText("Recuerdo antiguo Praga")).toBeInTheDocument();

    const searchInput = within(allDialog).getByLabelText(/Buscar recuerdos/i);
    fireEvent.change(searchInput, { target: { value: "noviembre" } });
    expect(within(allDialog).getByText("Recuerdo antiguo Praga")).toBeInTheDocument();
    expect(within(allDialog).queryByText("Foto Tres")).not.toBeInTheDocument();
  });

  it("supports multi-frame creation/switching, remote frame reload button, and pinned memory unpin banner", async () => {
    const f1Id = "00000000-0000-4000-8000-000000000001";
    const f2Id = "00000000-0000-4000-8000-000000000002";
    const framesList: Array<{
      id: string;
      name: string;
      pairCode: string;
      effectivePairCode: string;
      isDefault: boolean;
      recipientLabel: string;
      lastSeenFrameAt: string | null;
      albumMode: "slideshow" | "pinned";
      pinnedMemoryId: string | null;
    }> = [
      {
        id: f1Id,
        name: "Casa",
        pairCode: "default",
        effectivePairCode: "PAIR123",
        isDefault: true,
        recipientLabel: "casa",
        lastSeenFrameAt: "2026-12-25T11:00:00Z",
        albumMode: "pinned",
        pinnedMemoryId: "m1",
      },
    ];
    let reloadCalled = false;
    let unpinnedCalled = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/sender/frames") && url.includes("/reload") && init?.method === "POST") {
        reloadCalled = true;
        return new Response(JSON.stringify({ ok: true, syncVersion: 4, reloadNonce: 1 }), { status: 200 });
      }
      if (url.includes("/api/sender/frames") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { name: string };
        const created = {
          id: f2Id,
          name: body.name,
          pairCode: "CERQ-2222",
          effectivePairCode: "CERQ-2222",
          isDefault: false,
          recipientLabel: body.name,
          lastSeenFrameAt: null,
          albumMode: "slideshow" as const,
          pinnedMemoryId: null,
        };
        framesList.push(created);
        return new Response(JSON.stringify({ frame: created }), { status: 201 });
      }
      if (url.includes("/api/sender/frames")) {
        return new Response(JSON.stringify({ frames: framesList }), { status: 200 });
      }
      if (url.includes("/api/sender/settings") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        if (body.albumMode === "slideshow") unpinnedCalled = true;
        return new Response(
          JSON.stringify({ settings: makeSettings({ albumMode: body.albumMode ?? "slideshow", pinnedMemoryId: body.pinnedMemoryId ?? null }) }),
          { status: 200 }
        );
      }
      if (url.includes("/api/sender/settings")) {
        const isF2 = url.includes(f2Id);
        return new Response(
          JSON.stringify({
            settings: isF2
              ? makeSettings({ frameId: f2Id, recipientLabel: "Laura" })
              : makeSettings({ frameId: f1Id, albumMode: "pinned", pinnedMemoryId: "m1" }),
            pairCode: isF2 ? "CERQ-2222" : "PAIR123",
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/sender/memories")) {
        return new Response(JSON.stringify({ memories: url.includes(f2Id) ? [] : MEMORIES }), { status: 200 });
      }
      if (url.includes("/api/sender/reactions")) {
        return new Response(JSON.stringify({ reactions: [] }), { status: 200 });
      }
      if (url.includes("/api/sender/storage")) {
        return new Response(
          JSON.stringify({ totalBytes: 120_000, quotaBytes: 10 * 1024 * 1024 * 1024, frameBytes: 120_000, objectCount: 1, heavyMemories: [] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<EnviarClient r2PublicUrl="/api/media" vapidPublicKey="" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Marco$/i }));

    // Pinned banner appears and can unpin via "Volver al carrusel"
    expect(await screen.findByText(/Fijado en el marco/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Volver al carrusel/i }));
    await waitFor(() => expect(unpinnedCalled).toBe(true));

    // Remote reload button triggers reload API
    fireEvent.click(screen.getByRole("button", { name: /Actualizar marco/i }));
    expect(await screen.findByText(/Señal enviada/i)).toBeInTheDocument();
    expect(reloadCalled).toBe(true);

    // Create a second frame ("Pareja") and verify frame switcher updates destination label
    const newFrameInput = screen.getByPlaceholderText(/Añadir otro marco/i);
    fireEvent.change(newFrameInput, { target: { value: "Pareja" } });
    fireEvent.click(screen.getByRole("button", { name: /Crear marco/i }));
    await waitFor(() => {
      expect(screen.getByText(/Enviando desde Cracovia a Laura/i)).toBeInTheDocument();
    });
  });
});
