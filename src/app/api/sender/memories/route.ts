import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender, resolveSenderFrameId } from "@/lib/auth";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const createMemorySchema = z
  .object({
    frameId: z.string().uuid().optional(),
    frameIds: z.array(z.string().uuid()).min(1).max(20).optional(),
    type: z.enum(["photo", "video", "note"]),
    caption: z.string().trim().max(600).nullable().optional(),
    location: z.string().trim().max(60).nullable().optional(),
    locationLat: z.number().min(-90).max(90).nullable().optional(),
    locationLon: z.number().min(-180).max(180).nullable().optional(),
    mediaKey: z.string().min(1).max(200).nullable().optional(),
    thumbKey: z.string().min(1).max(200).nullable().optional(),
    mimeType: z.string().max(100).nullable().optional(),
    width: z.number().int().positive().nullable().optional(),
    height: z.number().int().positive().nullable().optional(),
    durationSec: z.number().int().nonnegative().nullable().optional(),
    sizeBytes: z.number().int().nonnegative().nullable().optional(),
    forMorning: z.boolean().optional(),
    createdAt: z
      .string()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Fecha inválida")
      .optional(),
  })
  .refine(
    (d) => (d.type === "note" ? !d.mediaKey && Boolean(d.caption?.trim()) : Boolean(d.mediaKey)),
    { message: "Faltan datos requeridos para este tipo de recuerdo" }
  )
  .refine(
    (d) => (d.type === "note" ? true : (d.caption?.length ?? 0) <= 280),
    { message: "El pie de foto/vídeo no puede superar 280 caracteres" }
  );

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const url = new URL(request.url);
  if (url.searchParams.get("all") === "1") {
    const memories = await repo.listAllMemories();
    return NextResponse.json({ memories });
  }

  const frameIdOrError = await resolveSenderFrameId(request, repo);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const memories = await repo.listMemories(frameIdOrError);
  return NextResponse.json({ memories });
}

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = createMemorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const { repo, r2, geocode } = getRuntime();

  let targetFrameIds: string[];
  if (parsed.data.frameIds && parsed.data.frameIds.length > 0) {
    targetFrameIds = Array.from(new Set(parsed.data.frameIds));
  } else if (parsed.data.frameId) {
    targetFrameIds = [parsed.data.frameId];
  } else {
    const urlFrameId = await resolveSenderFrameId(request, repo);
    if (urlFrameId instanceof NextResponse) return urlFrameId;
    targetFrameIds = [urlFrameId];
  }

  // Verify every target frame exists
  const resolvedFrames = await Promise.all(targetFrameIds.map((id) => repo.getFrameById(id)));
  if (resolvedFrames.some((f) => !f)) {
    return NextResponse.json({ error: "Uno de los marcos de destino no existe" }, { status: 404 });
  }

  let locationLat = parsed.data.locationLat ?? null;
  let locationLon = parsed.data.locationLon ?? null;

  if (parsed.data.location && (locationLat === null || locationLon === null)) {
    try {
      const hits = await geocode(parsed.data.location);
      if (hits[0]) {
        locationLat = hits[0].lat;
        locationLon = hits[0].lon;
      }
    } catch {
      // Best-effort geocoding — never block memory creation
    }
  }

  const { memories, syncVersions } = await repo.createMemoriesForFrames(targetFrameIds, {
    type: parsed.data.type,
    caption: parsed.data.caption || null,
    location: parsed.data.location || null,
    locationLat,
    locationLon,
    mediaKey: parsed.data.type === "note" ? null : (parsed.data.mediaKey ?? null),
    thumbKey: parsed.data.type === "note" ? null : (parsed.data.thumbKey ?? null),
    mimeType: parsed.data.mimeType ?? null,
    width: parsed.data.width ?? null,
    height: parsed.data.height ?? null,
    durationSec: parsed.data.durationSec ?? null,
    sizeBytes: parsed.data.sizeBytes ?? null,
    forMorning: parsed.data.forMorning ?? false,
    ...(parsed.data.createdAt ? { createdAt: new Date(parsed.data.createdAt).toISOString() } : {}),
  });

  await Promise.all(
    syncVersions.map((sv, idx) =>
      publishSyncBestEffort(r2, sv.syncVersion, memories[idx]?.id ?? null, { frameId: sv.frameId })
    )
  );

  return NextResponse.json(
    {
      memory: memories[0],
      memories,
      syncVersion: syncVersions[0].syncVersion,
      syncVersions,
    },
    { status: 201 }
  );
}
