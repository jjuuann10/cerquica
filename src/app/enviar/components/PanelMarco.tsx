"use client";

import { useEffect, useState } from "react";
import {
  Bell,
  Check,
  Copy,
  Frame as FrameIcon,
  Heart,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import type { FrameSettingsRecord, MemoryRecord, ReactionRecord } from "@/db/repository";
import { SelectorUbicacion } from "./SelectorUbicacion";

export interface SenderFrameSummary {
  id: string;
  name: string;
  pairCode: string;
  effectivePairCode: string;
  isDefault: boolean;
  recipientLabel: string;
  lastSeenFrameAt: string | null;
  albumMode: "slideshow" | "pinned";
  pinnedMemoryId: string | null;
}

interface PanelMarcoProps {
  settings: FrameSettingsRecord;
  reactions: ReactionRecord[];
  pairCode: string;
  vapidPublicKey: string;
  frames: SenderFrameSummary[];
  pinnedMemory: MemoryRecord | null;
  r2PublicUrl: string;
  onSettingsUpdated: (settings: FrameSettingsRecord) => void;
  onUnpinMemory: () => Promise<void>;
  onSelectFrame: (frameId: string) => void;
  onCreateFrame: (name: string) => Promise<void>;
  onRenameFrame: (frameId: string, name: string) => Promise<void>;
  onDeleteFrame: (frameId: string) => Promise<void>;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Aún sin conectar";
  const diffMin = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (diffMin < 1) return "Hace un momento";
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `Hace ${diffH} h`;
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso)
  );
}

export function PanelMarco({
  settings,
  reactions,
  pairCode,
  vapidPublicKey,
  frames,
  pinnedMemory,
  r2PublicUrl,
  onSettingsUpdated,
  onUnpinMemory,
  onSelectFrame,
  onCreateFrame,
  onRenameFrame,
  onDeleteFrame,
}: PanelMarcoProps) {
  const [senderName, setSenderName] = useState(settings.senderName);
  const [recipientLabel, setRecipientLabel] = useState(settings.recipientLabel);
  const [familyMembers, setFamilyMembers] = useState<string[]>(settings.familyMembers);
  const [memberInput, setMemberInput] = useState("");
  const [returnDate, setReturnDate] = useState(settings.returnDate ?? "");
  const [erasmusCity, setErasmusCity] = useState(settings.erasmusCity);
  const [erasmusLat, setErasmusLat] = useState<number | null>(settings.erasmusLat);
  const [erasmusLon, setErasmusLon] = useState<number | null>(settings.erasmusLon);
  const [homeCity, setHomeCity] = useState(settings.homeCity ?? "");
  const [homeLat, setHomeLat] = useState<number | null>(settings.homeLat);
  const [homeLon, setHomeLon] = useState<number | null>(settings.homeLon);
  const [slideshowIntervalSec, setSlideshowIntervalSec] = useState(settings.slideshowIntervalSec);
  const [nightStart, setNightStart] = useState(settings.nightStart);
  const [nightEnd, setNightEnd] = useState(settings.nightEnd);
  const [welcomeLetter, setWelcomeLetter] = useState(settings.welcomeLetter);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [reloadNotice, setReloadNotice] = useState<string | null>(null);
  const [reloadingFrame, setReloadingFrame] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);

  const [newFrameName, setNewFrameName] = useState("");
  const [creatingFrame, setCreatingFrame] = useState(false);
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  const [editingFrameName, setEditingFrameName] = useState("");
  const [frameActionError, setFrameActionError] = useState<string | null>(null);

  // Sync form fields when switching active frame
  useEffect(() => {
    setSenderName(settings.senderName);
    setRecipientLabel(settings.recipientLabel);
    setFamilyMembers(settings.familyMembers);
    setReturnDate(settings.returnDate ?? "");
    setErasmusCity(settings.erasmusCity);
    setErasmusLat(settings.erasmusLat);
    setErasmusLon(settings.erasmusLon);
    setHomeCity(settings.homeCity ?? "");
    setHomeLat(settings.homeLat);
    setHomeLon(settings.homeLon);
    setSlideshowIntervalSec(settings.slideshowIntervalSec);
    setNightStart(settings.nightStart);
    setNightEnd(settings.nightEnd);
    setWelcomeLetter(settings.welcomeLetter);
    setSavedNotice(null);
    setReloadNotice(null);
  }, [settings]);

  const addMember = () => {
    const clean = memberInput.trim();
    if (!clean || familyMembers.includes(clean) || familyMembers.length >= 12) return;
    setFamilyMembers((prev) => [...prev, clean]);
    setMemberInput("");
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(null);
    try {
      const res = await fetch(`/api/sender/settings?frameId=${encodeURIComponent(settings.frameId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          senderName: senderName.trim() || "Tu persona",
          recipientLabel: recipientLabel.trim() || "casa",
          familyMembers,
          returnDate: returnDate.trim() || null,
          erasmusCity: erasmusCity.trim() || "Erasmus",
          ...(erasmusLat !== null && erasmusLon !== null ? { erasmusLat, erasmusLon } : {}),
          homeCity: homeCity.trim() || null,
          ...(homeLat !== null && homeLon !== null ? { homeLat, homeLon } : {}),
          slideshowIntervalSec,
          nightStart,
          nightEnd,
          welcomeLetter: welcomeLetter.trim() || settings.welcomeLetter,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { settings: FrameSettingsRecord };
        onSettingsUpdated(json.settings);
        setSavedNotice("Ajustes guardados y sincronizados con el marco");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetWelcome = async () => {
    const res = await fetch(`/api/sender/settings?frameId=${encodeURIComponent(settings.frameId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resetWelcome: true }),
    });
    if (res.ok) {
      const json = (await res.json()) as { settings: FrameSettingsRecord };
      onSettingsUpdated(json.settings);
      setSavedNotice("Carta de estreno reiniciada (volverá a salir cerrada en el marco)");
    }
  };

  const handleRemoteReload = async () => {
    setReloadingFrame(true);
    setReloadNotice(null);
    try {
      const res = await fetch(`/api/sender/frames/${encodeURIComponent(settings.frameId)}/reload`, {
        method: "POST",
      });
      if (res.ok) {
        setReloadNotice("✓ Señal enviada: el marco se actualizará en unos segundos.");
      } else {
        setReloadNotice("No se pudo enviar la señal de actualización.");
      }
    } catch {
      setReloadNotice("Error de conexión al actualizar el marco.");
    } finally {
      setReloadingFrame(false);
    }
  };

  const handleEnablePush = async () => {
    setPushNotice(null);
    if (!vapidPublicKey) {
      setPushNotice("Falta configurar las claves VAPID en el servidor.");
      return;
    }
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPushNotice("Este navegador no soporta Web Push. En iPhone, instala la app primero en pantalla de inicio.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushNotice("Permiso de notificaciones denegado.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await reg.update().catch(() => {});
      await navigator.serviceWorker.ready;
      const existingSub = await reg.pushManager.getSubscription();
      if (existingSub) {
        const oldEndpoint = existingSub.endpoint;
        await existingSub.unsubscribe().catch(() => {});
        await fetch("/api/sender/push", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: oldEndpoint }),
        }).catch(() => {});
      }
      const appServerKey = urlBase64ToUint8Array(vapidPublicKey);
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
      const json = sub.toJSON();
      const res = await fetch("/api/sender/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      if (res.ok) {
        setPushNotice("✓ Notificaciones activadas en este móvil. Pulsa «Probar aviso» para comprobarlo.");
      } else {
        setPushNotice("No se pudo guardar la suscripción en el servidor.");
      }
    } catch {
      setPushNotice("No se pudieron activar las notificaciones en este dispositivo.");
    }
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    setPushNotice(null);
    try {
      const res = await fetch("/api/sender/push/test", { method: "POST" });
      if (!res.ok) {
        setPushNotice("Error al enviar la prueba.");
        return;
      }
      const data = (await res.json()) as {
        delivered: number;
        total: number;
        pruned: number;
        errors: string[];
        hasVapid: boolean;
      };
      if (!data.hasVapid) {
        setPushNotice("Faltan las claves VAPID en el servidor.");
      } else if (data.total === 0) {
        setPushNotice("No hay ningún móvil suscrito. Pulsa primero «Activar avisos ❤️ en este móvil».");
      } else if (data.delivered > 0) {
        setPushNotice(
          `✓ Notificación de prueba enviada (${data.delivered}/${data.total}). Si no aparece en iPhone, bloquea la pantalla o revisa Ajustes → Notificaciones → Cerquica.`
        );
      } else {
        setPushNotice(
          `No se pudo entregar (${data.errors[0] || "suscripción caducada"}). Pulsa «Activar avisos ❤️ en este móvil» para renovarla.`
        );
      }
    } catch {
      setPushNotice("Error de conexión al probar los avisos.");
    } finally {
      setTestingPush(false);
    }
  };

  const handleCreateFrameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFrameName.trim();
    if (!clean || creatingFrame) return;
    setCreatingFrame(true);
    setFrameActionError(null);
    try {
      await onCreateFrame(clean);
      setNewFrameName("");
    } catch (err) {
      setFrameActionError(err instanceof Error ? err.message : "No se pudo crear el marco");
    } finally {
      setCreatingFrame(false);
    }
  };

  const activeFrameObj = frames.find((f) => f.id === settings.frameId) ?? null;
  const effectiveCode = activeFrameObj?.effectivePairCode || pairCode;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const pairUrl = effectiveCode ? `${origin}/marco?pair=${encodeURIComponent(effectiveCode)}` : `${origin}/marco`;

  const pinnedThumbUrl = pinnedMemory
    ? pinnedMemory.thumbKey
      ? `${r2PublicUrl}/${pinnedMemory.thumbKey}`
      : pinnedMemory.type === "photo" && pinnedMemory.mediaKey
        ? `${r2PublicUrl}/${pinnedMemory.mediaKey}`
        : null
    : null;

  return (
    <div className="space-y-6">
      {/* Active pinned memory banner (when pinned) */}
      {settings.albumMode === "pinned" && settings.pinnedMemoryId && (
        <section className="flex items-center justify-between gap-3 rounded-3xl border border-gold/40 bg-gold/10 p-4">
          <div className="flex min-w-0 items-center gap-3">
            {pinnedThumbUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={pinnedThumbUrl}
                crossOrigin="anonymous"
                alt={pinnedMemory?.caption ?? "Recuerdo fijado"}
                className="h-12 w-12 shrink-0 rounded-xl object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gold/20 text-gold">
                <Pin className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-gold">Fijado en el marco</p>
              <p className="truncate text-sm text-paper">
                {pinnedMemory?.caption || pinnedMemory?.location || "Recuerdo fijado"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onUnpinMemory()}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-gold px-4 text-xs font-semibold text-ink transition hover:opacity-90"
          >
            <Play className="h-3.5 w-3.5" />
            Volver al carrusel
          </button>
        </section>
      )}

      {/* Frame status card */}
      <section className="rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Wifi className="h-5 w-5 text-emerald-300" />
            <div>
              <p className="text-sm font-semibold text-paper">Estado del marco</p>
              <p className="text-xs text-paper/65">Última conexión: {formatRelativeTime(settings.lastSeenFrameAt)}</p>
            </div>
          </div>
          <span className="rounded-full bg-paper/10 px-3 py-1 text-xs text-paper/80">
            {settings.welcomeOpenedAt ? "Carta abierta" : "Carta sin abrir"}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleEnablePush()}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent/20 px-4 py-2 text-xs font-semibold text-accent hover:bg-accent/30"
          >
            <Bell className="h-3.5 w-3.5" />
            Activar avisos ❤️ en este móvil
          </button>
          <button
            type="button"
            disabled={testingPush}
            onClick={() => void handleTestPush()}
            className="inline-flex items-center gap-1.5 rounded-full bg-paper/10 px-4 py-2 text-xs text-paper/85 hover:bg-paper/20 disabled:opacity-50"
          >
            <Bell className="h-3.5 w-3.5 text-gold" />
            {testingPush ? "Probando…" : "Probar aviso"}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(pairUrl);
                setCopiedPair(true);
                setTimeout(() => setCopiedPair(false), 2500);
              } catch {
                // Ignore
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-paper/10 px-4 py-2 text-xs text-paper/80 hover:bg-paper/20"
          >
            <Copy className="h-3.5 w-3.5" />
            {copiedPair ? "Enlace copiado" : "Copiar enlace de la tablet"}
          </button>
          <button
            type="button"
            disabled={reloadingFrame}
            onClick={() => void handleRemoteReload()}
            className="inline-flex items-center gap-1.5 rounded-full bg-paper/10 px-4 py-2 text-xs text-paper/85 hover:bg-paper/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-gold ${reloadingFrame ? "animate-spin" : ""}`} />
            {reloadingFrame ? "Actualizando…" : "Actualizar marco"}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-paper/50">
          En iPhone, añade primero Cerquica a tu pantalla de inicio (Compartir → Añadir a pantalla de inicio) para activar notificaciones.
        </p>
        {pushNotice && <p className="mt-2 text-xs text-emerald-300">{pushNotice}</p>}
        {reloadNotice && <p className="mt-2 text-xs text-gold">{reloadNotice}</p>}
      </section>

      {/* Recent "Miss you" reactions (capped to latest 3) */}
      <section className="rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
        <h3 className="mb-3 flex items-center gap-2 font-serif text-lg italic text-paper">
          <Heart className="h-4 w-4 fill-accent text-accent" />
          Abrazos recibidos
        </h3>
        {reactions.filter((r) => r.kind === "miss_you").length === 0 ? (
          <p className="text-xs text-paper/55">Todavía no han pulsado &ldquo;Te echo de menos&rdquo;.</p>
        ) : (
          <ul className="space-y-2">
            {reactions
              .filter((r) => r.kind === "miss_you")
              .slice(0, 3)
              .map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 text-sm text-paper/85">
                  <span className="min-w-0 truncate">
                    {r.fromMember
                      ? `${r.fromMember} te extraña ❤️`
                      : `Desde ${settings.recipientLabel} te extrañan ❤️`}
                  </span>
                  <span className="shrink-0 text-xs text-paper/50">{formatRelativeTime(r.createdAt)}</span>
                </li>
              ))}
          </ul>
        )}
      </section>

      {/* Multi-frame management */}
      <section className="space-y-3 rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
        <div className="flex items-center gap-2">
          <FrameIcon className="h-4 w-4 text-gold" />
          <h3 className="font-serif text-lg italic text-paper">Tus marcos ({frames.length})</h3>
        </div>
        <p className="text-xs text-paper/55">
          Gestiona varios marcos independientes (familia, pareja, abuelos) con su propia carta, galería y enlace.
        </p>

        <ul className="space-y-2">
          {frames.map((frame) => {
            const isActive = frame.id === settings.frameId;
            const isEditing = editingFrameId === frame.id;
            return (
              <li
                key={frame.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-sm ${
                  isActive ? "border-accent/50 bg-accent/10" : "border-paper/10 bg-canvas"
                }`}
              >
                {isEditing ? (
                  <div className="flex w-full items-center gap-2">
                    <input
                      type="text"
                      maxLength={40}
                      value={editingFrameName}
                      onChange={(e) => setEditingFrameName(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-paper/15 bg-[#1F1A19] px-3 py-1.5 text-sm text-paper"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (editingFrameName.trim()) {
                          await onRenameFrame(frame.id, editingFrameName.trim());
                        }
                        setEditingFrameId(null);
                      }}
                      className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-paper"
                    >
                      Guardar
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingFrameId(null)}
                      className="rounded-full bg-paper/10 px-2.5 py-1 text-xs text-paper/75"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectFrame(frame.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-medium text-paper">
                        {frame.name}
                        {frame.isDefault && (
                          <span className="ml-2 rounded-full bg-paper/10 px-2 py-0.5 text-[10px] text-paper/70">
                            Principal
                          </span>
                        )}
                      </p>
                      <p className="truncate text-[11px] text-paper/55">
                        Código: {frame.effectivePairCode || "desde .env"}
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFrameId(frame.id);
                          setEditingFrameName(frame.name);
                        }}
                        className="rounded-full bg-paper/10 px-2.5 py-1 text-xs text-paper/80 hover:bg-paper/20"
                      >
                        Renombrar
                      </button>
                      {!frame.isDefault && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (
                              typeof window !== "undefined" &&
                              !window.confirm(`¿Eliminar el marco "${frame.name}" y todos sus recuerdos?`)
                            ) {
                              return;
                            }
                            await onDeleteFrame(frame.id);
                          }}
                          aria-label={`Eliminar marco ${frame.name}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-paper/10 text-rose-300 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <form onSubmit={handleCreateFrameSubmit} className="flex gap-2 pt-1">
          <input
            type="text"
            maxLength={40}
            value={newFrameName}
            onChange={(e) => setNewFrameName(e.target.value)}
            placeholder="Añadir otro marco (ej. Pareja)..."
            className="min-w-0 flex-1 rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={!newFrameName.trim() || creatingFrame}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-paper hover:bg-accent-dark disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            {creatingFrame ? "Creando…" : "Crear marco"}
          </button>
        </form>
        {frameActionError && <p className="text-xs text-accent">{frameActionError}</p>}
      </section>

      {/* Settings form */}
      <form onSubmit={handleSaveSettings} className="space-y-4 overflow-hidden rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
        <h3 className="font-serif text-xl italic text-paper">Ajustes del marco</h3>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-paper/70">Tu nombre</label>
            <input
              type="text"
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              className="w-full min-w-0 rounded-xl border border-paper/15 bg-canvas px-3 py-2.5 text-sm text-paper"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-paper/70">Nombre de tu casa</label>
            <input
              type="text"
              value={recipientLabel}
              onChange={(e) => setRecipientLabel(e.target.value)}
              className="w-full min-w-0 rounded-xl border border-paper/15 bg-canvas px-3 py-2.5 text-sm text-paper"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-paper/70">Familiares (para ❤️ Te echo de menos)</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={memberInput}
              onChange={(e) => setMemberInput(e.target.value)}
              placeholder="Añadir nombre..."
              className="min-w-0 flex-1 rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper"
            />
            <button
              type="button"
              onClick={addMember}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-paper"
              aria-label="Añadir familiar"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          {familyMembers.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {familyMembers.map((m) => (
                <span key={m} className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-3 py-1 text-xs text-paper">
                  {m}
                  <button type="button" onClick={() => setFamilyMembers((p) => p.filter((x) => x !== m))}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <SelectorUbicacion
          label="Ciudad actual (tiempo del marco)"
          value={erasmusCity}
          lat={erasmusLat}
          lon={erasmusLon}
          onChange={(next) => {
            setErasmusCity(next.name);
            setErasmusLat(next.lat);
            setErasmusLon(next.lon);
          }}
        />

        <SelectorUbicacion
          label="Ciudad de casa (origen de arcos en el globo)"
          value={homeCity}
          lat={homeLat}
          lon={homeLon}
          onChange={(next) => {
            setHomeCity(next.name);
            setHomeLat(next.lat);
            setHomeLon(next.lon);
          }}
        />

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-paper/70">Fecha de vuelta</label>
            <input
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              className="block w-full min-w-0 max-w-full appearance-none rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-paper/70">Segundos por foto</label>
            <input
              type="number"
              min={8}
              max={600}
              value={slideshowIntervalSec}
              onChange={(e) => setSlideshowIntervalSec(Number(e.target.value) || 25)}
              className="w-full min-w-0 rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-paper/70">Modo noche desde</label>
            <input
              type="time"
              value={nightStart}
              onChange={(e) => setNightStart(e.target.value)}
              className="block w-full min-w-0 max-w-full appearance-none rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-paper/70">Modo noche hasta</label>
            <input
              type="time"
              value={nightEnd}
              onChange={(e) => setNightEnd(e.target.value)}
              className="block w-full min-w-0 max-w-full appearance-none rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-paper/70">Carta de estreno</label>
          <textarea
            rows={4}
            maxLength={3000}
            value={welcomeLetter}
            onChange={(e) => setWelcomeLetter(e.target.value)}
            className="w-full rounded-xl border border-paper/15 bg-paper px-3 py-2 font-serif text-sm italic text-ink"
          />
        </div>

        {savedNotice && (
          <p className="inline-flex w-full items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
            <Check className="h-4 w-4" />
            {savedNotice}
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="min-h-12 flex-1 rounded-full bg-accent px-5 text-sm font-semibold text-paper hover:bg-accent-dark disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Guardar ajustes"}
          </button>
          <button
            type="button"
            onClick={() => void handleResetWelcome()}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-full bg-paper/10 px-4 text-xs font-medium text-paper/85 hover:bg-paper/20"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reiniciar carta
          </button>
        </div>
      </form>
    </div>
  );
}
