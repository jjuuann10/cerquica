"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Eye,
  Frame as FrameIcon,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  X,
} from "lucide-react";
import type { FrameSettingsRecord, HomeRole } from "@/db/repository";
import { SelectorUbicacion } from "./SelectorUbicacion";

export interface SenderFrameSummary {
  id: string;
  name: string;
  pairCode: string;
  effectivePairCode: string;
  inviteCode?: string | null;
  isDefault: boolean;
  role: HomeRole;
  memberCount?: number;
  hasCustomR2?: boolean;
  storageGroup?: string;
  bucketLabel?: string | null;
  recipientLabel: string;
  lastSeenFrameAt: string | null;
  albumMode: "slideshow" | "pinned";
  pinnedMemoryId: string | null;
}

export interface CustomR2FormInput {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}

interface MemberItem {
  userId: string;
  username: string;
  displayName: string;
  role: HomeRole;
  createdAt: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function formatRelativeTime(iso: string | null): string {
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

/* -------------------------------------------------------------------------- */
/* 1. Compact Active Frame Selector Card (matches Stitch v2 design)           */
/* -------------------------------------------------------------------------- */

interface SelectorMarcosCardProps {
  frames: SenderFrameSummary[];
  activeFrameId: string;
  activeFrameName: string;
  activeRole: HomeRole;
  isInstanceAdmin: boolean;
  onSelectFrame: (frameId: string) => void;
  onCreateFrame: (name: string, r2Config?: CustomR2FormInput | null) => Promise<void>;
  onRenameFrame: (frameId: string, name: string) => Promise<void>;
  onDeleteFrame: (frameId: string) => Promise<void>;
}

export function SelectorMarcosCard({
  frames,
  activeFrameId,
  activeFrameName,
  activeRole,
  isInstanceAdmin,
  onSelectFrame,
  onCreateFrame,
  onRenameFrame,
  onDeleteFrame,
}: SelectorMarcosCardProps) {
  const [manageOpen, setManageOpen] = useState(false);
  const [newFrameName, setNewFrameName] = useState("");
  const [useCustomR2, setUseCustomR2] = useState(!isInstanceAdmin);
  const [r2AccountId, setR2AccountId] = useState("");
  const [r2BucketName, setR2BucketName] = useState("");
  const [r2AccessKeyId, setR2AccessKeyId] = useState("");
  const [r2SecretAccessKey, setR2SecretAccessKey] = useState("");
  const [testingR2, setTestingR2] = useState(false);
  const [r2Notice, setR2Notice] = useState<string | null>(null);
  const [copiedCors, setCopiedCors] = useState(false);

  const [creatingFrame, setCreatingFrame] = useState(false);
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  const [editingFrameName, setEditingFrameName] = useState("");
  const [frameActionError, setFrameActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isInstanceAdmin) setUseCustomR2(true);
  }, [isInstanceAdmin]);

  const needsR2 = !isInstanceAdmin || useCustomR2;

  const handleTestR2 = async () => {
    setTestingR2(true);
    setR2Notice(null);
    try {
      const res = await fetch("/api/sender/frames/test-r2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: r2AccountId.trim(),
          bucketName: r2BucketName.trim(),
          accessKeyId: r2AccessKeyId.trim(),
          secretAccessKey: r2SecretAccessKey.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setR2Notice("✓ Conexión con Cloudflare R2 verificada correctamente.");
      } else {
        setR2Notice(data.error ?? "No se pudo conectar al bucket R2.");
      }
    } catch {
      setR2Notice("Error de red comprobando R2.");
    } finally {
      setTestingR2(false);
    }
  };

  const handleCopyCors = async () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://tu-cerquica.vercel.app";
    const corsJson = JSON.stringify(
      [
        {
          AllowedOrigins: [origin],
          AllowedMethods: ["GET", "PUT", "HEAD"],
          AllowedHeaders: ["*"],
          ExposeHeaders: ["ETag"],
          MaxAgeSeconds: 3600,
        },
      ],
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(corsJson);
      setCopiedCors(true);
      setTimeout(() => setCopiedCors(false), 2500);
    } catch {
      // Ignore
    }
  };

  const handleCreateFrameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFrameName.trim();
    if (!clean || creatingFrame) return;
    setCreatingFrame(true);
    setFrameActionError(null);
    try {
      const r2Payload = needsR2
        ? {
            accountId: r2AccountId.trim(),
            bucketName: r2BucketName.trim(),
            accessKeyId: r2AccessKeyId.trim(),
            secretAccessKey: r2SecretAccessKey.trim(),
          }
        : null;
      await onCreateFrame(clean, r2Payload);
      setNewFrameName("");
      setR2AccountId("");
      setR2BucketName("");
      setR2AccessKeyId("");
      setR2SecretAccessKey("");
      setR2Notice(null);
      setManageOpen(false);
    } catch (err) {
      setFrameActionError(err instanceof Error ? err.message : "No se pudo crear el marco");
    } finally {
      setCreatingFrame(false);
    }
  };

  return (
    <section className="space-y-3 rounded-3xl border border-paper/10 bg-[#1F1A19] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
            <FrameIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-paper/55">
              Marco activo
            </p>
            <div className="flex items-center gap-2">
              <p className="truncate font-serif text-xl italic text-paper">{activeFrameName}</p>
              {activeRole === "member" && (
                <span className="shrink-0 rounded-full bg-paper/10 px-2 py-0.5 text-[10px] text-paper/75">
                  Miembro
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setManageOpen((v) => !v)}
          aria-expanded={manageOpen}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-paper/12 bg-canvas px-3 py-1.5 text-xs font-medium text-gold transition hover:bg-paper/10"
        >
          <span>+ Gestionar</span>
          {manageOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Quick frame switcher pills when user belongs to 2+ frames */}
      {frames.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {frames.map((frame) => {
            const isActive = frame.id === activeFrameId;
            return (
              <button
                key={frame.id}
                type="button"
                onClick={() => onSelectFrame(frame.id)}
                aria-pressed={isActive}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? "bg-gold text-ink shadow"
                    : "border border-paper/15 bg-canvas text-paper/80 hover:bg-paper/10"
                }`}
              >
                {frame.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Full-width "Ver marco" button directly beneath the active frame */}
      <a
        href={`/marco?frameId=${encodeURIComponent(activeFrameId)}`}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-paper/14 bg-[#2A2321] px-4 text-sm font-medium text-paper transition hover:bg-paper/15"
      >
        <Eye className="h-4 w-4 text-gold" />
        <span>Ver marco</span>
      </a>

      {/* Collapsible frame management & creation drawer */}
      {manageOpen && (
        <div className="space-y-3 border-t border-paper/10 pt-3">
          <ul className="space-y-2">
            {frames.map((frame) => {
              const isActive = frame.id === activeFrameId;
              const isEditing = editingFrameId === frame.id;
              return (
                <li
                  key={frame.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-sm ${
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
                          {frame.role === "member" && (
                            <span className="ml-2 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] text-gold">
                              Miembro
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[11px] text-paper/55">
                          {frame.hasCustomR2
                            ? `R2 propio (${frame.bucketLabel ?? "configurado"})`
                            : "R2 de la instancia"}
                        </p>
                      </button>
                      {frame.role === "owner" && (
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
                                  !window.confirm(`¿Eliminar el hogar "${frame.name}" y todos sus recuerdos?`)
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
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Create new Home / Frame */}
          <form onSubmit={handleCreateFrameSubmit} className="space-y-2.5 rounded-2xl border border-paper/10 bg-canvas p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-gold">
              Crear nuevo hogar / marco
            </p>
            <input
              type="text"
              maxLength={40}
              value={newFrameName}
              onChange={(e) => setNewFrameName(e.target.value)}
              placeholder="Añadir otro marco (ej. Pareja, Abuelos)..."
              className="w-full rounded-xl border border-paper/15 bg-[#1F1A19] px-3 py-2 text-sm text-paper outline-none focus:border-accent"
            />

            {isInstanceAdmin ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-paper/75">
                <input
                  type="checkbox"
                  checked={useCustomR2}
                  onChange={(e) => setUseCustomR2(e.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
                Usar un bucket de Cloudflare R2 propio (BYO-R2)
              </label>
            ) : (
              <p className="text-[11px] text-paper/65">
                Esta instancia aloja tus registros gratis; para crear tu propio hogar conecta tu bucket gratuito de Cloudflare R2 (10 GB/mes):
              </p>
            )}

            {needsR2 && (
              <div className="space-y-2 rounded-xl border border-paper/10 bg-[#1F1A19] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gold">
                    <Database className="h-3.5 w-3.5" />
                    Credenciales Cloudflare R2
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCors()}
                    className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-2.5 py-1 text-[11px] text-paper/80 hover:bg-paper/20"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedCors ? "CORS copiado" : "Copiar CORS"}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required={needsR2}
                    value={r2AccountId}
                    onChange={(e) => setR2AccountId(e.target.value)}
                    placeholder="Account ID"
                    className="w-full rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-xs text-paper outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    required={needsR2}
                    value={r2BucketName}
                    onChange={(e) => setR2BucketName(e.target.value)}
                    placeholder="Bucket Name"
                    className="w-full rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-xs text-paper outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    required={needsR2}
                    value={r2AccessKeyId}
                    onChange={(e) => setR2AccessKeyId(e.target.value)}
                    placeholder="Access Key ID"
                    className="w-full rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-xs text-paper outline-none focus:border-accent"
                  />
                  <input
                    type="password"
                    required={needsR2}
                    value={r2SecretAccessKey}
                    onChange={(e) => setR2SecretAccessKey(e.target.value)}
                    placeholder="Secret Access Key"
                    className="w-full rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-xs text-paper outline-none focus:border-accent"
                  />
                </div>
                <button
                  type="button"
                  disabled={testingR2 || !r2AccountId || !r2BucketName || !r2AccessKeyId || !r2SecretAccessKey}
                  onClick={() => void handleTestR2()}
                  className="w-full rounded-full bg-paper/10 py-1.5 text-xs font-medium text-paper/90 hover:bg-paper/20 disabled:opacity-45"
                >
                  {testingR2 ? "Comprobando conexión R2…" : "Probar conexión R2"}
                </button>
                {r2Notice && <p className="text-[11px] text-emerald-300">{r2Notice}</p>}
              </div>
            )}

            <button
              type="submit"
              disabled={!newFrameName.trim() || creatingFrame}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-paper hover:bg-accent-dark disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              {creatingFrame ? "Creando…" : "Crear marco"}
            </button>
            {frameActionError && <p className="text-xs text-accent">{frameActionError}</p>}
          </form>
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Subview: Estado del marco (Connection, Reload, Push & Home Members)     */
/* -------------------------------------------------------------------------- */

interface EstadoMarcoViewProps {
  settings: FrameSettingsRecord;
  pairCode: string;
  vapidPublicKey: string;
  activeFrame: SenderFrameSummary | null;
  onLeftFrame: (frameId: string) => void;
}

export function EstadoMarcoView({
  settings,
  pairCode,
  vapidPublicKey,
  activeFrame,
  onLeftFrame,
}: EstadoMarcoViewProps) {
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [reloadNotice, setReloadNotice] = useState<string | null>(null);
  const [reloadingFrame, setReloadingFrame] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);

  const [members, setMembers] = useState<MemberItem[]>([]);
  const [inviteCode, setInviteCode] = useState<string | null>(activeFrame?.inviteCode ?? null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [memberNotice, setMemberNotice] = useState<string | null>(null);
  const [regeneratingInvite, setRegeneratingInvite] = useState(false);

  const isOwner = (activeFrame?.role ?? "owner") === "owner";

  const loadMembers = useCallback(async () => {
    try {
      const res = await fetch(`/api/sender/frames/${encodeURIComponent(settings.frameId)}/members`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        inviteCode?: string | null;
        members?: MemberItem[];
      };
      if (Array.isArray(data.members)) setMembers(data.members);
      if (data.inviteCode !== undefined) setInviteCode(data.inviteCode);
    } catch {
      // Ignore offline/mock
    }
  }, [settings.frameId]);

  useEffect(() => {
    setReloadNotice(null);
    setMemberNotice(null);
    setInviteCode(activeFrame?.inviteCode ?? null);
    void loadMembers();
  }, [settings.frameId, activeFrame?.inviteCode, loadMembers]);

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

  const handleRegenerateInvite = async () => {
    setRegeneratingInvite(true);
    setMemberNotice(null);
    try {
      const res = await fetch(`/api/sender/frames/${encodeURIComponent(settings.frameId)}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "regenerate_invite" }),
      });
      if (res.ok) {
        const data = (await res.json()) as { inviteCode?: string };
        if (data.inviteCode) setInviteCode(data.inviteCode);
        setMemberNotice("Enlace de invitación regenerado (el anterior ha dejado de funcionar).");
      }
    } finally {
      setRegeneratingInvite(false);
    }
  };

  const handleRemoveMember = async (member: MemberItem) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`¿Expulsar a ${member.displayName} de este hogar?`)
    ) {
      return;
    }
    const res = await fetch(
      `/api/sender/frames/${encodeURIComponent(settings.frameId)}/members/${encodeURIComponent(member.userId)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setMembers((prev) => prev.filter((m) => m.userId !== member.userId));
    }
  };

  const handleLeaveHome = async () => {
    if (
      typeof window !== "undefined" &&
      !window.confirm("¿Seguro que quieres abandonar este hogar?")
    ) {
      return;
    }
    const res = await fetch(`/api/sender/frames/${encodeURIComponent(settings.frameId)}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "leave" }),
    });
    if (res.ok) {
      onLeftFrame(settings.frameId);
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

  const effectiveCode = activeFrame?.effectivePairCode || pairCode;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const pairUrl = effectiveCode ? `${origin}/marco?pair=${encodeURIComponent(effectiveCode)}` : `${origin}/marco`;
  const inviteUrl = inviteCode ? `${origin}/unirse?code=${encodeURIComponent(inviteCode)}` : "";

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Wifi className="h-5 w-5 text-emerald-300" />
            <div>
              <p className="text-sm font-semibold text-paper">Conexión del marco</p>
              <p className="text-xs text-paper/65">Última conexión: {formatRelativeTime(settings.lastSeenFrameAt)}</p>
            </div>
          </div>
          <span className="rounded-full bg-paper/10 px-3 py-1 text-xs text-paper/80">
            {settings.welcomeOpenedAt ? "Carta abierta" : "Carta sin abrir"}
          </span>
        </div>

        {isOwner && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-paper/10 px-4 text-xs font-medium text-paper/90 transition hover:bg-paper/20"
            >
              <Copy className="h-4 w-4 text-gold" />
              {copiedPair ? "Enlace copiado" : "Copiar enlace de la tablet"}
            </button>

            <button
              type="button"
              disabled={reloadingFrame}
              onClick={() => void handleRemoteReload()}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-paper/10 px-4 text-xs font-medium text-paper/90 transition hover:bg-paper/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 text-gold ${reloadingFrame ? "animate-spin" : ""}`} />
              {reloadingFrame ? "Actualizando…" : "Actualizar marco"}
            </button>
          </div>
        )}

        {reloadNotice && <p className="text-xs text-gold">{reloadNotice}</p>}

        <div className="space-y-2.5 border-t border-paper/10 pt-4">
          <p className="text-xs font-medium text-paper/75">Notificaciones en este móvil</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent/20 px-4 text-xs font-semibold text-accent hover:bg-accent/30"
            >
              <Bell className="h-3.5 w-3.5" />
              Activar avisos ❤️ en este móvil
            </button>
            <button
              type="button"
              disabled={testingPush}
              onClick={() => void handleTestPush()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-paper/10 px-4 text-xs text-paper/85 hover:bg-paper/20 disabled:opacity-50"
            >
              <Bell className="h-3.5 w-3.5 text-gold" />
              {testingPush ? "Probando…" : "Probar aviso"}
            </button>
          </div>
          <p className="text-[11px] text-paper/50">
            En iPhone, añade primero Cerquica a tu pantalla de inicio (Compartir → Añadir a pantalla de inicio) para activar notificaciones.
          </p>
          {pushNotice && <p className="text-xs text-emerald-300">{pushNotice}</p>}
        </div>
      </section>

      {/* Home members & invite sharing */}
      <section className="space-y-3 rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-gold" />
            <h3 className="font-serif text-lg italic text-paper">
              Miembros del hogar {members.length > 0 ? `(${members.length})` : ""}
            </h3>
          </div>
        </div>
        <p className="text-xs text-paper/55">
          Las personas de este hogar pueden subir fotos, vídeos y notas a este marco desde su propia cuenta.
        </p>

        {isOwner && inviteUrl && (
          <div className="space-y-2 rounded-2xl border border-paper/10 bg-canvas p-3.5">
            <p className="text-xs font-medium text-paper/80">Enlace de invitación al hogar</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(inviteUrl);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 2500);
                  } catch {
                    // Ignore
                  }
                }}
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-paper hover:bg-accent-dark"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {copiedInvite ? "Enlace copiado" : "Copiar invitación"}
              </button>
              <button
                type="button"
                disabled={regeneratingInvite}
                onClick={() => void handleRegenerateInvite()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-paper/10 px-3.5 text-xs text-paper/85 hover:bg-paper/20 disabled:opacity-45"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${regeneratingInvite ? "animate-spin" : ""}`} />
                Regenerar
              </button>
            </div>
            {memberNotice && <p className="text-[11px] text-gold">{memberNotice}</p>}
          </div>
        )}

        {members.length > 0 && (
          <ul className="space-y-2">
            {members.map((m) => (
              <li
                key={m.userId}
                className="flex items-center justify-between gap-2 rounded-2xl border border-paper/10 bg-canvas px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-paper">
                    {m.displayName}{" "}
                    <span className="font-normal text-paper/50">@{m.username}</span>
                  </p>
                  <p className="text-[11px] text-gold">
                    {m.role === "owner" ? "Creador del hogar" : "Miembro"}
                  </p>
                </div>
                {isOwner && m.role === "member" && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveMember(m)}
                    aria-label={`Expulsar a ${m.displayName}`}
                    className="rounded-full bg-paper/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    Quitar
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {!isOwner && (
          <button
            type="button"
            onClick={() => void handleLeaveHome()}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-rose-400/25 bg-rose-500/10 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
          >
            <LogOut className="h-3.5 w-3.5" />
            Abandonar este hogar
          </button>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Subview: Ajustes del marco                                              */
/* -------------------------------------------------------------------------- */

interface AjustesMarcoViewProps {
  settings: FrameSettingsRecord;
  onSettingsUpdated: (settings: FrameSettingsRecord) => void;
}

export function AjustesMarcoView({ settings, onSettingsUpdated }: AjustesMarcoViewProps) {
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

  return (
    <form
      onSubmit={handleSaveSettings}
      className="space-y-4 overflow-hidden rounded-3xl border border-paper/10 bg-[#1F1A19] p-5"
    >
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
  );
}
