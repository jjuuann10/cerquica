import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const uuidSchema = z.string().uuid();

const updateMemorySchema = z
  .object({
    caption: z.string().trim().max(600).nullable().optional(),
    location: z.string().trim().max(60).nullable().optional(),
    locationLat: z.number().min(-90).max(90).nullable().optional(),
    locationLon: z.number().min(-180).max(180).nullable().optional(),
    createdAt: z
      .string()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Fecha inválida")
      .optional(),
  })
  .refine(
    (d) =>
      d.caption !== undefined ||
      d.location !== undefined ||
      d.locationLat !== undefined ||
      d.locationLon !== undefined ||
      d.createdAt !== undefined,
    { message: "Debe enviarse al menos un campo para actualizar" }
  );

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de recuerdo inválido" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = updateMemorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const { repo, r2, geocode } = getRuntime();
  const existing = await repo.getMemoryById(id);
  if (!existing) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  if (existing.type !== "note" && parsed.data.caption && parsed.data.caption.length > 280) {
    return NextResponse.json({ error: "El pie de foto/vídeo no puede superar 280 caracteres" }, { status: 400 });
  }

  let locationLat = parsed.data.locationLat;
  let locationLon = parsed.data.locationLon;

  if (parsed.data.location === null || parsed.data.location === "") {
    locationLat = null;
    locationLon = null;
  } else if (
    parsed.data.location &&
    (locationLat === undefined || locationLat === null || locationLon === undefined || locationLon === null)
  ) {
    try {
      const hits = await geocode(parsed.data.location);
      if (hits[0]) {
        locationLat = hits[0].lat;
        locationLon = hits[0].lon;
      }
    } catch {
      // Best-effort geocoding — never block memory update
    }
  }

  const patch = {
    ...(parsed.data.caption !== undefined ? { caption: parsed.data.caption || null } : {}),
    ...(parsed.data.location !== undefined ? { location: parsed.data.location || null } : {}),
    ...(locationLat !== undefined ? { locationLat } : {}),
    ...(locationLon !== undefined ? { locationLon } : {}),
    ...(parsed.data.createdAt !== undefined ? { createdAt: new Date(parsed.data.createdAt).toISOString() } : {}),
  };

  const res = await repo.updateMemory(id, patch);
  if (!res.memory) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  if (res.syncVersion !== undefined) {
    await publishSyncBestEffort(r2, res.syncVersion, res.memory.id, { frameId: res.memory.frameId });
  }
  return NextResponse.json({ memory: res.memory });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de recuerdo inválido" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const { deleted, syncVersion } = await repo.deleteMemory(id);
  if (!deleted) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  const candidateKeys = [deleted.mediaKey, deleted.thumbKey].filter((k): k is string => Boolean(k));
  const orphanKeys: string[] = [];
  for (const key of candidateKeys) {
    if ((await repo.countMediaKeyReferences(key)) === 0) {
      orphanKeys.push(key);
    }
  }

  if (orphanKeys.length > 0) {
    try {
      await r2.deleteKeys(orphanKeys);
    } catch (err) {
      console.warn("[cerquica] R2 deleteKeys threw unexpectedly:", err);
    }
  }

  if (syncVersion !== undefined) {
    await publishSyncBestEffort(r2, syncVersion, null, { frameId: deleted.frameId });
  }
  return NextResponse.json({ ok: true });
}
