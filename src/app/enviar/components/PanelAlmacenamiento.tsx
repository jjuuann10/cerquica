"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, Download, Film, HardDrive, Image as ImageIcon, RefreshCw, Trash2 } from "lucide-react";
import type { MemoryRecord } from "@/db/repository";
import { createBackupZipBlob, formatBytes } from "@/lib/export-archive";

interface HeavyMemoryItem {
  id: string;
  frameId: string;
  frameName: string;
  type: "photo" | "video" | "note";
  caption: string | null;
  location: string | null;
  createdAt: string;
  mediaKey: string | null;
  thumbKey: string | null;
  mimeType: string | null;
  durationSec: number | null;
  sizeBytes: number;
}

interface StorageStatsResponse {
  totalBytes: number;
  quotaBytes: number;
  frameBytes: number;
  objectCount: number;
  heavyMemories: HeavyMemoryItem[];
}

interface PanelAlmacenamientoProps {
  activeFrameId: string;
  activeFrameName: string;
  memories: MemoryRecord[];
  frames: Array<{ id: string; name: string }>;
  r2PublicUrl: string;
  onDeleted: (id: string) => void;
}

export function PanelAlmacenamiento({
  activeFrameId,
  activeFrameName,
  memories,
  frames,
  r2PublicUrl,
  onDeleted,
}: PanelAlmacenamientoProps) {
  const [stats, setStats] = useState<StorageStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [includeVideosInZip, setIncludeVideosInZip] = useState(true);
  const [exportAllFrames, setExportAllFrames] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);

  const loadStorageStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetch(`/api/sender/storage?frameId=${encodeURIComponent(activeFrameId)}`);
      if (!res.ok) return;
      const json = (await res.json()) as Partial<StorageStatsResponse>;
      if (typeof json.totalBytes === "number" && typeof json.quotaBytes === "number") {
        setStats({
          totalBytes: json.totalBytes,
          quotaBytes: json.quotaBytes,
          frameBytes: json.frameBytes ?? 0,
          objectCount: json.objectCount ?? 0,
          heavyMemories: Array.isArray(json.heavyMemories) ? json.heavyMemories : [],
        });
      }
    } catch {
      // Silent degradation when offline or mocked
    } finally {
      setLoadingStats(false);
    }
  }, [activeFrameId]);

  useEffect(() => {
    void loadStorageStats();
  }, [loadStorageStats, memories.length]);

  const handleDownloadZip = async () => {
    if (exporting) return;
    setExporting(true);
    setStatusMsg(null);
    setExportProgress("Preparando lista de recuerdos…");

    try {
      let targetMemories = memories;
      if (exportAllFrames && frames.length > 1) {
        const res = await fetch("/api/sender/memories?all=1");
        if (res.ok) {
          const json = (await res.json()) as { memories: MemoryRecord[] };
          targetMemories = json.memories;
        }
      }

      if (targetMemories.length === 0) {
        setStatusMsg("No hay recuerdos que exportar todavía.");
        return;
      }

      const frameNameById = new Map(frames.map((f) => [f.id, f.name]));
      const { blob, includedCount, skippedCount } = await createBackupZipBlob(
        targetMemories,
        async (mediaKey) => {
          const res = await fetch(`${r2PublicUrl}/${mediaKey}`);
          if (!res.ok) return null;
          return new Uint8Array(await res.arrayBuffer());
        },
        {
          includeVideos: includeVideosInZip,
          frameNameById,
          onProgress: (done, total) => {
            setExportProgress(`Empaquetando archivos (${done}/${total})…`);
          },
        }
      );

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `cerquica-respaldo-${dateStr}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      setStatusMsg(
        skippedCount > 0
          ? `Respaldo descargado (${includedCount} archivos incluidos, ${skippedCount} no disponibles).`
          : `Respaldo descargado con ${includedCount} archivos multimedia y recuerdos.json.`
      );
    } catch {
      setStatusMsg("No se pudo generar el archivo ZIP de respaldo.");
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const handleDeleteHeavy = async (item: HeavyMemoryItem) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`¿Borrar "${item.caption || item.location || "este recuerdo"}" para liberar espacio?`)
    ) {
      return;
    }
    setBusyDeleteId(item.id);
    try {
      const res = await fetch(`/api/sender/memories/${item.id}`, { method: "DELETE" });
      if (res.ok) {
        if (item.frameId === activeFrameId) {
          onDeleted(item.id);
        }
        await loadStorageStats();
      }
    } finally {
      setBusyDeleteId(null);
    }
  };

  const quotaBytes = stats?.quotaBytes ?? 10 * 1024 * 1024 * 1024;
  const totalBytes = stats?.totalBytes ?? 0;
  const pct = Math.min(100, Math.max(0, (totalBytes / quotaBytes) * 100));

  return (
    <section className="space-y-4 rounded-3xl border border-paper/10 bg-[#1F1A19] p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-5 w-5 text-gold" />
          <div>
            <h3 className="font-serif text-lg italic text-paper">Respaldo y espacio en R2</h3>
            <p className="text-xs text-paper/55">
              Descarga una copia local o libera vídeos pesados
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadStorageStats()}
          disabled={loadingStats}
          aria-label="Actualizar espacio usado"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-paper/10 text-paper/80 hover:bg-paper/20 disabled:opacity-45"
        >
          <RefreshCw className={`h-4 w-4 ${loadingStats ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Quota bar */}
      <div className="space-y-1.5 rounded-2xl border border-paper/10 bg-canvas p-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-paper/85">
            Total R2: {formatBytes(totalBytes)} / 10 GB
          </span>
          <span className="text-paper/55">{pct.toFixed(1)}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-paper/10">
          <div
            className={`h-full rounded-full transition-all ${
              pct > 85 ? "bg-accent" : "bg-gold"
            }`}
            style={{ width: `${Math.max(pct, totalBytes > 0 ? 2 : 0)}%` }}
          />
        </div>
        {stats && frames.length > 1 && (
          <p className="text-[11px] text-paper/50">
            Este marco ({activeFrameName}): {formatBytes(stats.frameBytes)}
          </p>
        )}
      </div>

      {/* ZIP Export controls */}
      <div className="space-y-2.5 rounded-2xl border border-paper/10 bg-canvas p-3.5">
        <div className="flex flex-wrap gap-3 text-xs text-paper/80">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={includeVideosInZip}
              onChange={(e) => setIncludeVideosInZip(e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
            Incluir vídeos en el .zip
          </label>
          {frames.length > 1 && (
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={exportAllFrames}
                onChange={(e) => setExportAllFrames(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              Incluir todos los marcos
            </label>
          )}
        </div>

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleDownloadZip()}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-paper/12 px-4 text-sm font-medium text-paper transition hover:bg-paper/20 disabled:opacity-50"
        >
          <Archive className="h-4 w-4 text-gold" />
          {exporting ? (exportProgress ?? "Generando respaldo…") : "Descargar respaldo (.zip)"}
        </button>

        {statusMsg && <p className="text-xs text-emerald-300">{statusMsg}</p>}
      </div>

      {/* Heaviest files list */}
      {stats && stats.heavyMemories.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-paper/70">
            Archivos más pesados ({stats.heavyMemories.length})
          </p>
          <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {stats.heavyMemories.slice(0, 8).map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-paper/10 bg-canvas px-3 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-paper/10 text-accent">
                    {item.type === "video" ? <Film className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-paper/90">
                      {item.caption || item.location || (item.type === "video" ? "Vídeo" : "Foto")}
                    </p>
                    <p className="truncate text-[11px] text-paper/55">
                      {item.sizeBytes > 0 ? formatBytes(item.sizeBytes) : "Tamaño desconocido"}
                      {frames.length > 1 ? ` · ${item.frameName}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {item.mediaKey && (
                    <a
                      href={`${r2PublicUrl}/${item.mediaKey}`}
                      download
                      aria-label="Descargar archivo"
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-paper/10 text-paper/85 hover:bg-paper/20"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyDeleteId === item.id}
                    onClick={() => void handleDeleteHeavy(item)}
                    aria-label="Eliminar archivo para liberar espacio"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-paper/10 text-rose-300 hover:bg-rose-500/20 disabled:opacity-45"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
