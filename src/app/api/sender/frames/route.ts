import { NextResponse } from "next/server";
import { z } from "zod";
import type { HomeRole } from "@/db/repository";
import { getSessionSecret, resolveSenderAuth } from "@/lib/auth";
import { encryptJsonSecret } from "@/lib/crypto";
import { resolveR2ForFrame } from "@/lib/r2";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const r2ConfigSchema = z.object({
  accountId: z.string().trim().min(4).max(100),
  bucketName: z.string().trim().min(2).max(100),
  accessKeyId: z.string().trim().min(4).max(150),
  secretAccessKey: z.string().trim().min(4).max(200),
});

const createFrameSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(40),
  recipientLabel: z.string().trim().min(1).max(40).optional(),
  r2Config: r2ConfigSchema.nullable().optional(),
});

function resolveEffectivePairCode(pairCode: string, isDefault: boolean): string {
  if (isDefault && pairCode === "default") {
    return process.env.FRAME_PAIR_SECRET ?? "";
  }
  return pairCode;
}

export async function GET(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const secret = getSessionSecret();
  const listWithRoles: Array<{
    frame: Awaited<ReturnType<typeof repo.listFrames>>[number];
    role: HomeRole;
  }> = auth.userId
    ? (await repo.listFramesForUser(auth.userId)).map(({ role, ...frame }) => ({ frame, role }))
    : (await repo.listFrames()).map((frame) => ({ frame, role: "owner" as const }));

  const enriched = await Promise.all(
    listWithRoles.map(async ({ frame: f, role }) => {
      const [settings, members] = await Promise.all([
        repo.getSettings(f.id),
        repo.listFrameMembers(f.id),
      ]);
      const r2Info = resolveR2ForFrame(f, r2, secret);
      return {
        id: f.id,
        name: f.name,
        pairCode: role === "owner" ? f.pairCode : "",
        effectivePairCode: role === "owner" ? resolveEffectivePairCode(f.pairCode, f.isDefault) : "",
        inviteCode: role === "owner" ? (f.inviteCode ?? null) : null,
        isDefault: f.isDefault,
        role,
        memberCount: members.length,
        hasCustomR2: r2Info.hasCustomR2,
        storageGroup: r2Info.storageGroup,
        bucketLabel: r2Info.bucketLabel,
        recipientLabel: settings.recipientLabel,
        lastSeenFrameAt: settings.lastSeenFrameAt,
        albumMode: settings.albumMode,
        pinnedMemoryId: settings.pinnedMemoryId,
        createdAt: f.createdAt,
      };
    })
  );

  return NextResponse.json({
    frames: enriched,
    currentUser: auth.user
      ? {
          id: auth.user.id,
          username: auth.user.username,
          displayName: auth.user.displayName,
          isInstanceAdmin: auth.user.isInstanceAdmin,
        }
      : null,
  });
}

export async function POST(request: Request) {
  const { repo, r2, verifyCustomR2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = createFrameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const customR2 = parsed.data.r2Config ?? null;
  if (!auth.isInstanceAdmin && !customR2) {
    return NextResponse.json(
      {
        error:
          "Para crear tu propio hogar debes conectar tu bucket gratuito de Cloudflare R2 (esta instancia solo aloja tus registros).",
      },
      { status: 400 }
    );
  }

  let r2ConfigEnc: string | null = null;
  const secret = getSessionSecret();
  if (customR2) {
    const check = await verifyCustomR2(customR2);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    r2ConfigEnc = encryptJsonSecret(customR2, secret);
  }

  const { frame, settings } = await repo.createFrame({
    name: parsed.data.name,
    recipientLabel: parsed.data.recipientLabel,
    r2ConfigEnc,
    ownerUserId: auth.userId ?? undefined,
    ownerDisplayName: auth.user?.displayName,
  });

  const frameR2 = resolveR2ForFrame(frame, r2, secret);
  await publishSyncBestEffort(frameR2.r2, settings.syncVersion, null, {
    frameId: frame.id,
    reloadNonce: settings.reloadNonce,
  });

  return NextResponse.json(
    {
      frame: {
        id: frame.id,
        name: frame.name,
        pairCode: frame.pairCode,
        effectivePairCode: resolveEffectivePairCode(frame.pairCode, frame.isDefault),
        inviteCode: frame.inviteCode ?? null,
        isDefault: frame.isDefault,
        role: "owner" as const,
        memberCount: auth.userId ? 1 : 0,
        hasCustomR2: frameR2.hasCustomR2,
        storageGroup: frameR2.storageGroup,
        bucketLabel: frameR2.bucketLabel,
        recipientLabel: settings.recipientLabel,
        lastSeenFrameAt: settings.lastSeenFrameAt,
        albumMode: settings.albumMode,
        pinnedMemoryId: settings.pinnedMemoryId,
        createdAt: frame.createdAt,
      },
      settings,
    },
    { status: 201 }
  );
}
