"use client";

import { useState } from "react";
import { Check, Eye, FileText, Film, Pencil, Pin, Trash2 } from "lucide-react";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";

interface HistorialRecuerdosProps {
  memories: MemoryRecord[];
  settings: FrameSettingsRecord;
  r2PublicUrl: string;
  onUpdated: (memory: MemoryRecord) => void;
  onDeleted: (id: string) => void;
  onPinMemory: (memoryId: string | null) => Promise<void>;
}

export function HistorialRecuerdos({
  memories,
  settings,
  r2PublicUrl,
  onUpdated,
  onDeleted,
  onPinMemory,
}: HistorialRecuerdosProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCaption, setEditCaption] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const startEdit = (m: MemoryRecord) => {
    setEditingId(m.id);
    setEditCaption(m.caption ?? "");
  };

  const saveEdit = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/sender/memories/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caption: editCaption.trim() || null }),
      });
      if (res.ok) {
        const { memory } = (await res.json()) as { memory: MemoryRecord };
        onUpdated(memory);
        setEditingId(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (typeof window !== "undefined" && !window.confirm("¿Eliminar este recuerdo del marco?")) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/sender/memories/${id}`, { method: "DELETE" });
      if (res.ok) onDeleted(id);
    } finally {
      setBusyId(null);
    }
  };

  if (memories.length === 0) {
    return (
      <p className="rounded-2xl border border-paper/10 bg-[#1F1A19] p-6 text-center text-sm text-paper/60">
        Aún no has enviado ningún recuerdo.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {memories.map((m) => {
        const isPinned = settings.albumMode === "pinned" && settings.pinnedMemoryId === m.id;
        const thumbUrl = m.thumbKey
          ? `${r2PublicUrl}/${m.thumbKey}`
          : m.type === "photo" && m.mediaKey
            ? `${r2PublicUrl}/${m.mediaKey}`
            : null;

        return (
          <div
            key={m.id}
            className="flex gap-3 rounded-2xl border border-paper/10 bg-[#1F1A19] p-3"
          >
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-canvas">
              {thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbUrl} crossOrigin="anonymous" alt={m.caption ?? "Recuerdo"} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-paper text-accent">
                  {m.type === "video" ? <Film className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    m.seenAt ? "bg-emerald-500/15 text-emerald-300" : "bg-accent/20 text-accent"
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  {m.seenAt ? "Visto" : "Pendiente"}
                </span>
                {m.location && <span className="truncate text-xs text-paper/55">{m.location}</span>}
              </div>

              {editingId === m.id ? (
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={editCaption}
                    onChange={(e) => setEditCaption(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-paper/20 bg-canvas px-3 py-1.5 text-sm text-paper"
                  />
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => void saveEdit(m.id)}
                    aria-label="Guardar pie"
                    className="rounded-xl bg-accent px-3 text-paper"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <p className="mt-1.5 line-clamp-2 text-sm text-paper/90">
                  {m.caption || (m.type === "video" ? "Vídeo sin texto" : "Foto sin texto")}
                </p>
              )}

              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(m)}
                  className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-2.5 py-1 text-xs text-paper/80 hover:bg-paper/20"
                >
                  <Pencil className="h-3 w-3" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => void onPinMemory(isPinned ? null : m.id)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${
                    isPinned ? "bg-gold text-ink font-medium" : "bg-paper/10 text-paper/80 hover:bg-paper/20"
                  }`}
                >
                  <Pin className="h-3 w-3" />
                  {isPinned ? "Fijado" : "Fijar"}
                </button>
                <button
                  type="button"
                  disabled={busyId === m.id}
                  onClick={() => void handleDelete(m.id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-full bg-paper/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3 w-3" />
                  Borrar
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
