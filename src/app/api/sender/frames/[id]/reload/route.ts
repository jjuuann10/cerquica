import { NextResponse } from "next/server";
import { z } from "zod";
import { getEncryptionSecret, getSessionSecret, requireFrameAccess, resolveSenderAuth } from "@/lib/auth";
import { resolveR2ForFrame } from "@/lib/r2";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const uuidSchema = z.string().uuid();

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const access = await requireFrameAccess(repo, auth, id, "owner");
  if (access instanceof NextResponse) return access;

  const frame = await repo.getFrameById(id);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  const { syncVersion, reloadNonce } = await repo.triggerRemoteReload(id);
  const frameR2 = resolveR2ForFrame(frame, r2, getEncryptionSecret(), getSessionSecret());
  await publishSyncBestEffort(frameR2.r2, syncVersion, null, {
    frameId: id,
    reloadNonce,
  });

  return NextResponse.json({ ok: true, syncVersion, reloadNonce });
}
