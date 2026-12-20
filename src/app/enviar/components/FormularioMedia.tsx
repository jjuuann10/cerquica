"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, Check, Film, ImagePlus, Plus, Sparkles, Upload, X } from "lucide-react";
import type { MemoryRecord } from "@/db/repository";
import { dateInputToIso, getMadridDateInput } from "@/lib/date-utils";
import { extractPhotoExif } from "@/lib/exif";
import type { SavedLocation } from "@/lib/globe-logic";
import {
  type ChunkedUploadPlan,
  preparePhotoForUpload,
  prepareVideoForUpload,
  uploadBlobChunkedWithProgress,
  uploadBlobWithProgress,
  validateClientMediaFile,
} from "@/lib/media-client";
import { SelectorUbicacion } from "./SelectorUbicacion";

export interface DestinationFrameOption {
  id: string;
  name: string;
  storageGroup?: string;
}

interface FormularioMediaProps {
  defaultCity: string;
  defaultLat: number | null;
  defaultLon: number | null;
  recentLocations: SavedLocation[];
  frames?: DestinationFrameOption[];
  activeFrameId?: string;
  onCreated: (memory: MemoryRecord) => void;
}

interface BatchMediaItem {
  localId: string;
  file: File;
  kind: "photo" | "video";
  previewUrl: string;
  caption: string;
  location: string;
  locationLat: number | null;
  locationLon: number | null;
  memoryDate: string;
  exifDateDetected: boolean;
  exifLocationDetected: boolean;
  status: "pending" | "uploading" | "done" | "error";
  phase?: "optimizing" | "uploading";
  progress: number;
  error?: string;
}

const MAX_BATCH_ITEMS = 20;

export function FormularioMedia({
  defaultCity,
  defaultLat,
  defaultLon,
  recentLocations,
  frames = [],
  activeFrameId,
  onCreated,
}: FormularioMediaProps) {
  const [items, setItems] = useState<BatchMediaItem[]>([]);
  const [targetFrameIds, setTargetFrameIds] = useState<string[]>(() =>
    activeFrameId ? [activeFrameId] : []
  );
  const [sharedCaption, setSharedCaption] = useState("");
  const [sharedLocation, setSharedLocation] = useState("");
  const [sharedLat, setSharedLat] = useState<number | null>(null);
  const [sharedLon, setSharedLon] = useState<number | null>(null);

  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<BatchMediaItem[]>([]);
  itemsRef.current = items;

  useEffect(() => {
    if (!activeFrameId) return;
    setTargetFrameIds((prev) => (prev.length === 0 ? [activeFrameId] : prev));
  }, [activeFrameId]);

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const toggleFrameTarget = (id: string) => {
    setTargetFrameIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      return [...prev, id];
    });
  };

  const updateItem = (localId: string, patch: Partial<BatchMediaItem>) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  };

  const removeItem = (localId: string) => {
    setItems((prev) => {
      const target = prev.find((it) => it.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((it) => it.localId !== localId);
    });
  };

  const clearAllItems = () => {
    for (const it of items) URL.revokeObjectURL(it.previewUrl);
    setItems([]);
  };

  const enrichWithExif = async (newItems: BatchMediaItem[]) => {
    const revCache = new Map<string, { name: string; lat: number; lon: number } | null>();

    for (const item of newItems) {
      if (item.kind !== "photo") continue;
      const exif = await extractPhotoExif(item.file);
      if (!exif.capturedDate && exif.lat === null) continue;

      let resolvedName: string | null = null;
      if (exif.lat !== null && exif.lon !== null) {
        const key = `${exif.lat.toFixed(2)},${exif.lon.toFixed(2)}`;
        if (revCache.has(key)) {
          const hit = revCache.get(key);
          resolvedName = hit?.name ?? null;
        } else {
          try {
            const res = await fetch(
              `/api/sender/reverse-geocode?lat=${encodeURIComponent(exif.lat)}&lon=${encodeURIComponent(exif.lon)}`
            );
            if (res.ok) {
              const data = (await res.json()) as { place?: { name: string; lat: number; lon: number } | null };
              revCache.set(key, data.place ?? null);
              resolvedName = data.place?.name ?? null;
            } else {
              revCache.set(key, null);
            }
          } catch {
            revCache.set(key, null);
          }
        }
      }

      setItems((prev) =>
        prev.map((it) => {
          if (it.localId !== item.localId) return it;
          return {
            ...it,
            ...(exif.capturedDate ? { memoryDate: exif.capturedDate, exifDateDetected: true } : {}),
            ...(exif.lat !== null && exif.lon !== null
              ? {
                  locationLat: exif.lat,
                  locationLon: exif.lon,
                  ...(resolvedName ? { location: resolvedName, exifLocationDetected: true } : {}),
                }
              : {}),
          };
        })
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (fileList.length === 0) return;

    setError(null);
    setSuccessMsg(null);

    const remainingSlots = Math.max(0, MAX_BATCH_ITEMS - items.length);
    if (remainingSlots === 0) {
      setError(`Máximo ${MAX_BATCH_ITEMS} recuerdos por envío.`);
      return;
    }

    const errors: string[] = [];
    const added: BatchMediaItem[] = [];
    const today = getMadridDateInput();
    const initialCity = defaultCity === "Erasmus" ? "" : defaultCity;

    for (const selected of fileList.slice(0, remainingSlots)) {
      const check = validateClientMediaFile(selected);
      if (!check.ok) {
        errors.push(`${selected.name}: ${check.error}`);
        continue;
      }
      added.push({
        localId: crypto.randomUUID(),
        file: selected,
        kind: check.kind,
        previewUrl: URL.createObjectURL(selected),
        caption: "",
        location: initialCity,
        locationLat: defaultLat,
        locationLon: defaultLon,
        memoryDate: today,
        exifDateDetected: false,
        exifLocationDetected: false,
        status: "pending",
        progress: 0,
      });
    }

    if (fileList.length > remainingSlots) {
      errors.push(`Solo se añadieron ${remainingSlots} archivos (límite de ${MAX_BATCH_ITEMS} por lote).`);
    }
    if (errors.length > 0) {
      setError(errors[0]);
    }
    if (added.length > 0) {
      setItems((prev) => [...prev, ...added]);
      void enrichWithExif(added);
    }
  };

  const applySharedLocationToAll = () => {
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        location: sharedLocation,
        locationLat: sharedLat,
        locationLon: sharedLon,
        exifLocationDetected: false,
      }))
    );
  };

  const applySharedCaptionToAll = () => {
    if (!sharedCaption.trim()) return;
    setItems((prev) => prev.map((it) => ({ ...it, caption: sharedCaption })));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pendingItems = items.filter((it) => it.status !== "done");
    if (pendingItems.length === 0 || uploading) return;

    setUploading(true);
    setError(null);
    setSuccessMsg(null);

    const frameIdsToUse =
      targetFrameIds.length > 0
        ? targetFrameIds
        : activeFrameId
          ? [activeFrameId]
          : frames[0]
            ? [frames[0].id]
            : [];

    let successCount = 0;
    const failedIds = new Set<string>();
    let lastErrorMessage: string | null = null;

    for (const item of pendingItems) {
      updateItem(item.localId, { status: "uploading", progress: 5, error: undefined });
      try {
        let mediaBlob: Blob;
        let thumbBlob: Blob | null = null;
        let mimeType: string;
        let width: number | null = null;
        let height: number | null = null;
        let durationSec: number | null = null;

        if (item.kind === "photo") {
          const prepared = await preparePhotoForUpload(item.file);
          mediaBlob = prepared.blob;
          thumbBlob = prepared.thumbBlob;
          mimeType = prepared.mimeType;
          width = prepared.width;
          height = prepared.height;
        } else {
          updateItem(item.localId, { phase: "optimizing", progress: 5 });
          const prepared = await prepareVideoForUpload(item.file, {
            onTranscodeProgress: (pct) => {
              updateItem(item.localId, {
                phase: "optimizing",
                progress: 5 + Math.round((pct / 100) * 35),
              });
            },
          });
          mediaBlob = prepared.file;
          thumbBlob = prepared.thumbBlob;
          mimeType = prepared.mimeType;
          width = prepared.width;
          height = prepared.height;
          durationSec = prepared.durationSec;
          updateItem(item.localId, { phase: "uploading", progress: 42 });
        }

        updateItem(item.localId, { phase: "uploading", progress: item.kind === "video" ? 42 : 15 });

        // Group target frames by R2 storageGroup so frames sharing a bucket deduplicate 1 upload,
        // while frames with distinct BYO-R2 buckets each receive their own upload.
        const groups = new Map<string, string[]>();
        if (frameIdsToUse.length === 0) {
          groups.set("instance", []);
        } else {
          for (const fid of frameIdsToUse) {
            const groupKey = frames.find((f) => f.id === fid)?.storageGroup ?? "instance";
            const list = groups.get(groupKey) ?? [];
            list.push(fid);
            groups.set(groupKey, list);
          }
        }

        const groupEntries = Array.from(groups.values());
        const createdAtIso = dateInputToIso(item.memoryDate);

        for (let gIdx = 0; gIdx < groupEntries.length; gIdx++) {
          const groupFrameIds = groupEntries[gIdx];
          const primaryFrameId = groupFrameIds[0];

          const signRes = await fetch("/api/sender/upload-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(primaryFrameId ? { frameId: primaryFrameId } : {}),
              kind: item.kind,
              mimeType,
              sizeBytes: mediaBlob.size,
              includeThumb: Boolean(thumbBlob),
              ...(thumbBlob ? { thumbSizeBytes: thumbBlob.size } : {}),
            }),
          });
          if (!signRes.ok) {
            const errData = (await signRes.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error ?? "No se pudo preparar la subida");
          }
          const signed = (await signRes.json()) as {
            uploadUrl: string;
            key: string;
            cacheControl?: string;
            chunkedUpload?: ChunkedUploadPlan;
            thumbUploadUrl?: string;
            thumbKey?: string;
          };

          const uploadStart = item.kind === "video" ? 42 : 15;
          const uploadTotalSpan = 90 - uploadStart;
          const basePct = uploadStart + Math.round((gIdx / groupEntries.length) * uploadTotalSpan);
          const spanPct = Math.round(uploadTotalSpan / groupEntries.length);

          if (signed.chunkedUpload) {
            await uploadBlobChunkedWithProgress(signed.chunkedUpload, mediaBlob, (pct) => {
              updateItem(item.localId, { progress: basePct + Math.round((pct / 100) * spanPct) });
            });
          } else {
            await uploadBlobWithProgress(
              signed.uploadUrl,
              mediaBlob,
              mimeType,
              (pct) => {
                updateItem(item.localId, { progress: basePct + Math.round((pct / 100) * spanPct) });
              },
              signed.cacheControl
            );
          }

          if (thumbBlob && signed.thumbUploadUrl) {
            await uploadBlobWithProgress(signed.thumbUploadUrl, thumbBlob, "image/jpeg", () => {}, signed.cacheControl);
          }

          const createRes = await fetch("/api/sender/memories", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(groupFrameIds.length > 0 ? { frameIds: groupFrameIds } : {}),
              type: item.kind,
              caption: item.caption.trim() || null,
              location: item.location.trim() || null,
              locationLat: item.locationLat,
              locationLon: item.locationLon,
              mediaKey: signed.key,
              thumbKey: signed.thumbKey ?? null,
              mimeType,
              width,
              height,
              durationSec,
              sizeBytes: mediaBlob.size,
              ...(createdAtIso ? { createdAt: createdAtIso } : {}),
            }),
          });
          if (!createRes.ok) {
            const errData = (await createRes.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error ?? "No se pudo guardar el recuerdo");
          }

          const payload = (await createRes.json()) as {
            memory: MemoryRecord;
            memories?: MemoryRecord[];
          };
          const createdList = payload.memories ?? [payload.memory];
          const forActive = activeFrameId
            ? createdList.find((m) => (m.frameId ?? activeFrameId) === activeFrameId)
            : createdList[0];
          if (forActive) {
            onCreated(forActive);
          }
        }

        updateItem(item.localId, { status: "done", progress: 100 });
        successCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error enviando el recuerdo";
        failedIds.add(item.localId);
        lastErrorMessage = msg;
        updateItem(item.localId, {
          status: "error",
          progress: 0,
          error: msg,
        });
      }
    }

    setUploading(false);

    if (failedIds.size === 0) {
      for (const it of itemsRef.current) {
        URL.revokeObjectURL(it.previewUrl);
      }
      setItems([]);
      setSharedCaption("");
      setSuccessMsg(
        successCount === 1
          ? "¡Enviado! En segundos aparecerá como regalo en el marco."
          : `¡${successCount} recuerdos enviados! En segundos aparecerán como regalos en el marco.`
      );
    } else {
      setItems((prev) => {
        for (const it of prev) {
          if (it.status === "done") URL.revokeObjectURL(it.previewUrl);
        }
        return prev.filter((it) => it.status !== "done");
      });
      if (pendingItems.length === 1 && lastErrorMessage) {
        setError(lastErrorMessage);
      } else {
        setError(
          `Se enviaron ${successCount} recuerdos, pero ${failedIds.size} fallaron${lastErrorMessage ? ` (${lastErrorMessage})` : ""}. Puedes reintentarlos.`
        );
      }
    }
  };

  const singleItem = items.length === 1 ? items[0] : null;
  const totalProgress =
    items.length > 0 ? Math.round(items.reduce((acc, it) => acc + it.progress, 0) / items.length) : 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/mp4,video/webm,video/quicktime"
        onChange={handleFileChange}
        className="hidden"
      />

      {frames.length > 1 && (
        <div className="rounded-2xl border border-paper/10 bg-[#1F1A19] p-3.5">
          <p className="mb-2 text-xs font-medium text-paper/70">Enviar a estos marcos</p>
          <div className="flex flex-wrap gap-2">
            {frames.map((frame) => {
              const selected = targetFrameIds.includes(frame.id);
              return (
                <button
                  key={frame.id}
                  type="button"
                  onClick={() => toggleFrameTarget(frame.id)}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    selected
                      ? "bg-accent text-paper shadow"
                      : "border border-paper/15 bg-canvas text-paper/75 hover:bg-paper/10"
                  }`}
                >
                  {selected && <Check className="h-3.5 w-3.5" />}
                  {frame.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {items.length === 0 && (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed border-paper/20 bg-[#1F1A19] p-6 text-center transition hover:border-accent/60"
        >
          <div className="py-8">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
              <ImagePlus className="h-7 w-7" />
            </div>
            <p className="text-base font-medium text-paper">Toca para elegir fotos o vídeos</p>
            <p className="mt-1 text-xs text-paper/55">
              Puedes seleccionar varias fotos a la vez · Fecha y lugar automáticos por EXIF
            </p>
          </div>
        </button>
      )}

      {singleItem && (
        <>
          <div className="relative overflow-hidden rounded-3xl border border-paper/15 bg-[#1F1A19] p-3">
            {singleItem.kind === "video" ? (
              <video src={singleItem.previewUrl} controls playsInline className="max-h-72 w-full rounded-2xl object-contain" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={singleItem.previewUrl} alt="Vista previa" className="max-h-72 w-full rounded-2xl object-contain" />
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {(singleItem.exifDateDetected || singleItem.exifLocationDetected) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2.5 py-1 text-[11px] font-medium text-gold">
                    <Sparkles className="h-3 w-3" />
                    EXIF detectado
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-3 py-1.5 text-xs font-medium text-paper/90 hover:bg-paper/20 disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Añadir más fotos
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => removeItem(singleItem.localId)}
                  aria-label="Quitar archivo"
                  className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 disabled:opacity-45"
                >
                  <X className="h-3.5 w-3.5" />
                  Quitar
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-paper/80">
              Pie de foto corto (aparece en la esquina inferior derecha)
            </label>
            <input
              type="text"
              maxLength={280}
              value={singleItem.caption}
              onChange={(e) => updateItem(singleItem.localId, { caption: e.target.value })}
              placeholder="Ej. Paseando por el centro con nieve"
              className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
            />
          </div>

          <SelectorUbicacion
            value={singleItem.location}
            lat={singleItem.locationLat}
            lon={singleItem.locationLon}
            recentLocations={recentLocations}
            onChange={(next) =>
              updateItem(singleItem.localId, {
                location: next.name,
                locationLat: next.lat,
                locationLon: next.lon,
                exifLocationDetected: false,
              })
            }
          />

          <div>
            <label className="mb-1.5 flex items-center justify-between text-sm font-medium text-paper/80">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-accent" />
                Fecha del recuerdo
              </span>
              <span className="text-xs font-normal text-paper/50">
                {singleItem.exifDateDetected ? "Leída de la foto (EXIF)" : "Hoy por defecto"}
              </span>
            </label>
            <input
              type="date"
              aria-label="Fecha del recuerdo"
              value={singleItem.memoryDate}
              onChange={(e) =>
                updateItem(singleItem.localId, { memoryDate: e.target.value, exifDateDetected: false })
              }
              className="block w-full min-w-0 max-w-full appearance-none rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
            />
          </div>
        </>
      )}

      {items.length >= 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-serif text-lg italic text-paper">
              Lote de {items.length} recuerdos
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={uploading || items.length >= MAX_BATCH_ITEMS}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-full bg-paper/10 px-3.5 py-1.5 text-xs font-medium text-paper hover:bg-paper/20 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir más
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={clearAllItems}
                className="rounded-full bg-paper/10 px-3 py-1.5 text-xs text-paper/70 hover:bg-paper/20 disabled:opacity-45"
              >
                Limpiar
              </button>
            </div>
          </div>

          {/* Quick apply-to-all controls */}
          <div className="space-y-3 rounded-2xl border border-paper/12 bg-[#1F1A19] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-gold">
              Aplicar a todas (opcional)
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={280}
                value={sharedCaption}
                onChange={(e) => setSharedCaption(e.target.value)}
                placeholder="Texto común para todas..."
                className="min-w-0 flex-1 rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={applySharedCaptionToAll}
                disabled={!sharedCaption.trim() || uploading}
                className="shrink-0 rounded-xl bg-paper/10 px-3 py-2 text-xs font-medium text-paper hover:bg-paper/20 disabled:opacity-45"
              >
                Aplicar texto
              </button>
            </div>
            <div className="space-y-2">
              <SelectorUbicacion
                label="Ubicación común"
                value={sharedLocation}
                lat={sharedLat}
                lon={sharedLon}
                recentLocations={recentLocations}
                onChange={(next) => {
                  setSharedLocation(next.name);
                  setSharedLat(next.lat);
                  setSharedLon(next.lon);
                }}
              />
              <button
                type="button"
                onClick={applySharedLocationToAll}
                disabled={uploading}
                className="w-full rounded-xl bg-paper/10 py-2 text-xs font-medium text-paper/90 hover:bg-paper/20 disabled:opacity-45"
              >
                Aplicar ubicación a las {items.length} fotos
              </button>
            </div>
          </div>

          {/* Editable per-item list */}
          <div className="space-y-3">
            {items.map((item, idx) => (
              <div
                key={item.localId}
                className="space-y-3 rounded-2xl border border-paper/12 bg-[#1F1A19] p-3.5"
              >
                <div className="flex items-start gap-3">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-canvas">
                    {item.kind === "video" ? (
                      <div className="flex h-full w-full items-center justify-center text-accent">
                        <Film className="h-6 w-6" />
                      </div>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-paper/80">
                        {idx + 1}. {item.file.name}
                      </span>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => removeItem(item.localId)}
                        aria-label={`Quitar ${item.file.name}`}
                        className="rounded-full p-1 text-paper/50 hover:bg-paper/10 hover:text-paper disabled:opacity-40"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    {(item.exifDateDetected || item.exifLocationDetected) && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-medium text-gold">
                        <Sparkles className="h-2.5 w-2.5" />
                        {[item.exifDateDetected ? "Fecha EXIF" : null, item.exifLocationDetected ? "Lugar EXIF" : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  maxLength={280}
                  value={item.caption}
                  disabled={uploading}
                  onChange={(e) => updateItem(item.localId, { caption: e.target.value })}
                  placeholder="Pie de foto..."
                  className="w-full rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper outline-none focus:border-accent"
                />

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <SelectorUbicacion
                    label="Lugar"
                    value={item.location}
                    lat={item.locationLat}
                    lon={item.locationLon}
                    recentLocations={recentLocations}
                    onChange={(next) =>
                      updateItem(item.localId, {
                        location: next.name,
                        locationLat: next.lat,
                        locationLon: next.lon,
                        exifLocationDetected: false,
                      })
                    }
                  />
                  <div>
                    <label className="mb-1 block text-xs text-paper/70">Fecha</label>
                    <input
                      type="date"
                      aria-label={`Fecha de ${item.file.name}`}
                      value={item.memoryDate}
                      disabled={uploading}
                      onChange={(e) =>
                        updateItem(item.localId, { memoryDate: e.target.value, exifDateDetected: false })
                      }
                      className="block w-full min-w-0 max-w-full appearance-none rounded-xl border border-paper/15 bg-canvas px-3 py-2 text-sm text-paper outline-none focus:border-accent"
                    />
                  </div>
                </div>

                {item.status === "uploading" && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper/10">
                      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${item.progress}%` }} />
                    </div>
                    <p className="text-right text-[11px] text-paper/65">
                      {item.phase === "optimizing" ? `Optimizando vídeo… ${item.progress}%` : `Subiendo… ${item.progress}%`}
                    </p>
                  </div>
                )}
                {item.status === "done" && (
                  <p className="inline-flex items-center gap-1 text-xs text-emerald-300">
                    <Check className="h-3.5 w-3.5" /> Enviado
                  </p>
                )}
                {item.status === "error" && item.error && (
                  <p className="text-xs text-accent">{item.error}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {uploading && singleItem && (
        <div className="space-y-1.5">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-paper/10">
            <div
              className="h-full rounded-full bg-accent transition-all duration-200"
              style={{ width: `${totalProgress}%` }}
            />
          </div>
          <p className="text-right text-xs text-paper/65">
            {singleItem.phase === "optimizing" ? `Optimizando vídeo… ${totalProgress}%` : `Subiendo… ${totalProgress}%`}
          </p>
        </div>
      )}

      {error && <p className="rounded-2xl bg-accent/15 px-4 py-3 text-sm text-accent">{error}</p>}
      {successMsg && (
        <p className="inline-flex w-full items-center gap-2 rounded-2xl bg-emerald-500/15 px-4 py-3 text-sm text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          {successMsg}
        </p>
      )}

      <button
        type="submit"
        disabled={items.length === 0 || uploading}
        className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-paper shadow-lg transition hover:bg-accent-dark disabled:opacity-45"
      >
        <Upload className="h-5 w-5" />
        {uploading
          ? `Enviando al marco (${totalProgress}%)…`
          : items.length > 1
            ? `Enviar ${items.length} recuerdos al marco`
            : "Enviar al marco"}
      </button>
    </form>
  );
}
