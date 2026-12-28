import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  resolveSenderFrameId,
  signChunkedUploadToken,
  signUploadProxyToken,
} from "@/lib/auth";
import {
  MAX_CHUNKED_PROXY_UPLOAD_BYTES,
  MAX_PROXY_UPLOAD_BYTES,
  MAX_THUMB_BYTES,
  PROXY_CHUNK_BYTES,
  resolveR2ForFrame,
  validateUploadRequest,
} from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

const uploadUrlSchema = z.object({
  frameId: z.string().uuid().optional(),
  kind: z.enum(["photo", "video"]),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  includeThumb: z.boolean().default(true),
  thumbSizeBytes: z.number().int().positive().max(MAX_THUMB_BYTES).optional(),
});

export async function POST(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = uploadUrlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos de subida inválidos" }, { status: 400 });
  }

  const check = validateUploadRequest(parsed.data);
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  const sessionSecret = getSessionSecret();
  let targetFrameId: string;
  if (parsed.data.frameId) {
    targetFrameId = parsed.data.frameId;
  } else {
    const resolvedId = await resolveSenderFrameId(request, repo, auth);
    if (resolvedId instanceof NextResponse) return resolvedId;
    targetFrameId = resolvedId;
  }

  const access = await requireFrameAccess(repo, auth, targetFrameId, "member");
  if (access instanceof NextResponse) return access;

  const frame = await repo.getFrameById(targetFrameId);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }
  const targetR2 = resolveR2ForFrame(frame, r2, getEncryptionSecret(), sessionSecret).r2;

  const signed = await targetR2.createPresignedUpload(parsed.data);

  // Route <= 4 MB uploads in 1 request through Vercel's server-side proxy, and 4–36 MB uploads
  // (e.g. 1080p videos) in 3 MB server-assembled chunks so ISP blocks on R2 IPs (LaLiga) never block uploads.
  if (targetR2.putObject) {
    let uploadUrl = signed.uploadUrl;
    let chunkedUpload:
      | { chunkUrl: string; completeUrl: string; chunkSizeBytes: number; chunkCount: number }
      | undefined;

    if (parsed.data.sizeBytes <= MAX_PROXY_UPLOAD_BYTES) {
      const token = await signUploadProxyToken(
        {
          key: signed.key,
          frameId: targetFrameId,
          contentType: parsed.data.mimeType,
          maxBytes: Math.min(MAX_PROXY_UPLOAD_BYTES, parsed.data.sizeBytes + 1024),
        },
        sessionSecret
      );
      uploadUrl = `/api/sender/upload-proxy?token=${encodeURIComponent(token)}`;
    } else if (
      targetR2.getObjectBuffer &&
      parsed.data.sizeBytes <= MAX_CHUNKED_PROXY_UPLOAD_BYTES
    ) {
      const chunkCount = Math.ceil(parsed.data.sizeBytes / PROXY_CHUNK_BYTES);
      const chunkToken = await signChunkedUploadToken(
        {
          uploadId: crypto.randomUUID(),
          key: signed.key,
          frameId: targetFrameId,
          contentType: parsed.data.mimeType,
          totalBytes: parsed.data.sizeBytes,
          chunkSizeBytes: PROXY_CHUNK_BYTES,
          chunkCount,
        },
        sessionSecret
      );
      const encoded = encodeURIComponent(chunkToken);
      chunkedUpload = {
        chunkUrl: `/api/sender/upload-chunk?token=${encoded}`,
        completeUrl: `/api/sender/upload-complete?token=${encoded}`,
        chunkSizeBytes: PROXY_CHUNK_BYTES,
        chunkCount,
      };
    }

    let thumbUploadUrl = signed.thumbUploadUrl;
    if (signed.thumbUploadUrl && signed.thumbKey) {
      const thumbMax = Math.min(
        MAX_THUMB_BYTES,
        parsed.data.thumbSizeBytes ? parsed.data.thumbSizeBytes + 1024 : MAX_THUMB_BYTES
      );
      const thumbToken = await signUploadProxyToken(
        {
          key: signed.thumbKey,
          frameId: targetFrameId,
          contentType: "image/jpeg",
          maxBytes: thumbMax,
        },
        sessionSecret
      );
      thumbUploadUrl = `/api/sender/upload-proxy?token=${encodeURIComponent(thumbToken)}`;
    }

    return NextResponse.json({
      ...signed,
      uploadUrl,
      ...(chunkedUpload ? { chunkedUpload } : {}),
      ...(thumbUploadUrl ? { thumbUploadUrl } : {}),
    });
  }

  return NextResponse.json(signed);
}
