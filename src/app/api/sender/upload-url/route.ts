import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  signUploadProxyToken,
} from "@/lib/auth";
import { MAX_PROXY_UPLOAD_BYTES, MAX_THUMB_BYTES, resolveR2ForFrame, validateUploadRequest } from "@/lib/r2";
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
  let targetR2 = r2;
  if (parsed.data.frameId) {
    const access = await requireFrameAccess(repo, auth, parsed.data.frameId, "member");
    if (access instanceof NextResponse) return access;
    const frame = await repo.getFrameById(parsed.data.frameId);
    if (!frame) {
      return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
    }
    targetR2 = resolveR2ForFrame(frame, r2, getEncryptionSecret(), sessionSecret).r2;
  }

  const signed = await targetR2.createPresignedUpload(parsed.data);

  // Route <= 4 MB uploads (all photos, thumbnails, and short videos) through Vercel's server-side proxy
  // so Spanish ISP blocks on Cloudflare R2 IPs (LaLiga) never stall uploads at 15%.
  if (targetR2.putObject) {
    let uploadUrl = signed.uploadUrl;
    if (parsed.data.sizeBytes <= MAX_PROXY_UPLOAD_BYTES) {
      const token = await signUploadProxyToken(
        {
          key: signed.key,
          ...(parsed.data.frameId ? { frameId: parsed.data.frameId } : {}),
          contentType: parsed.data.mimeType,
          maxBytes: Math.min(MAX_PROXY_UPLOAD_BYTES, parsed.data.sizeBytes + 1024),
        },
        sessionSecret
      );
      uploadUrl = `/api/sender/upload-proxy?token=${encodeURIComponent(token)}`;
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
          ...(parsed.data.frameId ? { frameId: parsed.data.frameId } : {}),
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
      ...(thumbUploadUrl ? { thumbUploadUrl } : {}),
    });
  }

  return NextResponse.json(signed);
}
