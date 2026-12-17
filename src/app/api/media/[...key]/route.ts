import { NextResponse } from "next/server";
import { getEncryptionSecret, getSessionSecret, resolveFrameAuth } from "@/lib/auth";
import { isAllowedMediaKey, resolveR2ForFrame } from "@/lib/r2";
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

  let targetFrame = await repo.getFrameById(auth.frameId);

  if (auth.role === "frame") {
    const owned = await repo.frameOwnsMediaKey(auth.frameId, fullKey);
    if (!owned) {
      return NextResponse.json({ error: "Acceso denegado a este archivo" }, { status: 403 });
    }
  } else {
    // Sender: resolve owning frame for BYO-R2 transparency and verify membership when user-scoped
    const ownerFrame = await repo.findFrameForMediaKey(fullKey);
    if (ownerFrame) {
      if (auth.userId) {
        const member = await repo.getMembership(ownerFrame.id, auth.userId);
        if (!member) {
          return NextResponse.json({ error: "Acceso denegado a este archivo" }, { status: 403 });
        }
      }
      targetFrame = ownerFrame;
    }
  }

  const targetR2 = resolveR2ForFrame(targetFrame, r2, getEncryptionSecret(), getSessionSecret()).r2;
  const signedUrl = await targetR2.createPresignedReadUrl(fullKey, 900);
  const target = signedUrl.startsWith("/") ? new URL(signedUrl, request.url) : signedUrl;

  return NextResponse.redirect(target, {
    status: 302,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
