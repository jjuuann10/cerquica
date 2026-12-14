"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Frame, Heart, ImagePlus, LogOut, PenLine } from "lucide-react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";
import type { FrameSettingsRecord, MemoryRecord, ReactionRecord } from "@/db/repository";
import { getRecentLocations } from "@/lib/globe-logic";
import { FormularioMedia } from "./components/FormularioMedia";
import { FormularioNota } from "./components/FormularioNota";
import { HistorialRecuerdos } from "./components/HistorialRecuerdos";
import { OnboardingCuestionario } from "./components/OnboardingCuestionario";
import { PanelMarco } from "./components/PanelMarco";

interface EnviarClientProps {
  r2PublicUrl: string;
  vapidPublicKey: string;
}

type Tab = "upload" | "note" | "frame";

export function EnviarClient({ r2PublicUrl, vapidPublicKey }: EnviarClientProps) {
  const [tab, setTab] = useState<Tab>("upload");
  const [settings, setSettings] = useState<FrameSettingsRecord | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [reactions, setReactions] = useState<ReactionRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, mRes, rRes] = await Promise.all([
        fetch("/api/sender/settings"),
        fetch("/api/sender/memories"),
        fetch("/api/sender/reactions"),
      ]);
      if (sRes.ok) {
        const sJson = (await sRes.json()) as { settings: FrameSettingsRecord; pairCode?: string };
        setSettings(sJson.settings);
        setPairCode(sJson.pairCode ?? "");
      }
      if (mRes.ok) {
        const mJson = (await mRes.json()) as { memories: MemoryRecord[] };
        setMemories(mJson.memories);
      }
      if (rRes.ok) {
        const rJson = (await rRes.json()) as { reactions: ReactionRecord[] };
        setReactions(rJson.reactions);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Keep Service Worker fresh on the sender PWA so push notifications always use latest sw.js
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const recentLocations = useMemo(() => getRecentLocations(memories, 6), [memories]);

  const handlePinMemory = async (memoryId: string | null) => {
    const res = await fetch("/api/sender/settings", {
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

  const latestMissYou = reactions.find((r) => r.kind === "miss_you") ?? null;
  const frameActive = Boolean(settings.lastSeenFrameAt);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col overflow-x-clip bg-canvas pb-28 text-paper">
      {/* Header */}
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
        <div className="flex shrink-0 items-center gap-2">
          <a
            href="/marco"
            className="rounded-full border border-paper/10 bg-paper/10 px-3.5 py-1.5 text-xs font-medium text-paper/90 transition hover:bg-paper/20"
          >
            Ver marco
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            aria-label="Cerrar sesión"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-paper/10 bg-paper/10 text-paper/75 transition hover:bg-paper/20"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Compact affectionate reaction banner from home (Stitch layout) */}
      {latestMissYou && (
        <div className="px-5 pt-4">
          <button
            type="button"
            onClick={() => setTab("frame")}
            className="flex w-full items-center justify-between gap-2 rounded-2xl border border-accent/30 bg-accent/12 px-4 py-2.5 text-left text-xs text-paper/90 transition hover:bg-accent/18"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Heart className="h-3.5 w-3.5 shrink-0 fill-accent text-accent" />
              <span className="truncate">
                <strong className="font-semibold text-paper">
                  {latestMissYou.fromMember ?? settings.recipientLabel}
                </strong>{" "}
                tocó &ldquo;Te echo de menos&rdquo;
              </span>
            </span>
            <Heart className="h-3.5 w-3.5 shrink-0 text-accent/80" />
          </button>
        </div>
      )}

      {/* Active tab */}
      <main className="flex-1 px-5 py-6">
        {tab === "upload" && (
          <FormularioMedia
            defaultCity={settings.erasmusCity}
            defaultLat={settings.erasmusLat}
            defaultLon={settings.erasmusLon}
            recentLocations={recentLocations}
            onCreated={(memory) => setMemories((prev) => [memory, ...prev])}
          />
        )}

        {tab === "note" && (
          <FormularioNota
            settings={settings}
            recentLocations={recentLocations}
            onCreated={(memory) => setMemories((prev) => [memory, ...prev])}
          />
        )}

        {tab === "frame" && (
          <div className="space-y-6">
            <PanelMarco
              settings={settings}
              reactions={reactions}
              pairCode={pairCode}
              vapidPublicKey={vapidPublicKey}
              onSettingsUpdated={setSettings}
            />
            <section className="space-y-3">
              <h3 className="font-serif text-xl italic text-paper">Recuerdos enviados ({memories.length})</h3>
              <HistorialRecuerdos
                memories={memories}
                settings={settings}
                r2PublicUrl={r2PublicUrl}
                recentLocations={recentLocations}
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
            </section>
          </div>
        )}
      </main>

      {/* Bottom mobile navigation (frosted pill dock from Stitch) */}
      <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-4 pt-2">
        <div className="pointer-events-auto mx-auto grid max-w-md grid-cols-3 gap-1.5 rounded-full border border-paper/12 bg-[#1e1817]/95 p-1.5 shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => setTab("upload")}
            className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold transition ${
              tab === "upload" ? "bg-accent text-paper shadow" : "text-paper/65 hover:text-paper"
            }`}
          >
            <ImagePlus className="h-4 w-4" />
            <span>Subir</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("note")}
            className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold transition ${
              tab === "note" ? "bg-accent text-paper shadow" : "text-paper/65 hover:text-paper"
            }`}
          >
            <PenLine className="h-4 w-4" />
            <span>Nota</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("frame")}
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
