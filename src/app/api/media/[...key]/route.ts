import { NextResponse } from "next/server";
import { getEncryptionSecret, getSessionSecret, resolveFrameAuth } from "@/lib/auth";
import { isLocalDemoEnabled } from "@/lib/dev-demo";
import {
  clampMediaRange,
  isAllowedMediaKey,
  R2RangeNotSatisfiableError,
  resolveR2ForFrame,
} from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

const PRIVATE_MEDIA_CACHE_CONTROL = "private, max-age=31536000, immutable";
const SAFE_MEDIA_CONTENT_TYPES = new Set([
  "image/webp",
  "image/jpeg",
  "image/png",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

function isAppleSafariUserAgent(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return (
    ua.includes("safari") &&
    !ua.includes("android") &&
    !ua.includes("chrome") &&
    !ua.includes("crios") &&
    !ua.includes("chromium") &&
    !ua.includes("edg") &&
    !ua.includes("firefox") &&
    !ua.includes("fxios")
  );
}

function resolveMediaContentType(storedType: string, userAgent: string | null, allowSvg: boolean): string {
  const normalized = storedType.toLowerCase().split(";")[0]?.trim() ?? "";
  // Android Chrome / WebView rejects `video/quicktime` under `nosniff`, even when FFmpeg can demux
  // H.264/HEVC inside a `.mov` container as `video/mp4`. Keep `video/quicktime` for native Safari.
  if (normalized === "video/quicktime" && !isAppleSafariUserAgent(userAgent)) {
    return "video/mp4";
  }
  if (SAFE_MEDIA_CONTENT_TYPES.has(normalized)) {
    return normalized;
  }
  if (allowSvg && normalized === "image/svg+xml") {
    return "image/svg+xml";
  }
  return "application/octet-stream";
}

export async function GET(request: Request, context: { params: Promise<{ key: string[] }> }) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const allowSvg = isLocalDemoEnabled();
  const { key } = await context.params;
  const fullKey = key.join("/");
  if (!isAllowedMediaKey(fullKey, { allowSvg })) {
    return NextResponse.json({ error: "Clave de archivo inválida" }, { status: 400 });
  }

  let targetFrame = await repo.getFrameById(auth.frameId);

  if (auth.role === "frame") {
    const owned = await repo.frameOwnsMediaKey(auth.frameId, fullKey);
    if (!owned) {
      return NextResponse.json({ error: "Acceso denegado a este archivo" }, { status: 403 });
    }
  } else {
    // Sender: resolve owning frames for BYO-R2 transparency and enforce membership when user-scoped
    const owningFrames = await repo.findFramesForMediaKey(fullKey);
    if (owningFrames.length > 0) {
      if (auth.userId) {
        let matchedFrame = null;
        for (const candidate of owningFrames) {
          const member = await repo.getMembership(candidate.id, auth.userId);
          if (member) {
            matchedFrame = candidate;
            break;
          }
        }
        if (!matchedFrame) {
          return NextResponse.json({ error: "Acceso denegado a este archivo" }, { status: 403 });
        }
        targetFrame = matchedFrame;
      } else {
        targetFrame = owningFrames[0];
      }
    } else if (auth.userId) {
      return NextResponse.json({ error: "Acceso denegado a este archivo" }, { status: 403 });
    }
  }

  const targetR2 = resolveR2ForFrame(targetFrame, r2, getEncryptionSecret(), getSessionSecret()).r2;

  if (targetR2.getObject) {
    const range = clampMediaRange(request.headers.get("range"));
    try {
      const obj = await targetR2.getObject(fullKey, range ? { range } : undefined);
      if (!obj) {
        return NextResponse.json({ error: "Archivo no encontrado" }, { status: 404 });
      }
      const contentType = resolveMediaContentType(obj.contentType, request.headers.get("user-agent"), allowSvg);
      const headers = new Headers({
        "Content-Type": contentType,
        "Cache-Control": PRIVATE_MEDIA_CACHE_CONTROL,
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        Vary: "Cookie, User-Agent",
      });
      if (obj.contentLength !== undefined) {
        headers.set("Content-Length", String(obj.contentLength));
      }
      if (obj.contentRange) {
        headers.set("Content-Range", obj.contentRange);
      }
      if (obj.etag) {
        headers.set("ETag", obj.etag);
      }
      return new NextResponse(obj.body, {
        status: obj.status,
        headers,
      });
    } catch (err) {
      if (err instanceof R2RangeNotSatisfiableError) {
        return new NextResponse(null, { status: 416 });
      }
      console.warn(`[cerquica] Failed to proxy R2 media ${fullKey}:`, err);
      return NextResponse.json({ error: "No se pudo leer el archivo desde almacenamiento" }, { status: 502 });
    }
  }

  const signedUrl = await targetR2.createPresignedReadUrl(fullKey, 900);
  const target = signedUrl.startsWith("/") ? new URL(signedUrl, request.url) : signedUrl;

  return NextResponse.redirect(target, {
    status: 302,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
