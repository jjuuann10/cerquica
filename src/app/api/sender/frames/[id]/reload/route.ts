import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const uuidSchema = z.string().uuid();

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const frame = await repo.getFrameById(id);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  const { syncVersion, reloadNonce } = await repo.triggerRemoteReload(id);
  await publishSyncBestEffort(r2, syncVersion, null, {
    frameId: id,
    reloadNonce,
  });

  return NextResponse.json({ ok: true, syncVersion, reloadNonce });
}
