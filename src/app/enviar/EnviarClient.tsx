"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Frame, ImagePlus, LogOut, PenLine } from "lucide-react";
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
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-paper/65">
        <p className="font-serif text-2xl italic">Cargando Cerquica…</p>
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

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col bg-canvas pb-24 text-paper">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-paper/10 px-5 py-4">
        <div>
          <h1 className="font-serif text-2xl italic text-paper">Cerquica</h1>
          <p className="text-xs text-paper/60">
            Enviando desde {settings.erasmusCity} a {settings.recipientLabel}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/marco"
            className="rounded-full bg-paper/10 px-3.5 py-1.5 text-xs font-medium text-paper/85 hover:bg-paper/20"
          >
            Ver marco
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            aria-label="Cerrar sesión"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-paper/10 text-paper/75 hover:bg-paper/20"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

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
                onUpdated={(updated) =>
                  setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
                }
                onDeleted={(id) => setMemories((prev) => prev.filter((m) => m.id !== id))}
                onPinMemory={handlePinMemory}
              />
            </section>
          </div>
        )}
      </main>

      {/* Bottom mobile navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-paper/10 bg-[#1B1615]/95 backdrop-blur-md">
        <div className="mx-auto grid max-w-lg grid-cols-3 px-2 py-2">
          <button
            type="button"
            onClick={() => setTab("upload")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-xs font-medium transition ${
              tab === "upload" ? "text-accent" : "text-paper/60 hover:text-paper"
            }`}
          >
            <ImagePlus className="h-5 w-5" />
            <span>Subir</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("note")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-xs font-medium transition ${
              tab === "note" ? "text-accent" : "text-paper/60 hover:text-paper"
            }`}
          >
            <PenLine className="h-5 w-5" />
            <span>Nota</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("frame")}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-xs font-medium transition ${
              tab === "frame" ? "text-accent" : "text-paper/60 hover:text-paper"
            }`}
          >
            <Frame className="h-5 w-5" />
            <span>Marco</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
