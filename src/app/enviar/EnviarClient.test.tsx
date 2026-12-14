import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    authorUserId: "user-admin",
    authorName: "Alex",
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

  it("renders 3 tabs, sends a note, opens compact Marco hub with Ver marco inside card (no hugs), and edits memory in Recuerdos enviados", async () => {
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
              authorUserId: "user-admin",
              authorName: "Alex",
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
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<EnviarClient r2PublicUrl="https://cdn.example.com" vapidPublicKey="" />);

    // Clean top header has NO "Ver marco" link while on Upload tab
    expect(await screen.findByRole("button", { name: /^Subir$/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ver marco/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Nota$/i }));
    const textarea = await screen.findByPlaceholderText(/Escribe una nota/i);
    fireEvent.change(textarea, { target: { value: "Os quiero mucho" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar nota al marco/i }));

    await waitFor(() => {
      expect(screen.getByText(/Nota enviada al marco/i)).toBeInTheDocument();
    });

    // Open Marco hub: 4 navigation buttons + "Ver marco" directly under active frame, NO hugs section
    fireEvent.click(screen.getByRole("button", { name: /^Marco$/i }));
    const verMarcoLink = await screen.findByRole("link", { name: /Ver marco/i });
    expect(verMarcoLink).toHaveAttribute(
      "href",
      "/marco?frameId=00000000-0000-4000-8000-000000000001"
    );
    expect(screen.queryByText(/Abrazos recibidos/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/te extraña/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Estado del marco/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ajustes del marco/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Respaldo y espacio en R2/i })).toBeInTheDocument();

    // Navigate to Recuerdos enviados subview
    fireEvent.click(screen.getByRole("button", { name: /Recuerdos enviados \(2\)/i }));
    expect(await screen.findByText("Nevando")).toBeInTheDocument();

    // Open overlay edit modal and update caption and date
    const editButtons = screen.getAllByRole("button", { name: /^Editar$/i });
    fireEvent.click(editButtons[editButtons.length - 1]);
    const dialog = await screen.findByRole("dialog", { name: /Editar recuerdo/i });
    expect(dialog).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Pie de foto/i), { target: { value: "Nevando fuerte" } });
    fireEvent.change(screen.getByLabelText(/Fecha del recuerdo/i), { target: { value: "2026-12-20" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Editar recuerdo/i })).not.toBeInTheDocument();
    });
    expect(screen.getByText("Nevando fuerte")).toBeInTheDocument();

    // Return to compact Marco hub via "Volver"
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    expect(await screen.findByRole("button", { name: /Estado del marco/i })).toBeInTheDocument();
  });

  it("shows all memories with inline search directly inside the Recuerdos enviados subview", async () => {
    const fourMemories: MemoryRecord[] = [
      { ...MEMORIES[0], id: "m1", caption: "Foto Uno", location: "Cracovia", createdAt: "2026-12-25T11:00:00Z" },
      { ...MEMORIES[0], id: "m2", caption: "Foto Dos", location: "Cracovia", createdAt: "2026-12-24T11:00:00Z" },
      { ...MEMORIES[0], id: "m3", caption: "Foto Tres", location: "Viena", createdAt: "2026-12-23T11:00:00Z" },
      { ...MEMORIES[0], id: "m4", caption: "Recuerdo antiguo Praga", location: "Praga", createdAt: "2026-11-10T11:00:00Z" },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/sender/settings")) {
        return new Response(JSON.stringify({ settings: makeSettings(), pairCode: "PAIR123" }), { status: 200 });
      }
      if (url.includes("/api/sender/memories")) {
        return new Response(JSON.stringify({ memories: fourMemories }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<EnviarClient r2PublicUrl="/api/media" vapidPublicKey="" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Marco$/i }));

    // Memories are NOT dumped inline on the compact hub
    expect(screen.queryByText("Foto Uno")).not.toBeInTheDocument();

    // Open "Recuerdos enviados (4)" subview
    fireEvent.click(await screen.findByRole("button", { name: /Recuerdos enviados \(4\)/i }));
    expect(await screen.findByText("Foto Uno")).toBeInTheDocument();
    expect(screen.getByText("Recuerdo antiguo Praga")).toBeInTheDocument();

    // Filter inline by month/location
    const searchInput = screen.getByLabelText(/Buscar recuerdos/i);
    fireEvent.change(searchInput, { target: { value: "noviembre" } });
    expect(screen.getByText("Recuerdo antiguo Praga")).toBeInTheDocument();
    expect(screen.queryByText("Foto Tres")).not.toBeInTheDocument();
  });

  it("supports multi-frame creation/switching, remote reload inside Estado del marco, pinned unpin banner, and member role restrictions", async () => {
    const f1Id = "00000000-0000-4000-8000-000000000001";
    const f2Id = "00000000-0000-4000-8000-000000000002";
    const f3Id = "00000000-0000-4000-8000-000000000003";
    const framesList: Array<{
      id: string;
      name: string;
      pairCode: string;
      effectivePairCode: string;
      inviteCode: string;
      isDefault: boolean;
      role: "owner" | "member";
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
        inviteCode: "INV-CASA",
        isDefault: true,
        role: "owner",
        recipientLabel: "casa",
        lastSeenFrameAt: "2026-12-25T11:00:00Z",
        albumMode: "pinned",
        pinnedMemoryId: "m1",
      },
      {
        id: f3Id,
        name: "Abuelos",
        pairCode: "CERQ-ABU",
        effectivePairCode: "CERQ-ABU",
        inviteCode: "INV-ABU",
        isDefault: false,
        role: "member",
        recipientLabel: "los abuelos",
        lastSeenFrameAt: "2026-12-25T11:00:00Z",
        albumMode: "slideshow",
        pinnedMemoryId: null,
      },
    ];
    let reloadCalled = false;
    let unpinnedCalled = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/auth/me")) {
        return new Response(
          JSON.stringify({ user: { id: "user-admin", username: "alex", displayName: "Alex", isInstanceAdmin: true } }),
          { status: 200 }
        );
      }
      if (url.includes("/members")) {
        return new Response(
          JSON.stringify({
            role: url.includes(f3Id) ? "member" : "owner",
            inviteCode: url.includes(f3Id) ? null : "INV-CASA",
            members: [
              { userId: "user-admin", username: "alex", displayName: "Alex", role: "owner", createdAt: "2026-12-25T10:00:00Z" },
            ],
          }),
          { status: 200 }
        );
      }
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
          inviteCode: "INV-2222",
          isDefault: false,
          role: "owner" as const,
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
        const isF3 = url.includes(f3Id);
        return new Response(
          JSON.stringify({
            settings: isF2
              ? makeSettings({ frameId: f2Id, recipientLabel: "Laura" })
              : isF3
                ? makeSettings({ frameId: f3Id, recipientLabel: "los abuelos" })
                : makeSettings({ frameId: f1Id, albumMode: "pinned", pinnedMemoryId: "m1" }),
            pairCode: isF2 ? "CERQ-2222" : isF3 ? "CERQ-ABU" : "PAIR123",
          }),
          { status: 200 }
        );
      }
      if (url.includes("/api/sender/memories")) {
        return new Response(JSON.stringify({ memories: url.includes(f1Id) ? MEMORIES : [] }), { status: 200 });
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

    // Switch to member Home ("Abuelos"): owner-only buttons ("Ajustes del marco" & "Respaldo y espacio en R2") are hidden
    fireEvent.click(screen.getByRole("button", { name: /^Abuelos$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Enviando desde Cracovia a los abuelos/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /Ajustes del marco/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Respaldo y espacio en R2/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver marco/i })).toHaveAttribute("href", `/marco?frameId=${f3Id}`);

    // Switch back to owner Home ("Casa") and open Estado del marco -> trigger remote reload
    fireEvent.click(screen.getByRole("button", { name: /^Casa$/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Ajustes del marco/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Estado del marco/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Actualizar marco/i }));
    expect(await screen.findByText(/Señal enviada/i)).toBeInTheDocument();
    expect(reloadCalled).toBe(true);

    // Return to hub, open "+ Gestionar", create a new Home ("Pareja")
    fireEvent.click(screen.getByRole("button", { name: /Volver/i }));
    fireEvent.click(await screen.findByRole("button", { name: /\+ Gestionar/i }));
    const newFrameInput = await screen.findByPlaceholderText(/Añadir otro marco/i);
    fireEvent.change(newFrameInput, { target: { value: "Pareja" } });
    fireEvent.click(screen.getByRole("button", { name: /Crear marco/i }));
    await waitFor(() => {
      expect(screen.getByText(/Enviando desde Cracovia a Laura/i)).toBeInTheDocument();
    });
  });
});
