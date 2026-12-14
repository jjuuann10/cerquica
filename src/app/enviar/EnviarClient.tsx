"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Frame,
  HardDrive,
  ImagePlus,
  Images,
  LogOut,
  PenLine,
  Pin,
  Play,
  SlidersHorizontal,
  Wifi,
} from "lucide-react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";
import type { FrameSettingsRecord, HomeRole, MemoryRecord } from "@/db/repository";
import { getRecentLocations } from "@/lib/globe-logic";
import { FormularioMedia } from "./components/FormularioMedia";
import { FormularioNota } from "./components/FormularioNota";
import { HistorialRecuerdos } from "./components/HistorialRecuerdos";
import { OnboardingCuestionario } from "./components/OnboardingCuestionario";
import { PanelAlmacenamiento } from "./components/PanelAlmacenamiento";
import {
  AjustesMarcoView,
  type CustomR2FormInput,
  EstadoMarcoView,
  formatRelativeTime,
  SelectorMarcosCard,
  type SenderFrameSummary,
} from "./components/PanelMarco";

interface EnviarClientProps {
  r2PublicUrl: string;
  vapidPublicKey: string;
}

interface CurrentUserInfo {
  id: string;
  username: string;
  displayName: string;
  isInstanceAdmin: boolean;
}

type Tab = "upload" | "note" | "frame";
type FrameSubView = "hub" | "status" | "settings" | "storage" | "memories";

const SUBVIEW_TITLES: Record<Exclude<FrameSubView, "hub">, string> = {
  status: "Estado del marco",
  settings: "Ajustes del marco",
  storage: "Respaldo y espacio en R2",
  memories: "Recuerdos enviados",
};

export function EnviarClient({ r2PublicUrl, vapidPublicKey }: EnviarClientProps) {
  const [tab, setTab] = useState<Tab>("upload");
  const [frameSubView, setFrameSubView] = useState<FrameSubView>("hub");
  const [currentUser, setCurrentUser] = useState<CurrentUserInfo | null>(null);
  const [frames, setFrames] = useState<SenderFrameSummary[]>([]);
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);
  const [settings, setSettings] = useState<FrameSettingsRecord | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadFrameData = useCallback(async (targetFrameId?: string | null) => {
    const query = targetFrameId ? `?frameId=${encodeURIComponent(targetFrameId)}` : "";
    const [sRes, mRes] = await Promise.all([
      fetch(`/api/sender/settings${query}`),
      fetch(`/api/sender/memories${query}`),
    ]);

    let loadedSettings: FrameSettingsRecord | null = null;
    if (sRes.ok) {
      const sJson = (await sRes.json()) as { settings: FrameSettingsRecord; pairCode?: string };
      loadedSettings = sJson.settings;
      setSettings(sJson.settings);
      setPairCode(sJson.pairCode ?? "");
      if (!targetFrameId) {
        setActiveFrameId(sJson.settings.frameId);
      }
    }
    if (mRes.ok) {
      const mJson = (await mRes.json()) as { memories: MemoryRecord[] };
      setMemories(mJson.memories);
    }
    return loadedSettings;
  }, []);

  const loadFramesList = useCallback(async (fallbackSettings: FrameSettingsRecord | null, fallbackPairCode: string) => {
    try {
      const res = await fetch("/api/sender/frames");
      if (res.ok) {
        const json = (await res.json()) as {
          frames?: SenderFrameSummary[];
          currentUser?: CurrentUserInfo | null;
        };
        if (json.currentUser !== undefined) {
          setCurrentUser(json.currentUser);
        }
        if (Array.isArray(json.frames) && json.frames.length > 0) {
          setFrames(json.frames);
          return json.frames;
        }
      }
    } catch {
      // Fallback below
    }
    if (fallbackSettings) {
      const fallback: SenderFrameSummary[] = [
        {
          id: fallbackSettings.frameId,
          name: fallbackSettings.recipientLabel || "Casa",
          pairCode: fallbackPairCode || "default",
          effectivePairCode: fallbackPairCode,
          isDefault: true,
          role: "owner",
          recipientLabel: fallbackSettings.recipientLabel,
          lastSeenFrameAt: fallbackSettings.lastSeenFrameAt,
          albumMode: fallbackSettings.albumMode,
          pinnedMemoryId: fallbackSettings.pinnedMemoryId,
        },
      ];
      setFrames(fallback);
      return fallback;
    }
    return [];
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const loadedSettings = await loadFrameData(null);
        if (active) {
          await loadFramesList(loadedSettings, "");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadFrameData, loadFramesList]);

  const handleSelectFrame = async (frameId: string) => {
    if (frameId === activeFrameId) return;
    setActiveFrameId(frameId);
    setFrameSubView("hub");
    await loadFrameData(frameId);
  };

  // Keep Service Worker fresh on the sender PWA so push notifications always use latest sw.js
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const recentLocations = useMemo(() => getRecentLocations(memories, 6), [memories]);

  const handlePinMemory = async (memoryId: string | null) => {
    const query = activeFrameId ? `?frameId=${encodeURIComponent(activeFrameId)}` : "";
    const res = await fetch(`/api/sender/settings${query}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        albumMode: memoryId ? "pinned" : "slideshow",
        pinnedMemoryId: memoryId,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as { settings: FrameSettingsRecord };
      setSettings(json.settings);
    }
  };

  const handleCreateFrame = async (name: string, r2Config?: CustomR2FormInput | null) => {
    const res = await fetch("/api/sender/frames", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        ...(r2Config ? { r2Config } : {}),
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error ?? "No se pudo crear el marco");
    }
    const { frame } = (await res.json()) as { frame: SenderFrameSummary };
    setFrames((prev) => [...prev, frame]);
    setActiveFrameId(frame.id);
    setFrameSubView("hub");
    await loadFrameData(frame.id);
  };

  const handleRenameFrame = async (frameId: string, name: string) => {
    const res = await fetch(`/api/sender/frames/${encodeURIComponent(frameId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      setFrames((prev) => prev.map((f) => (f.id === frameId ? { ...f, name } : f)));
    }
  };

  const handleDeleteFrame = async (frameId: string) => {
    const res = await fetch(`/api/sender/frames/${encodeURIComponent(frameId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const nextFrames = frames.filter((f) => f.id !== frameId);
      setFrames(nextFrames);
      if (activeFrameId === frameId && nextFrames[0]) {
        setActiveFrameId(nextFrames[0].id);
        setFrameSubView("hub");
        await loadFrameData(nextFrames[0].id);
      }
    }
  };

  const handleLeftFrame = async (frameId: string) => {
    const nextFrames = frames.filter((f) => f.id !== frameId);
    setFrames(nextFrames);
    setFrameSubView("hub");
    if (nextFrames[0]) {
      setActiveFrameId(nextFrames[0].id);
      await loadFrameData(nextFrames[0].id);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/enviar/login";
  };

  if (loading || !settings) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-canvas text-paper/75">
        <CerquicaIsotipo className="h-16 w-16 animate-soft-pulse" />
        <CerquicaWordmark size="lg" brackets />
        <p className="text-sm text-paper/55">Cargando tu ventana con casa…</p>
      </div>
    );
  }

  if (!settings.setupCompleted) {
    return (
      <OnboardingCuestionario
        initialSettings={settings}
        pairCode={pairCode}
        onComplete={(updated) => setSettings(updated)}
      />
    );
  }

  const frameActive = Boolean(settings.lastSeenFrameAt);
  const currentFrameId = activeFrameId ?? settings.frameId;
  const activeFrameObj = frames.find((f) => f.id === currentFrameId) ?? null;
  const activeFrameName = activeFrameObj?.name ?? settings.recipientLabel;
  const activeRole: HomeRole = activeFrameObj?.role ?? "owner";
  const isOwner = activeRole === "owner";
  const isInstanceAdmin = currentUser ? currentUser.isInstanceAdmin : true;
  const pinnedMemory =
    settings.albumMode === "pinned" && settings.pinnedMemoryId
      ? memories.find((m) => m.id === settings.pinnedMemoryId) ?? null
      : null;

  const pinnedThumbUrl = pinnedMemory
    ? pinnedMemory.thumbKey
      ? `${r2PublicUrl}/${pinnedMemory.thumbKey}`
      : pinnedMemory.type === "photo" && pinnedMemory.mediaKey
        ? `${r2PublicUrl}/${pinnedMemory.mediaKey}`
        : null
    : null;

  const lastSeenLabel = formatRelativeTime(settings.lastSeenFrameAt);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col overflow-x-clip bg-canvas pb-28 text-paper">
      {/* Clean top header matching Stitch v2 (no "Ver marco" pill here) */}
      <header className="flex items-center justify-between gap-2 border-b border-paper/10 px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <CerquicaIsotipo className="h-10 w-10 shrink-0 rounded-xl shadow-md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CerquicaWordmark as="h1" size="md" />
              {frameActive && (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-paper/10 bg-[#221a1a] px-2.5 py-0.5 text-[11px] font-medium text-paper/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                  Marco activo
                </span>
              )}
            </div>
            <p className="mt-1 truncate text-xs text-paper/60">
              Enviando desde {settings.erasmusCity} a {settings.recipientLabel}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          aria-label="Cerrar sesión"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-paper/10 bg-paper/10 text-paper/75 transition hover:bg-paper/20"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </header>

      {/* Active tab */}
      <main className="flex-1 px-5 py-5">
        {tab === "upload" && (
          <FormularioMedia
            defaultCity={settings.erasmusCity}
            defaultLat={settings.erasmusLat}
            defaultLon={settings.erasmusLon}
            recentLocations={recentLocations}
            frames={frames}
            activeFrameId={currentFrameId}
            onCreated={(memory) => setMemories((prev) => [memory, ...prev])}
          />
        )}

        {tab === "note" && (
          <FormularioNota
            settings={settings}
            recentLocations={recentLocations}
            frames={frames}
            activeFrameId={currentFrameId}
            onCreated={(memory) => setMemories((prev) => [memory, ...prev])}
          />
        )}

        {tab === "frame" && frameSubView === "hub" && (
          <div className="space-y-4">
            <SelectorMarcosCard
              frames={frames}
              activeFrameId={currentFrameId}
              activeFrameName={activeFrameName}
              activeRole={activeRole}
              isInstanceAdmin={isInstanceAdmin}
              onSelectFrame={(id) => void handleSelectFrame(id)}
              onCreateFrame={handleCreateFrame}
              onRenameFrame={handleRenameFrame}
              onDeleteFrame={handleDeleteFrame}
            />

            {/* Pinned memory quick banner */}
            {isOwner && settings.albumMode === "pinned" && settings.pinnedMemoryId && (
              <section className="flex items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/10 p-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  {pinnedThumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={pinnedThumbUrl}
                      crossOrigin="anonymous"
                      alt={pinnedMemory?.caption ?? "Recuerdo fijado"}
                      className="h-10 w-10 shrink-0 rounded-xl object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/20 text-gold">
                      <Pin className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">
                      Fijado en el marco
                    </p>
                    <p className="truncate text-xs text-paper">
                      {pinnedMemory?.caption || pinnedMemory?.location || "Recuerdo fijado"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePinMemory(null)}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-gold px-3.5 text-xs font-semibold text-ink transition hover:opacity-90"
                >
                  <Play className="h-3 w-3" />
                  Volver al carrusel
                </button>
              </section>
            )}

            {/* 4 compact hub buttons leading to detail subviews */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setFrameSubView("status")}
                className="flex w-full items-center gap-3.5 rounded-2xl border border-paper/10 bg-[#1F1A19] px-4 py-3.5 text-left transition hover:border-paper/20 hover:bg-[#251F1E] active:scale-[0.99]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
                  <Wifi className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-paper">Estado del marco</p>
                  <p className="truncate text-xs text-paper/60">
                    {lastSeenLabel} · Miembros, enlace y recarga
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-paper/45" />
              </button>

              {isOwner && (
                <button
                  type="button"
                  onClick={() => setFrameSubView("settings")}
                  className="flex w-full items-center gap-3.5 rounded-2xl border border-paper/10 bg-[#1F1A19] px-4 py-3.5 text-left transition hover:border-paper/20 hover:bg-[#251F1E] active:scale-[0.99]"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
                    <SlidersHorizontal className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-paper">Ajustes del marco</p>
                    <p className="truncate text-xs text-paper/60">
                      {settings.erasmusCity} · Noche {settings.nightStart}–{settings.nightEnd} · Carta
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-paper/45" />
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => setFrameSubView("storage")}
                  className="flex w-full items-center gap-3.5 rounded-2xl border border-paper/10 bg-[#1F1A19] px-4 py-3.5 text-left transition hover:border-paper/20 hover:bg-[#251F1E] active:scale-[0.99]"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
                    <HardDrive className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-paper">Respaldo y espacio en R2</p>
                    <p className="truncate text-xs text-paper/60">
                      Copia .zip y archivos pesados
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-paper/45" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setFrameSubView("memories")}
                className="flex w-full items-center gap-3.5 rounded-2xl border border-paper/10 bg-[#1F1A19] px-4 py-3.5 text-left transition hover:border-paper/20 hover:bg-[#251F1E] active:scale-[0.99]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent/15 text-accent">
                  <Images className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-paper">
                    Recuerdos enviados ({memories.length})
                  </p>
                  <p className="truncate text-xs text-paper/60">
                    Buscar, editar, fijar o borrar
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-paper/45" />
              </button>
            </div>
          </div>
        )}

        {tab === "frame" && frameSubView !== "hub" && (
          <div className="space-y-4">
            {/* Subview navigation bar */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setFrameSubView("hub")}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-paper/12 bg-[#1F1A19] px-3.5 text-xs font-medium text-paper/90 transition hover:bg-paper/15"
              >
                <ArrowLeft className="h-4 w-4 text-gold" />
                <span>Volver</span>
              </button>
              <span className="rounded-full bg-paper/10 px-3 py-1 text-xs font-medium text-gold">
                {activeFrameName}
              </span>
            </div>

            <h2 className="font-serif text-2xl italic text-paper">
              {frameSubView === "memories"
                ? `Recuerdos enviados (${memories.length})`
                : SUBVIEW_TITLES[frameSubView]}
            </h2>

            {frameSubView === "status" && (
              <EstadoMarcoView
                settings={settings}
                pairCode={pairCode}
                vapidPublicKey={vapidPublicKey}
                activeFrame={activeFrameObj}
                onLeftFrame={(id) => void handleLeftFrame(id)}
              />
            )}

            {frameSubView === "settings" && isOwner && (
              <AjustesMarcoView
                settings={settings}
                onSettingsUpdated={setSettings}
              />
            )}

            {frameSubView === "storage" && isOwner && (
              <PanelAlmacenamiento
                activeFrameId={currentFrameId}
                activeFrameName={activeFrameName}
                memories={memories}
                frames={frames.filter((f) => f.role === "owner")}
                r2PublicUrl={r2PublicUrl}
                onDeleted={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
              />
            )}

            {frameSubView === "memories" && (
              <HistorialRecuerdos
                memories={memories}
                settings={settings}
                r2PublicUrl={r2PublicUrl}
                recentLocations={recentLocations}
                userRole={activeRole}
                currentUserId={currentUser?.id ?? null}
                onUpdated={(updated) =>
                  setMemories((prev) =>
                    prev
                      .map((m) => (m.id === updated.id ? updated : m))
                      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
                  )
                }
                onDeleted={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
                onPinMemory={handlePinMemory}
              />
            )}
          </div>
        )}
      </main>

      {/* Bottom mobile navigation (frosted pill dock from Stitch) */}
      <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-4 pt-2">
        <div className="pointer-events-auto mx-auto grid max-w-md grid-cols-3 gap-1.5 rounded-full border border-paper/12 bg-[#1e1817]/95 p-1.5 shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setTab("upload");
              setFrameSubView("hub");
            }}
            className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold transition ${
              tab === "upload" ? "bg-accent text-paper shadow" : "text-paper/65 hover:text-paper"
            }`}
          >
            <ImagePlus className="h-4 w-4" />
            <span>Subir</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("note");
              setFrameSubView("hub");
            }}
            className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold transition ${
              tab === "note" ? "bg-accent text-paper shadow" : "text-paper/65 hover:text-paper"
            }`}
          >
            <PenLine className="h-4 w-4" />
            <span>Nota</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("frame");
              setFrameSubView("hub");
            }}
            className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold transition ${
              tab === "frame" ? "bg-accent text-paper shadow" : "text-paper/65 hover:text-paper"
            }`}
          >
            <Frame className="h-4 w-4" />
            <span>Marco</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
