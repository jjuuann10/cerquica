import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender, resolveSenderFrameId } from "@/lib/auth";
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
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const frameIdOrError = await resolveSenderFrameId(request, repo);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const [settings, frame] = await Promise.all([
    repo.getSettings(frameIdOrError),
    repo.getFrameById(frameIdOrError),
  ]);
  const pairCode =
    frame && !(frame.isDefault && frame.pairCode === "default")
      ? frame.pairCode
      : (process.env.FRAME_PAIR_SECRET ?? "");

  return NextResponse.json({
    settings,
    pairCodeConfigured: Boolean(pairCode),
    pairCode,
  });
}

export async function PATCH(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo, r2, geocode } = getRuntime();
  const frameIdOrError = await resolveSenderFrameId(request, repo);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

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
  await publishSyncBestEffort(r2, settings.syncVersion, null, {
    frameId: frameIdOrError,
    reloadNonce: settings.reloadNonce,
  });
  return NextResponse.json({ settings });
}
