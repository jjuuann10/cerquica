export const CLIENT_MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const CLIENT_MAX_PHOTO_BYTES = 25 * 1024 * 1024;
export const VIDEO_TARGET_LONG_EDGE = 1920;
export const VIDEO_TARGET_SHORT_EDGE = 1080;
export const VIDEO_SKIP_TRANSCODE_MAX_BYTES = 15 * 1024 * 1024;
const VIDEO_TARGET_BITRATE_1080P_BPS = 4_000_000;

const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export function computeTargetVideoBitrate(durationSec: number | null | undefined): number {
  const safeDuration =
    typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 15;
  // Crisp 1080p (~4 Mbps) while keeping long clips within the 36 MB chunked proxy cap
  const maxForChunkedCap = Math.floor((34_000_000 * 8) / safeDuration) - 128_000;
  return Math.max(1_800_000, Math.min(VIDEO_TARGET_BITRATE_1080P_BPS, maxForChunkedCap));
}

function toEvenDim(n: number): number {
  const rounded = Math.max(2, Math.floor(n / 2) * 2);
  return rounded;
}

export function computeEvenVideoDimensions(
  width: number,
  height: number,
  maxLongEdge: number = VIDEO_TARGET_LONG_EDGE,
  maxShortEdge: number = VIDEO_TARGET_SHORT_EDGE
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: maxShortEdge, height: maxLongEdge };
  }
  const isLandscape = width >= height;
  const targetMaxW = isLandscape ? maxLongEdge : maxShortEdge;
  const targetMaxH = isLandscape ? maxShortEdge : maxLongEdge;
  const scale = Math.min(1, targetMaxW / width, targetMaxH / height);
  return {
    width: toEvenDim(width * scale),
    height: toEvenDim(height * scale),
  };
}

export function shouldTranscodeVideo(info: {
  mimeType: string;
  codec: string | null;
  width: number;
  height: number;
  sizeBytes: number;
}): boolean {
  const isMp4 = info.mimeType.toLowerCase() === "video/mp4";
  const isAvc = info.codec === "avc";
  const longEdge = Math.max(info.width, info.height);
  const shortEdge = Math.min(info.width, info.height);
  const within1080p = longEdge <= VIDEO_TARGET_LONG_EDGE && shortEdge <= VIDEO_TARGET_SHORT_EDGE;
  const isCompact = info.sizeBytes <= VIDEO_SKIP_TRANSCODE_MAX_BYTES;
  return !(isMp4 && isAvc && within1080p && isCompact);
}

function renameToMp4(name: string): string {
  const stripped = name.replace(/\.[^.]+$/, "");
  return `${stripped || "video"}.mp4`;
}

export async function transcodeVideoForUniversalPlayback(
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ file: File; mimeType: string; width: number | null; height: number | null; transcoded: boolean }> {
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    return { file, mimeType: file.type || "video/mp4", width: null, height: null, transcoded: false };
  }

  let input: import("mediabunny").Input | null = null;
  try {
    const mb = await import("mediabunny");
    input = new mb.Input({
      source: new mb.BlobSource(file),
      formats: mb.ALL_FORMATS,
    });

    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) {
      return { file, mimeType: file.type || "video/mp4", width: null, height: null, transcoded: false };
    }

    const [srcW, srcH, codec, durationSec] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.getCodec(),
      input.getDurationFromMetadata().catch(() => null),
    ]);

    if (!shouldTranscodeVideo({ mimeType: file.type, codec, width: srcW, height: srcH, sizeBytes: file.size })) {
      return { file, mimeType: "video/mp4", width: srcW || null, height: srcH || null, transcoded: false };
    }

    const targetDims = computeEvenVideoDimensions(srcW, srcH);
    const targetBitrate = computeTargetVideoBitrate(durationSec);
    const target = new mb.BufferTarget();
    const output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    });

    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      showWarnings: false,
      video: {
        codec: "avc",
        width: targetDims.width,
        height: targetDims.height,
        fit: "contain",
        frameRate: 30,
        quality: new mb.Quality({ bitrate: targetBitrate, bitrateMode: "variable" }),
        allowTransformationMetadata: false,
        forceTranscode: true,
      },
      audio: async (audioTrack) => {
        const audioCodec = await audioTrack.getCodec();
        if (audioCodec === "aac") {
          // Copy existing iPhone/MP4 AAC audio directly without needing AudioEncoder (works on Safari 16.4+)
          return {};
        }
        const canEncodeAac = await mb.canEncodeAudio("aac").catch(() => false);
        if (!canEncodeAac) {
          return { discard: true };
        }
        return { codec: "aac", quality: new mb.Quality({ bitrate: 96_000, bitrateMode: "variable" }) };
      },
    });

    if (!conversion.isValid) {
      return { file, mimeType: file.type || "video/mp4", width: srcW || null, height: srcH || null, transcoded: false };
    }

    conversion.onProgress = (progress) => {
      if (onProgress && Number.isFinite(progress)) {
        onProgress(Math.max(0, Math.min(100, Math.round(progress * 100))));
      }
    };

    await conversion.execute();
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      return { file, mimeType: file.type || "video/mp4", width: srcW || null, height: srcH || null, transcoded: false };
    }

    const mp4File = new File([buffer], renameToMp4(file.name), { type: "video/mp4" });
    onProgress?.(100);
    return {
      file: mp4File,
      mimeType: "video/mp4",
      width: targetDims.width,
      height: targetDims.height,
      transcoded: true,
    };
  } catch (err) {
    console.warn("[cerquica] Video transcoding fell back to original file:", err);
    return { file, mimeType: file.type || "video/mp4", width: null, height: null, transcoded: false };
  } finally {
    input?.dispose();
  }
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: maxEdge, height: maxEdge };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export function validateClientMediaFile(
  file: Pick<File, "type" | "size" | "name">
): { ok: true; kind: "photo" | "video" } | { ok: false; error: string } {
  if (file.type.startsWith("image/")) {
    if (file.size > CLIENT_MAX_PHOTO_BYTES) {
      return { ok: false, error: "La imagen original es demasiado grande (máximo 25 MB)." };
    }
    return { ok: true, kind: "photo" };
  }
  if (ALLOWED_VIDEO_MIMES.has(file.type)) {
    if (file.size > CLIENT_MAX_VIDEO_BYTES) {
      return { ok: false, error: "El vídeo supera el límite de 100 MB." };
    }
    return { ok: true, kind: "video" };
  }
  return { ok: false, error: "Formato no compatible. Sube una foto o un vídeo MP4/MOV/WebM." };
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen"));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, quality));
}

export async function preparePhotoForUpload(file: File): Promise<{
  blob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  mimeType: string;
}> {
  const img = await loadImageElement(file);
  const fullDims = computeScaledDimensions(img.naturalWidth, img.naturalHeight, 1920);
  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = fullDims.width;
  fullCanvas.height = fullDims.height;
  const fullCtx = fullCanvas.getContext("2d");
  if (!fullCtx) throw new Error("Canvas no disponible");
  fullCtx.drawImage(img, 0, 0, fullDims.width, fullDims.height);

  let blob = await canvasToBlob(fullCanvas, "image/webp", 0.85);
  let mimeType = "image/webp";
  if (!blob || blob.type !== "image/webp") {
    blob = await canvasToBlob(fullCanvas, "image/jpeg", 0.85);
    mimeType = "image/jpeg";
  }
  if (!blob) throw new Error("No se pudo comprimir la foto");

  const thumbDims = computeScaledDimensions(img.naturalWidth, img.naturalHeight, 480);
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = thumbDims.width;
  thumbCanvas.height = thumbDims.height;
  const thumbCtx = thumbCanvas.getContext("2d");
  if (!thumbCtx) throw new Error("Canvas no disponible");
  thumbCtx.drawImage(img, 0, 0, thumbDims.width, thumbDims.height);
  const thumbBlob = await canvasToBlob(thumbCanvas, "image/jpeg", 0.78);
  if (!thumbBlob) throw new Error("No se pudo generar la miniatura");

  return {
    blob,
    thumbBlob,
    width: fullDims.width,
    height: fullDims.height,
    mimeType,
  };
}

export async function prepareVideoForUpload(
  file: File,
  options?: { onTranscodeProgress?: (pct: number) => void }
): Promise<{
  file: File;
  mimeType: string;
  thumbBlob: Blob | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  transcoded: boolean;
}> {
  const check = validateClientMediaFile(file);
  if (!check.ok) throw new Error(check.error);

  const optimized = await transcodeVideoForUniversalPlayback(file, options?.onTranscodeProgress);
  const workingFile = optimized.file;

  return new Promise((resolve) => {
    const url = URL.createObjectURL(workingFile);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";

    const finish = (
      thumbBlob: Blob | null,
      durationSec: number | null,
      width: number | null,
      height: number | null
    ) => {
      URL.revokeObjectURL(url);
      resolve({
        file: workingFile,
        mimeType: optimized.mimeType,
        thumbBlob,
        durationSec,
        width: width ?? optimized.width,
        height: height ?? optimized.height,
        transcoded: optimized.transcoded,
      });
    };

    const timer = setTimeout(() => finish(null, null, optimized.width, optimized.height), 5000);

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) ? Math.round(video.duration) : null;
      const width = video.videoWidth || optimized.width;
      const height = video.videoHeight || optimized.height;
      video.currentTime = Math.min(0.5, (video.duration || 1) / 4);

      video.onseeked = async () => {
        clearTimeout(timer);
        try {
          if (!width || !height) {
            finish(null, durationSec, width, height);
            return;
          }
          const dims = computeScaledDimensions(width, height, 480);
          const canvas = document.createElement("canvas");
          canvas.width = dims.width;
          canvas.height = dims.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            finish(null, durationSec, width, height);
            return;
          }
          ctx.drawImage(video, 0, 0, dims.width, dims.height);
          const thumbBlob = await canvasToBlob(canvas, "image/jpeg", 0.78);
          finish(thumbBlob, durationSec, width, height);
        } catch {
          finish(null, durationSec, width, height);
        }
      };
    };

    video.onerror = () => {
      clearTimeout(timer);
      finish(null, null, optimized.width, optimized.height);
    };

    video.src = url;
  });
}

export function uploadBlobWithProgress(
  url: string,
  blob: Blob,
  contentType: string,
  onProgress: (pct: number) => void,
  cacheControl?: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const isDirectExternal = /^https?:\/\//i.test(url) && !url.startsWith(typeof window !== "undefined" ? window.location.origin : "");
    let settled = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const clearStall = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const armStallTimer = (ms: number) => {
      clearStall();
      stallTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        xhr.abort();
        reject(
          new Error(
            isDirectExternal
              ? "La subida directa a Cloudflare no responde (posible bloqueo temporal de tu operadora durante LaLiga). Prueba con datos móviles o VPN."
              : "La subida ha tardado demasiado sin respuesta. Revisa tu conexión e inténtalo de nuevo."
          )
        );
      }, ms);
    };

    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", contentType);
    if (cacheControl) {
      xhr.setRequestHeader("Cache-Control", cacheControl);
    }
    armStallTimer(isDirectExternal ? 15_000 : 30_000);

    xhr.upload.onprogress = (evt) => {
      armStallTimer(30_000);
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      clearStall();
      if (settled) return;
      settled = true;
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Error subiendo archivo (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => {
      clearStall();
      if (settled) return;
      settled = true;
      reject(new Error("Error de red al subir el archivo"));
    };
    xhr.send(blob);
  });
}

export interface ChunkedUploadPlan {
  chunkUrl: string;
  completeUrl: string;
  chunkSizeBytes: number;
  chunkCount: number;
}

export async function uploadBlobChunkedWithProgress(
  plan: ChunkedUploadPlan,
  blob: Blob,
  onProgress: (pct: number) => void
): Promise<void> {
  const totalBytes = blob.size;
  let uploadedBytes = 0;

  for (let i = 0; i < plan.chunkCount; i++) {
    const start = i * plan.chunkSizeBytes;
    const end = Math.min(totalBytes, start + plan.chunkSizeBytes);
    const chunk = blob.slice(start, end);
    const chunkLen = chunk.size;
    const sep = plan.chunkUrl.includes("?") ? "&" : "?";

    await uploadBlobWithProgress(
      `${plan.chunkUrl}${sep}index=${i}`,
      chunk,
      "application/octet-stream",
      (chunkPct) => {
        const approxLoaded = uploadedBytes + (chunkPct / 100) * chunkLen;
        onProgress(Math.min(95, Math.round((approxLoaded / Math.max(1, totalBytes)) * 95)));
      }
    );
    uploadedBytes += chunkLen;
  }

  const completeRes = await fetch(plan.completeUrl, { method: "POST" });
  if (!completeRes.ok) {
    const errData = (await completeRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error ?? `Error ensamblando el archivo (HTTP ${completeRes.status})`);
  }
  onProgress(100);
}
