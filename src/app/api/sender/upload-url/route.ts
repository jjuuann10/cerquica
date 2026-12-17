import { NextResponse } from "next/server";
import { z } from "zod";
import { getEncryptionSecret, getSessionSecret, requireFrameAccess, resolveSenderAuth } from "@/lib/auth";
import { MAX_THUMB_BYTES, resolveR2ForFrame, validateUploadRequest } from "@/lib/r2";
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

  let targetR2 = r2;
  if (parsed.data.frameId) {
    const access = await requireFrameAccess(repo, auth, parsed.data.frameId, "member");
    if (access instanceof NextResponse) return access;
    const frame = await repo.getFrameById(parsed.data.frameId);
    if (!frame) {
      return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
    }
    targetR2 = resolveR2ForFrame(frame, r2, getEncryptionSecret(), getSessionSecret()).r2;
  }

  const signed = await targetR2.createPresignedUpload(parsed.data);
  return NextResponse.json(signed);
}
