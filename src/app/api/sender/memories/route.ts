import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  resolveSenderFrameId,
} from "@/lib/auth";
import { isLocalDemoEnabled } from "@/lib/dev-demo";
import { isAllowedMediaKey, resolveR2ForFrame } from "@/lib/r2";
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
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  if (url.searchParams.get("all") === "1") {
    if (auth.userId) {
      const userFrames = await repo.listFramesForUser(auth.userId);
      const allowedIds = new Set(userFrames.filter((f) => f.role === "owner").map((f) => f.id));
      const all = await repo.listAllMemories();
      return NextResponse.json({
        memories: all.filter((m) => allowedIds.has(m.frameId ?? DEFAULT_FRAME_ID)),
      });
    }
    const memories = await repo.listAllMemories();
    return NextResponse.json({ memories });
  }

  const frameIdOrError = await resolveSenderFrameId(request, repo, auth);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const access = await requireFrameAccess(repo, auth, frameIdOrError, "member");
  if (access instanceof NextResponse) return access;

  const memories = await repo.listMemories(frameIdOrError);
  return NextResponse.json({ memories });
}

export async function POST(request: Request) {
  const { repo, r2, geocode } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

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

  const allowSvg = isLocalDemoEnabled();
  if (parsed.data.type !== "note") {
    if (!parsed.data.mediaKey || !isAllowedMediaKey(parsed.data.mediaKey, { allowSvg })) {
      return NextResponse.json({ error: "Clave de archivo multimedia inválida" }, { status: 400 });
    }
    if (parsed.data.thumbKey && !isAllowedMediaKey(parsed.data.thumbKey, { allowSvg })) {
      return NextResponse.json({ error: "Clave de miniatura inválida" }, { status: 400 });
    }
  }

  let targetFrameIds: string[];
  if (parsed.data.frameIds && parsed.data.frameIds.length > 0) {
    targetFrameIds = Array.from(new Set(parsed.data.frameIds));
  } else if (parsed.data.frameId) {
    targetFrameIds = [parsed.data.frameId];
  } else {
    const urlFrameId = await resolveSenderFrameId(request, repo, auth);
    if (urlFrameId instanceof NextResponse) return urlFrameId;
    targetFrameIds = [urlFrameId];
  }

  // Verify every target frame exists AND caller is a member
  const resolvedFrames = await Promise.all(targetFrameIds.map((id) => repo.getFrameById(id)));
  if (resolvedFrames.some((f) => !f)) {
    return NextResponse.json({ error: "Uno de los marcos de destino no existe" }, { status: 404 });
  }
  for (const frameId of targetFrameIds) {
    const access = await requireFrameAccess(repo, auth, frameId, "member");
    if (access instanceof NextResponse) return access;
  }

  // Prevent cross-tenant media hijacking: if a mediaKey/thumbKey already belongs to other frame(s),
  // the caller must be a member of at least one of those owning frames.
  if (parsed.data.type !== "note" && auth.userId) {
    const keysToCheck = [parsed.data.mediaKey, parsed.data.thumbKey].filter((k): k is string => Boolean(k));
    for (const key of keysToCheck) {
      const owningFrames = await repo.findFramesForMediaKey(key);
      if (owningFrames.length > 0) {
        let canReuse = false;
        for (const ownerFrame of owningFrames) {
          if (await repo.getMembership(ownerFrame.id, auth.userId)) {
            canReuse = true;
            break;
          }
        }
        if (!canReuse) {
          return NextResponse.json({ error: "No tienes acceso al archivo multimedia especificado" }, { status: 403 });
        }
      }
    }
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
    authorUserId: auth.userId,
    authorName: auth.user?.displayName ?? null,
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

  const encSecret = getEncryptionSecret();
  const fallbackSecret = getSessionSecret();
  await Promise.all(
    syncVersions.map((sv, idx) => {
      const frame = resolvedFrames[idx];
      const frameR2 = resolveR2ForFrame(frame, r2, encSecret, fallbackSecret).r2;
      return publishSyncBestEffort(frameR2, sv.syncVersion, memories[idx]?.id ?? null, { frameId: sv.frameId });
    })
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
