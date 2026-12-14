import { NextResponse } from "next/server";
import { requireFrameOrSender } from "@/lib/auth";
import { isAllowedMediaKey } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request, context: { params: Promise<{ key: string[] }> }) {
  const denied = await requireFrameOrSender(request);
  if (denied) return denied;

  const { key } = await context.params;
  const fullKey = key.join("/");
  if (!isAllowedMediaKey(fullKey)) {
    return NextResponse.json({ error: "Clave de archivo inválida" }, { status: 400 });
  }

  const { r2 } = getRuntime();
  const signedUrl = await r2.createPresignedReadUrl(fullKey, 900);
  const target = signedUrl.startsWith("/") ? new URL(signedUrl, request.url) : signedUrl;

  return NextResponse.redirect(target, {
    status: 302,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
