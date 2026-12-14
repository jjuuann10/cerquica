"use client";

import { useMemo, useState } from "react";
import { Calendar, Check, Eye, FileText, Film, Pencil, Pin, Search, Trash2, X } from "lucide-react";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { dateInputToIso, formatMemoryMetaDate, isoToMadridDateInput } from "@/lib/date-utils";
import type { SavedLocation } from "@/lib/globe-logic";
import { filterMemoriesByQuery } from "@/lib/memory-search";
import { SelectorUbicacion } from "./SelectorUbicacion";

interface HistorialRecuerdosProps {
  memories: MemoryRecord[];
  settings: FrameSettingsRecord;
  r2PublicUrl: string;
  recentLocations?: SavedLocation[];
  onUpdated: (memory: MemoryRecord) => void;
  onDeleted: (id: string) => void;
  onPinMemory: (memoryId: string | null) => Promise<void>;
}

const PREVIEW_LIMIT = 3;

export function HistorialRecuerdos({
  memories,
  settings,
  r2PublicUrl,
  recentLocations = [],
  onUpdated,
  onDeleted,
  onPinMemory,
}: HistorialRecuerdosProps) {
  const [allModalOpen, setAllModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [editingMemory, setEditingMemory] = useState<MemoryRecord | null>(null);
  const [editCaption, setEditCaption] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editLat, setEditLat] = useState<number | null>(null);
  const [editLon, setEditLon] = useState<number | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const previewMemories = useMemo(() => memories.slice(0, PREVIEW_LIMIT), [memories]);
  const filteredMemories = useMemo(
    () => filterMemoriesByQuery(memories, searchQuery),
    [memories, searchQuery]
  );

  const startEdit = (m: MemoryRecord) => {
    setEditingMemory(m);
    setEditCaption(m.caption ?? "");
    setEditLocation(m.location ?? "");
    setEditLat(m.locationLat);
    setEditLon(m.locationLon);
    setEditDate(isoToMadridDateInput(m.createdAt));
    setEditError(null);
  };

  const closeEditModal = () => {
    if (busyId) return;
    setEditingMemory(null);
    setEditError(null);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMemory) return;
    const id = editingMemory.id;
    const maxLen = editingMemory.type === "note" ? 600 : 280;
    const trimmedCaption = editCaption.trim();

    if (editingMemory.type === "note" && !trimmedCaption) {
      setEditError("Una nota no puede quedar vacía.");
      return;
    }
    if (trimmedCaption.length > maxLen) {
      setEditError(`El texto no puede superar ${maxLen} caracteres.`);
      return;
    }

    const createdAtIso = editDate ? dateInputToIso(editDate, editingMemory.createdAt) : null;
    const trimmedLocation = editLocation.trim();

    setBusyId(id);
    setEditError(null);
    try {
      const res = await fetch(`/api/sender/memories/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caption: trimmedCaption || null,
          location: trimmedLocation || null,
          locationLat: trimmedLocation ? editLat : null,
          locationLon: trimmedLocation ? editLon : null,
          ...(createdAtIso ? { createdAt: createdAtIso } : {}),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setEditError(errData.error ?? "No se pudieron guardar los cambios");
        return;
      }
      const { memory } = (await res.json()) as { memory: MemoryRecord };
      onUpdated(memory);
      setEditingMemory(null);
    } catch {
      setEditError("Error de conexión al guardar");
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

  const renderMemoryCard = (m: MemoryRecord) => {
    const isPinned = settings.albumMode === "pinned" && settings.pinnedMemoryId === m.id;
    const thumbUrl = m.thumbKey
      ? `${r2PublicUrl}/${m.thumbKey}`
      : m.type === "photo" && m.mediaKey
        ? `${r2PublicUrl}/${m.mediaKey}`
        : null;
    const metaLine = [m.location, formatMemoryMetaDate(m.createdAt)].filter(Boolean).join(" · ");

    return (
      <div key={m.id} className="flex gap-3 rounded-2xl border border-paper/10 bg-[#1F1A19] p-3">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-canvas">
          {thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbUrl}
              crossOrigin="anonymous"
              alt={m.caption ?? "Recuerdo"}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-paper text-accent">
              {m.type === "video" ? <Film className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                m.seenAt ? "bg-emerald-500/15 text-emerald-300" : "bg-accent/20 text-accent"
              }`}
            >
              <Eye className="h-3 w-3" />
              {m.seenAt ? "Visto" : "Pendiente"}
            </span>
            {metaLine && <span className="min-w-0 truncate text-xs text-paper/60">{metaLine}</span>}
          </div>

          <p className="mt-1.5 line-clamp-2 text-sm text-paper/90">
            {m.caption || (m.type === "video" ? "Vídeo sin texto" : "Foto sin texto")}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => startEdit(m)}
              className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-2.5 py-1 text-xs text-paper/85 hover:bg-paper/20"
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
  };

  const editingPreviewUrl = editingMemory
    ? editingMemory.type === "photo" && editingMemory.mediaKey
      ? `${r2PublicUrl}/${editingMemory.mediaKey}`
      : editingMemory.thumbKey
        ? `${r2PublicUrl}/${editingMemory.thumbKey}`
        : null
    : null;

  return (
    <>
      <div className="space-y-3">
        {previewMemories.map(renderMemoryCard)}

        <button
          type="button"
          onClick={() => {
            setSearchQuery("");
            setAllModalOpen(true);
          }}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-paper/15 bg-[#1F1A19] px-4 py-3 text-sm font-medium text-paper/90 transition hover:bg-paper/10"
        >
          <Search className="h-4 w-4 text-accent" />
          <span>
            {memories.length > PREVIEW_LIMIT
              ? `Ver más (${memories.length} recuerdos)`
              : "Ver más y buscar"}
          </span>
        </button>
      </div>

      {/* Overlay modal with ALL memories + magnifying-glass search by caption, date, or location */}
      {allModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Todos los recuerdos"
          onClick={() => setAllModalOpen(false)}
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-paper/15 bg-[#191413] text-paper shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-paper/10 px-5 py-4">
              <div>
                <h4 className="font-serif text-xl italic text-paper">
                  Todos los recuerdos ({memories.length})
                </h4>
                <p className="text-xs text-paper/55">Busca por descripción, ubicación o fecha</p>
              </div>
              <button
                type="button"
                onClick={() => setAllModalOpen(false)}
                aria-label="Cerrar listado de recuerdos"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-paper/10 text-paper hover:bg-paper/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Search bar with magnifying glass */}
            <div className="border-b border-paper/10 px-5 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-accent" />
                <input
                  type="search"
                  aria-label="Buscar recuerdos"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por texto, ciudad o fecha (ej. 14 dic, Praga)…"
                  className="w-full min-w-0 rounded-2xl border border-paper/15 bg-canvas py-2.5 pl-10 pr-10 text-sm text-paper outline-none focus:border-accent"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-paper/50 hover:text-paper"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Filtered memories list */}
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {filteredMemories.length === 0 ? (
                <p className="py-10 text-center text-sm text-paper/55">
                  No hay recuerdos que coincidan con &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                filteredMemories.map(renderMemoryCard)
              )}
            </div>
          </div>
        </div>
      )}

      {/* Overlay modal to edit caption, location and date over the publication */}
      {editingMemory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar recuerdo"
          onClick={closeEditModal}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-6"
        >
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-paper/15 bg-[#1F1A19] text-paper shadow-2xl"
          >
            {/* Modal header */}
            <div className="flex items-center justify-between border-b border-paper/10 px-5 py-4">
              <div>
                <h4 className="font-serif text-xl italic text-paper">Editar recuerdo</h4>
                <p className="text-xs text-paper/55">Modifica el texto, la ubicación o la fecha</p>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                aria-label="Cerrar edición"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-paper/10 text-paper hover:bg-paper/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable body with publication preview + fields */}
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* Visual publication preview */}
              <div className="overflow-hidden rounded-2xl border border-paper/10 bg-canvas">
                {editingPreviewUrl ? (
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-canvas">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={editingPreviewUrl}
                      crossOrigin="anonymous"
                      alt={editingMemory.caption ?? "Recuerdo"}
                      className="h-full w-full object-contain"
                    />
                    {editingMemory.type === "video" && (
                      <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-canvas/80 px-3 py-1 text-xs font-medium text-paper">
                        <Film className="h-3.5 w-3.5 text-accent" />
                        Vídeo
                      </span>
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          "radial-gradient(ellipse 68% 52% at 100% 100%, rgba(15,11,10,0.82) 0%, rgba(15,11,10,0.28) 55%, rgba(15,11,10,0) 100%)",
                      }}
                    />
                    <div className="pointer-events-none absolute bottom-3 right-3.5 max-w-[85%] text-right">
                      {editCaption.trim() && (
                        <p className="line-clamp-2 font-serif text-base leading-snug text-paper drop-shadow">
                          {editCaption.trim()}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-paper/80 drop-shadow">
                        {[
                          editLocation.trim() || null,
                          editDate ? formatMemoryMetaDate(`${editDate}T12:00:00.000Z`) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-paper p-5 text-ink">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
                      {[
                        editLocation.trim() || null,
                        editDate ? formatMemoryMetaDate(`${editDate}T12:00:00.000Z`) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Postal"}
                    </p>
                    <p className="mt-2 line-clamp-4 whitespace-pre-line font-serif text-lg italic">
                      {editCaption.trim() || "Tu nota aparecerá aquí…"}
                    </p>
                  </div>
                )}
              </div>

              {/* Caption / note text */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-sm font-medium text-paper/80">
                  <label htmlFor="edit-memory-caption">
                    {editingMemory.type === "note" ? "Texto de la nota" : "Pie de foto"}
                  </label>
                  <span className="text-xs font-normal text-paper/50">
                    {editCaption.length}/{editingMemory.type === "note" ? 600 : 280}
                  </span>
                </div>
                <textarea
                  id="edit-memory-caption"
                  rows={editingMemory.type === "note" ? 4 : 2}
                  maxLength={editingMemory.type === "note" ? 600 : 280}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  placeholder={
                    editingMemory.type === "note"
                      ? "Escribe el mensaje de la postal…"
                      : "Ej. Cenando por el centro"
                  }
                  className="w-full min-w-0 resize-none rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
                />
              </div>

              {/* Location picker */}
              <SelectorUbicacion
                label="Ubicación"
                value={editLocation}
                lat={editLat}
                lon={editLon}
                recentLocations={recentLocations}
                onChange={(next) => {
                  setEditLocation(next.name);
                  setEditLat(next.lat);
                  setEditLon(next.lon);
                }}
              />

              {/* Date picker */}
              <div>
                <label
                  htmlFor="edit-memory-date"
                  className="mb-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-paper/80"
                >
                  <Calendar className="h-4 w-4 text-accent" />
                  Fecha del recuerdo
                </label>
                <input
                  id="edit-memory-date"
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="block w-full min-w-0 max-w-full appearance-none rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
                />
              </div>

              {editError && (
                <p className="rounded-2xl bg-accent/15 px-4 py-2.5 text-sm text-accent">{editError}</p>
              )}
            </div>

            {/* Modal footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-paper/10 px-5 py-3.5">
              <button
                type="button"
                onClick={closeEditModal}
                disabled={busyId === editingMemory.id}
                className="min-h-12 rounded-full bg-paper/10 px-5 text-sm font-medium text-paper hover:bg-paper/20 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId === editingMemory.id}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-full bg-accent px-6 text-sm font-semibold text-paper shadow transition hover:bg-accent-dark disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {busyId === editingMemory.id ? "Guardando…" : "Guardar cambios"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
