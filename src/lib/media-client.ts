export const CLIENT_MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const CLIENT_MAX_PHOTO_BYTES = 25 * 1024 * 1024;

const ALLOWED_VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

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

export async function prepareVideoForUpload(file: File): Promise<{
  file: File;
  thumbBlob: Blob | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
}> {
  const check = validateClientMediaFile(file);
  if (!check.ok) throw new Error(check.error);

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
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
      resolve({ file, thumbBlob, durationSec, width, height });
    };

    const timer = setTimeout(() => finish(null, null, null, null), 5000);

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) ? Math.round(video.duration) : null;
      const width = video.videoWidth || null;
      const height = video.videoHeight || null;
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
      finish(null, null, null, null);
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
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", contentType);
    if (cacheControl) {
      xhr.setRequestHeader("Cache-Control", cacheControl);
    }
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Error subiendo archivo (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Error de red al subir el archivo"));
    xhr.send(blob);
  });
}
