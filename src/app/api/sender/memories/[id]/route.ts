import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const updateMemorySchema = z.object({
  caption: z.string().trim().max(600).nullable().optional(),
  location: z.string().trim().max(60).nullable().optional(),
  locationLat: z.number().min(-90).max(90).nullable().optional(),
  locationLon: z.number().min(-180).max(180).nullable().optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = updateMemorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const res = await repo.updateMemory(id, parsed.data);
  if (!res.memory) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  if (res.syncVersion !== undefined) {
    await publishSyncBestEffort(r2, res.syncVersion, res.memory.id);
  }
  return NextResponse.json({ memory: res.memory });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  const { repo, r2 } = getRuntime();

  const existing = await repo.getMemoryById(id);
  if (!existing) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  const keys = [existing.mediaKey, existing.thumbKey].filter((k): k is string => Boolean(k));
  if (keys.length > 0) {
    try {
      await r2.deleteKeys(keys);
    } catch (err) {
      console.warn("[cerquica] R2 deleteKeys threw unexpectedly:", err);
    }
  }

  const { deleted, syncVersion } = await repo.deleteMemory(id);
  if (!deleted) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  if (syncVersion !== undefined) {
    await publishSyncBestEffort(r2, syncVersion, null);
  }
  return NextResponse.json({ ok: true });
}
