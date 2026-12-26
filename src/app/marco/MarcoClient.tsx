"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import {
  buildSlideshowDeck,
  NIGHT_WAKE_DURATION_MS,
  resolveFrameMode,
  type SlideshowItem,
} from "@/lib/frame-logic";
import { loadCachedFrameState, saveCachedFrameState } from "@/lib/offline-store";
import type { WeatherInfo } from "@/lib/weather";
import { CartaEstreno } from "./components/CartaEstreno";
import { ControlesMarco, type MissYouResult } from "./components/ControlesMarco";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { GaleriaMarco } from "./components/GaleriaMarco";
import { GloboInteractivo } from "./components/GloboInteractivo";
import { ModoNoche } from "./components/ModoNoche";
import { PostalCuentaAtras } from "./components/PostalCuentaAtras";
import { RegaloPendiente } from "./components/RegaloPendiente";
import { VisorCuadro } from "./components/VisorCuadro";

interface MarcoClientProps {
  r2PublicUrl: string;
  previewFrameId?: string;
}

const SWIPE_UP_THRESHOLD_PX = 60;
const SWIPE_HORIZONTAL_THRESHOLD_PX = 60;
const COUNTDOWN_SLIDE_MS = 12_000;
const FADE_TRANSITION_MS = 880;
const SLIDE_TRANSITION_MS = 400;

type SlideTransitionKind = "fade" | "slide-next" | "slide-prev";

function getSlideshowItemKey(item: SlideshowItem): string {
  return item.kind === "countdown" ? `countdown:${item.daysLeft}` : `memory:${item.memory.id}`;
}

function getTransitionClasses(kind: SlideTransitionKind): { incoming: string; outgoing: string } {
  if (kind === "slide-next") {
    return {
      incoming: "animate-frame-slide-in-right",
      outgoing: "animate-frame-slide-out-left",
    };
  }
  if (kind === "slide-prev") {
    return {
      incoming: "animate-frame-slide-in-left",
      outgoing: "animate-frame-slide-out-right",
    };
  }
  return {
    incoming: "animate-frame-fade-in",
    outgoing: "animate-frame-fade-out",
  };
}

function appendQueryParam(url: string, key: string, value?: string): string {
  if (!value) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function handleRemoteReloadIfNeeded(frameId: string, incomingNonce: number | undefined): boolean {
  if (typeof window === "undefined" || typeof incomingNonce !== "number") return false;
  const storageKey = `cerquica_reload_nonce_${frameId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) {
      window.localStorage.setItem(storageKey, String(incomingNonce));
      return false;
    }
    const known = Number(raw);
    if (Number.isFinite(known) && incomingNonce > known) {
      window.localStorage.setItem(storageKey, String(incomingNonce));
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker
          .getRegistration()
          .then((reg) => reg?.update())
          .catch(() => {})
          .finally(() => window.location.reload());
      } else {
        window.location.reload();
      }
      return true;
    }
    if (!Number.isFinite(known)) {
      window.localStorage.setItem(storageKey, String(incomingNonce));
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

function MarcoInner({ r2PublicUrl, previewFrameId }: MarcoClientProps) {
  const [settings, setSettings] = useState<FrameSettingsRecord | null>(null);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [unpaired, setUnpaired] = useState(false);
  const [pairCode, setPairCode] = useState("");
  const [pairError, setPairError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  const [deckIndex, setDeckIndex] = useState(0);
  const [slideTransition, setSlideTransition] = useState<{
    outgoing: SlideshowItem;
    kind: SlideTransitionKind;
    id: number;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [globeOpen, setGlobeOpen] = useState(false);
  const [replayingLetter, setReplayingLetter] = useState(false);
  const [videoUnmuted, setVideoUnmuted] = useState(false);
  const [tapHintVisible, setTapHintVisible] = useState(false);
  const [heartBursts, setHeartBursts] = useState<Array<{ id: number; x: number | null; y: number | null }>>([]);
  const [now, setNow] = useState(() => new Date());
  const [wakeOverrideUntilMs, setWakeOverrideUntilMs] = useState<number | null>(null);

  const syncVersionRef = useRef<number | null>(null);
  const pendingSeenIdsRef = useRef<Set<string>>(new Set());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const lastTouchTimeRef = useRef<number>(0);
  const heartIdRef = useRef<number>(0);
  const transitionIdRef = useRef<number>(0);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Register Service Worker for offline photo caching
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // Clock tick every 30s to switch night/day mode smoothly
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const fetchFullState = useCallback(async () => {
    try {
      // Flush any seen acknowledgments that failed while offline before fetching state
      if (pendingSeenIdsRef.current.size > 0) {
        const toFlush = Array.from(pendingSeenIdsRef.current);
        await Promise.all(
          toFlush.map(async (memoryId) => {
            try {
              const ack = await fetch(appendQueryParam("/api/frame/seen", "frameId", previewFrameId), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ memoryId }),
              });
              if (ack.ok) pendingSeenIdsRef.current.delete(memoryId);
            } catch {
              // Keep queued for next reconnect
            }
          })
        );
      }

      const res = await fetch(appendQueryParam("/api/frame/state", "frameId", previewFrameId), {
        cache: "no-store",
      });
      if (res.status === 401) {
        setUnpaired(true);
        return false;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        settings: FrameSettingsRecord;
        memories: MemoryRecord[];
      };
      if (handleRemoteReloadIfNeeded(data.settings.frameId, data.settings.reloadNonce)) {
        return true;
      }
      const mergedMemories = data.memories.map((m) =>
        pendingSeenIdsRef.current.has(m.id) && !m.seenAt ? { ...m, seenAt: new Date().toISOString() } : m
      );
      setUnpaired(false);
      setIsOffline(false);
      setSettings(data.settings);
      setMemories(mergedMemories);
      syncVersionRef.current = data.settings.syncVersion;
      void saveCachedFrameState(
        {
          settings: data.settings,
          memories: mergedMemories,
          savedAt: new Date().toISOString(),
        },
        previewFrameId ?? data.settings.frameId
      );
      return true;
    } catch {
      setIsOffline(true);
      return false;
    }
  }, [previewFrameId]);

  // Boot: hydrate from IndexedDB immediately, then fetch live state
  useEffect(() => {
    let active = true;
    (async () => {
      const cached = await loadCachedFrameState(previewFrameId);
      if (active && cached) {
        setSettings(cached.settings);
        setMemories(cached.memories);
        syncVersionRef.current = cached.settings.syncVersion;
      }
      if (active) {
        await fetchFullState();
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchFullState, previewFrameId]);

  // Fetch Erasmus weather periodically (every 30 min) — only depends on city/coords, never whole settings object
  const erasmusCity = settings?.erasmusCity;
  const erasmusLat = settings?.erasmusLat;
  const erasmusLon = settings?.erasmusLon;

  useEffect(() => {
    if (!erasmusCity || unpaired) return;
    let active = true;
    const loadWeather = async () => {
      try {
        const res = await fetch(appendQueryParam("/api/frame/weather", "frameId", previewFrameId));
        if (!res.ok) return;
        const json = (await res.json()) as { weather: WeatherInfo | null };
        if (active) setWeather(json.weather);
      } catch {
        // Silent degradation
      }
    };
    void loadWeather();
    const id = setInterval(loadWeather, 30 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [erasmusCity, erasmusLat, erasmusLon, unpaired, previewFrameId]);

  const frameState = useMemo(() => {
    if (!settings) return null;
    return resolveFrameMode(settings, memories, now, { wakeOverrideUntilMs });
  }, [settings, memories, now, wakeOverrideUntilMs]);

  // Automatically return to night mode once the 15-minute wake override expires
  useEffect(() => {
    if (wakeOverrideUntilMs === null) return;
    const remainingMs = wakeOverrideUntilMs - Date.now();
    if (remainingMs <= 0) {
      setWakeOverrideUntilMs(null);
      setNow(new Date());
      return;
    }
    const id = setTimeout(() => {
      setWakeOverrideUntilMs(null);
      setMenuOpen(false);
      setGalleryOpen(false);
      setGlobeOpen(false);
      setVideoUnmuted(false);
      setNow(new Date());
    }, remainingMs);
    return () => clearTimeout(id);
  }, [wakeOverrideUntilMs]);

  const handleWakeNight = useCallback(() => {
    const current = new Date();
    setWakeOverrideUntilMs(current.getTime() + NIGHT_WAKE_DURATION_MS);
    setNow(current);
    void fetchFullState();
  }, [fetchFullState]);

  // Poll authenticated /api/frame/sync (reads R2 sync/version.json with 0 compute on Neon) every 25s
  useEffect(() => {
    if (unpaired || frameState?.mode === "night") return;
    let timerId: ReturnType<typeof setTimeout>;
    let failureCount = 0;
    let cancelled = false;

    const schedule = () => {
      const delays = [25_000, 60_000, 120_000, 300_000];
      const delay = delays[Math.min(failureCount, delays.length - 1)];
      timerId = setTimeout(poll, delay);
    };

    const poll = async () => {
      if (cancelled) return;
      try {
        const syncUrl = appendQueryParam(`/api/frame/sync?t=${Date.now()}`, "frameId", previewFrameId);
        const res = await fetch(syncUrl, { cache: "no-store" });
        if (res.status === 401) {
          setUnpaired(true);
          return;
        }
        if (res.ok) {
          failureCount = 0;
          setIsOffline(false);
          const json = (await res.json()) as { version?: number | null; reloadNonce?: number };
          const activeId = settings?.frameId ?? previewFrameId;
          if (activeId && handleRemoteReloadIfNeeded(activeId, json.reloadNonce)) {
            return;
          }
          if (typeof json.version === "number" && json.version !== syncVersionRef.current) {
            await fetchFullState();
          }
        } else {
          failureCount += 1;
        }
      } catch {
        failureCount += 1;
        setIsOffline(true);
      }
      if (!cancelled) schedule();
    };

    schedule();
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [unpaired, frameState?.mode, fetchFullState, previewFrameId, settings?.frameId]);

  // Stable Madrid calendar day string so 30s clock ticks don't rebuild deck or reset slideshow timer
  const madridDayKey = useMemo(
    () =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Madrid",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(now),
    [now]
  );

  const albumMode = settings?.albumMode ?? "slideshow";
  const pinnedMemoryId = settings?.pinnedMemoryId ?? null;
  const returnDate = settings?.returnDate ?? null;
  const slideshowIntervalSec = settings?.slideshowIntervalSec ?? 25;

  const deck = useMemo(() => {
    if (!settings) return [];
    const anchorDate = new Date(`${madridDayKey}T12:00:00Z`);
    return buildSlideshowDeck(memories, { albumMode, pinnedMemoryId, returnDate }, anchorDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memories, albumMode, pinnedMemoryId, returnDate, madridDayKey, Boolean(settings)]);

  const safeIndex = deck.length > 0 ? deckIndex % deck.length : 0;
  const currentItem = deck[safeIndex] ?? null;
  const currentMemory = currentItem?.kind === "memory" ? currentItem.memory : null;
  const currentItemKind = currentItem?.kind ?? null;
  const currentMemoryId = currentMemory?.id ?? null;

  const goToDeckIndex = useCallback(
    (nextIndex: number, kind: SlideTransitionKind) => {
      if (deck.length === 0) return;
      const targetIndex = ((nextIndex % deck.length) + deck.length) % deck.length;
      const nextItem = deck[targetIndex] ?? null;
      if (
        currentItem &&
        nextItem &&
        getSlideshowItemKey(currentItem) !== getSlideshowItemKey(nextItem)
      ) {
        if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
        const id = ++transitionIdRef.current;
        setSlideTransition({ outgoing: currentItem, kind, id });
        transitionTimerRef.current = setTimeout(
          () => {
            setSlideTransition((prev) => (prev?.id === id ? null : prev));
            transitionTimerRef.current = null;
          },
          kind === "fade" ? FADE_TRANSITION_MS : SLIDE_TRANSITION_MS
        );
      }
      setDeckIndex(targetIndex);
    },
    [currentItem, deck]
  );

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, []);

  // Silently preload adjacent photos so crossfade and swipe transitions never flash black
  useEffect(() => {
    if (frameState?.mode !== "frame" || deck.length <= 1 || typeof Image === "undefined") return;
    const indices = [
      (safeIndex + 1) % deck.length,
      (safeIndex - 1 + deck.length) % deck.length,
    ];
    for (const idx of indices) {
      const candidate = deck[idx];
      if (candidate?.kind === "memory" && candidate.memory.type === "photo" && candidate.memory.mediaKey) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = `${r2PublicUrl}/${candidate.memory.mediaKey}`;
      }
    }
  }, [deck, frameState?.mode, r2PublicUrl, safeIndex]);

  // Auto-advance slideshow in normal frame mode (keyed on stable primitives, immune to 30s clock tick)
  useEffect(() => {
    if (
      !currentItemKind ||
      frameState?.mode !== "frame" ||
      deck.length <= 1 ||
      menuOpen ||
      galleryOpen ||
      globeOpen ||
      replayingLetter ||
      videoUnmuted
    ) {
      return;
    }
    const durationMs =
      currentItemKind === "countdown"
        ? COUNTDOWN_SLIDE_MS
        : Math.max(8, slideshowIntervalSec) * 1000;

    const id = setTimeout(() => {
      goToDeckIndex(safeIndex + 1, "fade");
    }, durationMs);
    return () => clearTimeout(id);
  }, [
    slideshowIntervalSec,
    frameState?.mode,
    deck.length,
    menuOpen,
    galleryOpen,
    globeOpen,
    replayingLetter,
    videoUnmuted,
    currentItemKind,
    currentMemoryId,
    safeIndex,
    goToDeckIndex,
  ]);

  // Menu auto-hide after 12s of inactivity
  const resetMenuTimer = useCallback(() => {
    if (menuTimerRef.current) clearTimeout(menuTimerRef.current);
    menuTimerRef.current = setTimeout(() => setMenuOpen(false), 12_000);
  }, []);

  const openMenu = useCallback(() => {
    setMenuOpen(true);
    setTapHintVisible(false);
    resetMenuTimer();
  }, [resetMenuTimer]);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    if (menuTimerRef.current) clearTimeout(menuTimerRef.current);
  }, []);

  const showSubtleHint = useCallback(() => {
    setTapHintVisible(true);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setTapHintVisible(false), 2500);
  }, []);

  const handleOpenWelcome = async () => {
    if (replayingLetter) {
      setReplayingLetter(false);
      return;
    }
    try {
      const res = await fetch(appendQueryParam("/api/frame/welcome-open", "frameId", previewFrameId), {
        method: "POST",
      });
      if (res.ok) {
        const json = (await res.json()) as { settings: FrameSettingsRecord };
        setSettings(json.settings);
        void saveCachedFrameState(
          { settings: json.settings, memories, savedAt: new Date().toISOString() },
          previewFrameId ?? json.settings.frameId
        );
        return;
      }
    } catch {
      // Optimistic fallback offline
    }
    if (settings) {
      const updated = { ...settings, welcomeOpenedAt: new Date().toISOString() };
      setSettings(updated);
    }
  };

  const handleMarkSeen = async (memoryId: string) => {
    const seenAt = new Date().toISOString();
    let nextMemories: MemoryRecord[] = [];
    setMemories((prev) => {
      nextMemories = prev.map((m) => (m.id === memoryId ? { ...m, seenAt: m.seenAt ?? seenAt } : m));
      return nextMemories;
    });
    if (settings) {
      void saveCachedFrameState(
        { settings, memories: nextMemories, savedAt: seenAt },
        previewFrameId ?? settings.frameId
      );
    }
    try {
      const res = await fetch(appendQueryParam("/api/frame/seen", "frameId", previewFrameId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memoryId }),
      });
      if (res.ok) {
        pendingSeenIdsRef.current.delete(memoryId);
        const json = (await res.json()) as { memory: MemoryRecord };
        let syncedMemories: MemoryRecord[] = [];
        setMemories((prev) => {
          syncedMemories = prev.map((m) => (m.id === memoryId ? json.memory : m));
          return syncedMemories;
        });
        if (settings) {
          void saveCachedFrameState(
            { settings, memories: syncedMemories, savedAt: new Date().toISOString() },
            previewFrameId ?? settings.frameId
          );
        }
      } else {
        pendingSeenIdsRef.current.add(memoryId);
      }
    } catch {
      pendingSeenIdsRef.current.add(memoryId);
    }
  };

  const handleTogglePin = async () => {
    if (!settings || !currentMemory) return;
    const nextMode = settings.albumMode === "pinned" ? "slideshow" : "pinned";
    const nextPinnedId = nextMode === "pinned" ? currentMemory.id : null;
    setSettings({ ...settings, albumMode: nextMode, pinnedMemoryId: nextPinnedId });
    try {
      const res = await fetch(appendQueryParam("/api/frame/pin", "frameId", previewFrameId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: nextMode, memoryId: nextPinnedId }),
      });
      if (res.ok) {
        const json = (await res.json()) as { settings: FrameSettingsRecord };
        setSettings(json.settings);
      }
    } catch {
      // Ignore offline
    }
  };

  const spawnHeart = useCallback((x: number | null = null, y: number | null = null) => {
    const id = ++heartIdRef.current;
    setHeartBursts((prev) => [...prev.slice(-8), { id, x, y }]);
    setTimeout(() => {
      setHeartBursts((prev) => prev.filter((b) => b.id !== id));
    }, 1900);
  }, []);

  const handlePhotoHeart = async (x: number, y: number) => {
    spawnHeart(x, y);
    try {
      await fetch(appendQueryParam("/api/frame/reactions", "frameId", previewFrameId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "heart",
          memoryId: currentMemory?.id ?? null,
          fromMember: null,
        }),
      });
    } catch {
      // Offline silent
    }
  };

  const handleSendMissYou = async (fromMember?: string): Promise<MissYouResult> => {
    spawnHeart(null, null);
    try {
      const res = await fetch(appendQueryParam("/api/frame/reactions", "frameId", previewFrameId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "miss_you",
          memoryId: currentMemory?.id ?? null,
          fromMember: fromMember ?? null,
        }),
      });
      if (!res.ok) {
        return { ok: false, notified: false, throttled: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        notified?: boolean;
        throttled?: boolean;
        total?: number;
      };
      return {
        ok: true,
        notified: Boolean(data.notified),
        throttled: Boolean(data.throttled),
        ...(typeof data.total === "number" ? { total: data.total } : {}),
      };
    } catch {
      return { ok: false, notified: false, throttled: false };
    }
  };

  const handleSelectMemoryFromModal = (memoryId: string) => {
    setGalleryOpen(false);
    setGlobeOpen(false);
    closeMenu();
    setVideoUnmuted(false);
    const idx = deck.findIndex((item) => item.kind === "memory" && item.memory.id === memoryId);
    if (idx !== -1) goToDeckIndex(idx, "fade");
  };

  const hasOverlayOpen = menuOpen || galleryOpen || globeOpen || replayingLetter;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (hasOverlayOpen) return;
    lastTouchTimeRef.current = Date.now();
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleGestureEnd = (endX: number, endY: number) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || hasOverlayOpen) return;

    const dx = endX - start.x;
    const dy = start.y - endY; // positive = swipe up

    if (dy >= SWIPE_UP_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx)) {
      openMenu();
      return;
    }
    if (Math.abs(dx) >= SWIPE_HORIZONTAL_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) && deck.length > 1) {
      setVideoUnmuted(false);
      goToDeckIndex(dx < 0 ? safeIndex + 1 : safeIndex - 1, dx < 0 ? "slide-next" : "slide-prev");
      return;
    }

    // Tap (minimal movement)
    if (Math.hypot(dx, dy) < 18) {
      const nowMs = Date.now();
      if (nowMs - lastTapTimeRef.current < 320) {
        lastTapTimeRef.current = 0;
        void handlePhotoHeart(endX, endY);
      } else {
        lastTapTimeRef.current = nowMs;
        if (currentMemory?.type !== "video") {
          showSubtleHint();
        }
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (hasOverlayOpen) return;
    lastTouchTimeRef.current = Date.now();
    const t = e.changedTouches[0];
    if (!t) return;
    handleGestureEnd(t.clientX, t.clientY);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hasOverlayOpen || e.button !== 0 || Date.now() - lastTouchTimeRef.current < 600) return;
    touchStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hasOverlayOpen || e.button !== 0 || Date.now() - lastTouchTimeRef.current < 600) return;
    handleGestureEnd(e.clientX, e.clientY);
  };

  const handleManualPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairError(null);
    const res = await fetch("/api/auth/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pairCode }),
    });
    if (!res.ok) {
      setPairError("Código de emparejamiento incorrecto.");
      return;
    }
    setPairCode("");
    setUnpaired(false);
    await fetchFullState();
  };

  if (unpaired) {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-canvas p-6 text-paper">
        <form
          onSubmit={handleManualPair}
          className="w-full max-w-md rounded-3xl border border-paper/15 bg-[#201A19] p-8 text-center shadow-2xl"
        >
          <CerquicaIsotipo className="mx-auto mb-4 h-20 w-20 shadow-xl" />
          <div className="mb-3">
            <CerquicaWordmark size="lg" brackets />
          </div>
          <h1 className="font-serif text-2xl italic text-paper/90">Marco sin vincular</h1>
          <p className="mt-2 text-sm text-paper/70">
            Introduce el código de emparejamiento (o abre el enlace mágico desde la app del emisor).
          </p>
          <input
            type="text"
            value={pairCode}
            onChange={(e) => setPairCode(e.target.value)}
            placeholder="Código de emparejamiento"
            className="mt-6 w-full rounded-2xl border border-paper/20 bg-canvas px-4 py-4 text-center text-lg text-paper outline-none focus:border-accent"
            required
          />
          {pairError && <p className="mt-3 text-sm text-accent">{pairError}</p>}
          <button
            type="submit"
            className="mt-5 min-h-14 w-full rounded-full bg-accent text-base font-semibold text-paper transition hover:bg-accent-dark"
          >
            Vincular este marco
          </button>
        </form>
      </div>
    );
  }

  if (!settings || !frameState) {
    return (
      <div className="flex h-dvh w-screen flex-col items-center justify-center gap-5 bg-canvas text-paper/70">
        <CerquicaIsotipo className="h-20 w-20 animate-soft-pulse" />
        <CerquicaWordmark size="xl" brackets />
        <p className="text-sm text-paper/55">Preparando tus recuerdos…</p>
      </div>
    );
  }

  if (frameState.mode === "welcome" || replayingLetter) {
    return (
      <CartaEstreno
        senderName={settings.senderName}
        recipientLabel={settings.recipientLabel}
        familyMembers={settings.familyMembers}
        letter={settings.welcomeLetter}
        isReplay={replayingLetter}
        onFinish={() => void handleOpenWelcome()}
      />
    );
  }

  if (frameState.mode === "night") {
    return (
      <ModoNoche
        onWake={handleWakeNight}
        pendingGiftCount={frameState.unreadQueue.length}
      />
    );
  }

  if (frameState.mode === "gift_inbox") {
    return (
      <RegaloPendiente
        senderName={settings.senderName}
        unreadQueue={frameState.unreadQueue}
        isMorningGift={frameState.isMorningGift}
        r2PublicUrl={r2PublicUrl}
        onMarkSeen={handleMarkSeen}
      />
    );
  }

  const renderDeckSlide = (item: SlideshowItem, interactive: boolean) => {
    if (item.kind === "countdown") {
      return (
        <PostalCuentaAtras
          daysLeft={item.daysLeft}
          senderName={settings.senderName}
          recipientLabel={settings.recipientLabel}
          erasmusCity={settings.erasmusCity}
        />
      );
    }
    return (
      <VisorCuadro
        memory={item.memory}
        senderName={settings.senderName}
        r2PublicUrl={r2PublicUrl}
        isOffline={isOffline}
        videoUnmuted={interactive ? videoUnmuted : false}
        onToggleVideoSound={interactive ? () => setVideoUnmuted((u) => !u) : () => {}}
        onVideoEnded={
          interactive
            ? () => {
                setVideoUnmuted(false);
                if (deck.length > 1) goToDeckIndex(safeIndex + 1, "fade");
              }
            : () => {}
        }
        onVideoError={
          interactive
            ? () => {
                setVideoUnmuted(false);
                if (deck.length > 1) {
                  setTimeout(() => goToDeckIndex(safeIndex + 1, "fade"), 3500);
                }
              }
            : () => {}
        }
      />
    );
  };

  const activeTransitionClasses = slideTransition ? getTransitionClasses(slideTransition.kind) : null;

  return (
    <main
      data-testid="frame-stage"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      className="relative h-dvh w-screen overflow-hidden bg-canvas select-none"
    >
      {frameState.mode === "empty" || !currentItem ? (
        <div className="flex h-full w-full flex-col items-center justify-center px-8 text-center text-paper/80">
          <CerquicaIsotipo className="mb-5 h-16 w-16 opacity-90" />
          <CerquicaWordmark size="lg" brackets className="mb-6" />
          <p className="font-serif text-3xl italic">
            Pronto llegarán los primeros recuerdos de {settings.senderName}
          </p>
          <p className="mt-3 text-sm text-paper/50">Desliza hacia arriba para abrir el menú</p>
        </div>
      ) : (
        <div className="relative h-full w-full overflow-hidden">
          {slideTransition && (
            <div
              key={`out-${getSlideshowItemKey(slideTransition.outgoing)}-${slideTransition.id}`}
              data-testid="slide-outgoing"
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 z-10 ${activeTransitionClasses?.outgoing ?? ""}`}
            >
              {renderDeckSlide(slideTransition.outgoing, false)}
            </div>
          )}
          <div
            key={getSlideshowItemKey(currentItem)}
            data-testid="slide-current"
            className={`absolute inset-0 z-20 ${activeTransitionClasses?.incoming ?? ""}`}
          >
            {renderDeckSlide(currentItem, true)}
          </div>
        </div>
      )}

      {/* Subtle anti-forget hint on single tap */}
      {tapHintVisible && !menuOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center">
          <span className="rounded-full bg-canvas/70 px-5 py-2 text-sm text-paper/85 backdrop-blur">
            Desliza hacia arriba para abrir el menú
          </span>
        </div>
      )}

      {/* Floating heart burst feedback at exact tap coordinates (or centered for menu button) */}
      {heartBursts.map((burst) => (
        <div
          key={burst.id}
          data-testid="heart-burst"
          style={
            burst.x !== null && burst.y !== null
              ? { left: `${burst.x}px`, top: `${burst.y}px` }
              : { left: "50%", top: "50%" }
          }
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2"
        >
          <Heart className="h-24 w-24 fill-accent text-accent animate-float-heart drop-shadow-2xl" />
        </div>
      ))}

      {/* Swipe-up menu overlay */}
      {menuOpen && (
        <ControlesMarco
          settings={settings}
          currentMemory={currentMemory}
          weather={weather}
          isOffline={isOffline}
          videoUnmuted={videoUnmuted}
          onClose={closeMenu}
          onUserActivity={resetMenuTimer}
          onOpenGallery={() => {
            closeMenu();
            setGalleryOpen(true);
          }}
          onOpenGlobe={() => {
            closeMenu();
            setGlobeOpen(true);
          }}
          onReplayLetter={() => {
            closeMenu();
            setReplayingLetter(true);
          }}
          onTogglePin={() => void handleTogglePin()}
          onToggleVideoSound={() => setVideoUnmuted((u) => !u)}
          onSendMissYou={handleSendMissYou}
        />
      )}

      {galleryOpen && (
        <GaleriaMarco
          memories={memories}
          senderName={settings.senderName}
          r2PublicUrl={r2PublicUrl}
          onSelectMemory={handleSelectMemoryFromModal}
          onClose={() => setGalleryOpen(false)}
        />
      )}

      {globeOpen && (
        <GloboInteractivo
          memories={memories}
          settings={settings}
          r2PublicUrl={r2PublicUrl}
          onSelectMemory={handleSelectMemoryFromModal}
          onClose={() => setGlobeOpen(false)}
        />
      )}
    </main>
  );
}

export function MarcoClient(props: MarcoClientProps) {
  return (
    <ErrorBoundary>
      <MarcoInner {...props} />
    </ErrorBoundary>
  );
}
