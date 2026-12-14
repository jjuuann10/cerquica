import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { validateUploadRequest } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

const uploadUrlSchema = z.object({
  kind: z.enum(["photo", "video"]),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  includeThumb: z.boolean().default(true),
});

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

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

  const { r2 } = getRuntime();
  const signed = await r2.createPresignedUpload(parsed.data);
  return NextResponse.json(signed);
}
