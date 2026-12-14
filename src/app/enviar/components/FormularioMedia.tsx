"use client";

import { useState } from "react";
import { Calendar, Check, ImagePlus, Upload } from "lucide-react";
import type { MemoryRecord } from "@/db/repository";
import { dateInputToIso, getMadridDateInput } from "@/lib/date-utils";
import type { SavedLocation } from "@/lib/globe-logic";
import {
  preparePhotoForUpload,
  prepareVideoForUpload,
  uploadBlobWithProgress,
  validateClientMediaFile,
} from "@/lib/media-client";
import { SelectorUbicacion } from "./SelectorUbicacion";

interface FormularioMediaProps {
  defaultCity: string;
  defaultLat: number | null;
  defaultLon: number | null;
  recentLocations: SavedLocation[];
  onCreated: (memory: MemoryRecord) => void;
}

export function FormularioMedia({
  defaultCity,
  defaultLat,
  defaultLon,
  recentLocations,
  onCreated,
}: FormularioMediaProps) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [kind, setKind] = useState<"photo" | "video" | null>(null);
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState(defaultCity === "Erasmus" ? "" : defaultCity);
  const [locationLat, setLocationLat] = useState<number | null>(defaultLat);
  const [locationLon, setLocationLon] = useState<number | null>(defaultLon);
  const [memoryDate, setMemoryDate] = useState(() => getMadridDateInput());
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setError(null);
    setSuccessMsg(null);
    const check = validateClientMediaFile(selected);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(selected);
    setKind(check.kind);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !kind || uploading) return;
    setUploading(true);
    setError(null);
    setSuccessMsg(null);
    setProgress(5);

    try {
      let mediaBlob: Blob;
      let thumbBlob: Blob | null = null;
      let mimeType: string;
      let width: number | null = null;
      let height: number | null = null;
      let durationSec: number | null = null;

      if (kind === "photo") {
        const prepared = await preparePhotoForUpload(file);
        mediaBlob = prepared.blob;
        thumbBlob = prepared.thumbBlob;
        mimeType = prepared.mimeType;
        width = prepared.width;
        height = prepared.height;
      } else {
        const prepared = await prepareVideoForUpload(file);
        mediaBlob = prepared.file;
        thumbBlob = prepared.thumbBlob;
        mimeType = file.type;
        width = prepared.width;
        height = prepared.height;
        durationSec = prepared.durationSec;
      }

      setProgress(15);

      const signRes = await fetch("/api/sender/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          mimeType,
          sizeBytes: mediaBlob.size,
          includeThumb: Boolean(thumbBlob),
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
        thumbUploadUrl?: string;
        thumbKey?: string;
      };

      await uploadBlobWithProgress(
        signed.uploadUrl,
        mediaBlob,
        mimeType,
        (pct) => {
          setProgress(15 + Math.round(pct * 0.7));
        },
        signed.cacheControl
      );

      if (thumbBlob && signed.thumbUploadUrl) {
        await uploadBlobWithProgress(signed.thumbUploadUrl, thumbBlob, "image/jpeg", () => {}, signed.cacheControl);
      }

      setProgress(92);

      const createdAtIso = dateInputToIso(memoryDate);
      const createRes = await fetch("/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: kind,
          caption: caption.trim() || null,
          location: location.trim() || null,
          locationLat,
          locationLon,
          mediaKey: signed.key,
          thumbKey: signed.thumbKey ?? null,
          mimeType,
          width,
          height,
          durationSec,
          ...(createdAtIso ? { createdAt: createdAtIso } : {}),
        }),
      });
      if (!createRes.ok) {
        const errData = (await createRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error ?? "No se pudo guardar el recuerdo");
      }

      const { memory } = (await createRes.json()) as { memory: MemoryRecord };
      onCreated(memory);
      setProgress(100);
      setSuccessMsg("¡Enviado! En segundos aparecerá como regalo en el marco.");
      setFile(null);
      setKind(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setCaption("");
      setMemoryDate(getMadridDateInput());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error enviando el recuerdo");
    } finally {
      setUploading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <label className="flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed border-paper/20 bg-[#1F1A19] p-6 text-center transition hover:border-accent/60">
        {previewUrl ? (
          kind === "video" ? (
            <video src={previewUrl} controls playsInline className="max-h-72 w-full rounded-2xl object-contain" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Vista previa" className="max-h-72 w-full rounded-2xl object-contain" />
          )
        ) : (
          <div className="py-8">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
              <ImagePlus className="h-7 w-7" />
            </div>
            <p className="text-base font-medium text-paper">Toca para elegir foto o vídeo</p>
            <p className="mt-1 text-xs text-paper/55">Fotos optimizadas automáticamente · Vídeos hasta 100 MB</p>
          </div>
        )}
        <input
          type="file"
          accept="image/*,video/mp4,video/webm,video/quicktime"
          onChange={handleFileChange}
          className="hidden"
        />
      </label>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-paper/80">
          Pie de foto corto (aparece en la esquina inferior derecha)
        </label>
        <input
          type="text"
          maxLength={280}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Ej. Paseando por el centro con nieve"
          className="w-full rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
        />
      </div>

      <SelectorUbicacion
        value={location}
        lat={locationLat}
        lon={locationLon}
        recentLocations={recentLocations}
        onChange={(next) => {
          setLocation(next.name);
          setLocationLat(next.lat);
          setLocationLon(next.lon);
        }}
      />

      <div>
        <label className="mb-1.5 flex items-center justify-between text-sm font-medium text-paper/80">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-accent" />
            Fecha del recuerdo
          </span>
          <span className="text-xs font-normal text-paper/50">Hoy por defecto</span>
        </label>
        <input
          type="date"
          aria-label="Fecha del recuerdo"
          value={memoryDate}
          onChange={(e) => setMemoryDate(e.target.value)}
          className="block w-full min-w-0 max-w-full appearance-none rounded-2xl border border-paper/15 bg-canvas px-4 py-3 text-base text-paper outline-none focus:border-accent"
        />
      </div>

      {uploading && (
        <div className="space-y-1.5">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-paper/10">
            <div
              className="h-full rounded-full bg-accent transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-right text-xs text-paper/65">Subiendo… {progress}%</p>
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
        disabled={!file || uploading}
        className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-paper shadow-lg transition hover:bg-accent-dark disabled:opacity-45"
      >
        <Upload className="h-5 w-5" />
        {uploading ? "Enviando al marco…" : "Enviar al marco"}
      </button>
    </form>
  );
}
