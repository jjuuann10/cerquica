import { NextResponse } from "next/server";
import { resolveFrameAuth } from "@/lib/auth";
import { isAllowedMediaKey } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request, context: { params: Promise<{ key: string[] }> }) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const { key } = await context.params;
  const fullKey = key.join("/");
  if (!isAllowedMediaKey(fullKey)) {
    return NextResponse.json({ error: "Clave de archivo inválida" }, { status: 400 });
  }

  if (auth.role === "frame") {
    const owned = await repo.frameOwnsMediaKey(auth.frameId, fullKey);
    if (!owned) {
      return NextResponse.json({ error: "Acceso denegado a este archivo" }, { status: 403 });
    }
  }

  const signedUrl = await r2.createPresignedReadUrl(fullKey, 900);
  const target = signedUrl.startsWith("/") ? new URL(signedUrl, request.url) : signedUrl;

  return NextResponse.redirect(target, {
    status: 302,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
