import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  resolveSenderFrameId,
} from "@/lib/auth";
import { resolveR2ForFrame } from "@/lib/r2";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const patchSettingsSchema = z.object({
  senderName: z.string().trim().min(1).max(40).optional(),
  recipientLabel: z.string().trim().min(1).max(40).optional(),
  familyMembers: z.array(z.string().trim().min(1).max(30)).max(12).optional(),
  setupCompleted: z.boolean().optional(),
  albumMode: z.enum(["slideshow", "pinned"]).optional(),
  pinnedMemoryId: z.string().uuid().nullable().optional(),
  slideshowIntervalSec: z.number().int().min(8).max(600).optional(),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  erasmusCity: z.string().trim().min(1).max(60).optional(),
  erasmusLat: z.number().min(-90).max(90).nullable().optional(),
  erasmusLon: z.number().min(-180).max(180).nullable().optional(),
  homeCity: z.string().trim().max(60).nullable().optional(),
  homeLat: z.number().min(-90).max(90).nullable().optional(),
  homeLon: z.number().min(-180).max(180).nullable().optional(),
  nightStart: z.string().regex(timeRegex).optional(),
  nightEnd: z.string().regex(timeRegex).optional(),
  welcomeLetter: z.string().trim().min(1).max(3000).optional(),
  resetWelcome: z.boolean().optional(),
});

export async function GET(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const frameIdOrError = await resolveSenderFrameId(request, repo, auth);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const access = await requireFrameAccess(repo, auth, frameIdOrError, "member");
  if (access instanceof NextResponse) return access;

  const [settings, frame] = await Promise.all([
    repo.getSettings(frameIdOrError),
    repo.getFrameById(frameIdOrError),
  ]);
  const rawPairCode =
    frame && !(frame.isDefault && frame.pairCode === "default")
      ? frame.pairCode
      : (process.env.FRAME_PAIR_SECRET ?? "");
  const pairCode = access.role === "owner" ? rawPairCode : "";

  return NextResponse.json({
    settings,
    role: access.role,
    pairCodeConfigured: Boolean(pairCode),
    pairCode,
  });
}

export async function PATCH(request: Request) {
  const { repo, r2, geocode } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const frameIdOrError = await resolveSenderFrameId(request, repo, auth);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const access = await requireFrameAccess(repo, auth, frameIdOrError, "owner");
  if (access instanceof NextResponse) return access;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = patchSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Ajustes inválidos" }, { status: 400 });
  }

  const { resetWelcome, ...patch } = parsed.data;
  if (patch.pinnedMemoryId) {
    const pinnedMem = await repo.getMemoryById(patch.pinnedMemoryId);
    if (!pinnedMem || (pinnedMem.frameId && pinnedMem.frameId !== frameIdOrError)) {
      return NextResponse.json({ error: "El recuerdo fijado no pertenece a este marco" }, { status: 400 });
    }
  }
  const updatePatch: Parameters<typeof repo.updateSettings>[0] = { ...patch };

  if (patch.erasmusCity && patch.erasmusLat === undefined && patch.erasmusLon === undefined) {
    try {
      const hits = await geocode(patch.erasmusCity);
      if (hits[0]) {
        updatePatch.erasmusLat = hits[0].lat;
        updatePatch.erasmusLon = hits[0].lon;
      }
    } catch {
      // Keep existing coords if geocoder fails
    }
  }

  if (patch.homeCity && patch.homeLat === undefined && patch.homeLon === undefined) {
    try {
      const hits = await geocode(patch.homeCity);
      if (hits[0]) {
        updatePatch.homeLat = hits[0].lat;
        updatePatch.homeLon = hits[0].lon;
      }
    } catch {
      // Keep existing coords if geocoder fails
    }
  } else if (patch.homeCity === null || patch.homeCity === "") {
    updatePatch.homeCity = null;
    updatePatch.homeLat = null;
    updatePatch.homeLon = null;
  }

  if (resetWelcome) {
    updatePatch.welcomeOpenedAt = null;
  }

  const settings = await repo.updateSettings(updatePatch, { bumpSync: true, frameId: frameIdOrError });
  const frame = await repo.getFrameById(frameIdOrError);
  const frameR2 = resolveR2ForFrame(frame, r2, getEncryptionSecret(), getSessionSecret()).r2;
  await publishSyncBestEffort(frameR2, settings.syncVersion, null, {
    frameId: frameIdOrError,
    reloadNonce: settings.reloadNonce,
  });
  return NextResponse.json({ settings });
}
