import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository, type CerquicaRepository } from "@/db/repository";
import { notifyMissYou } from "@/lib/notifications";
import type { R2Service } from "@/lib/r2";
import { resetAllRateLimits } from "@/lib/rate-limit";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { POST as bootstrapPost } from "../auth/bootstrap/route";
import { GET as bootstrapStatusGet } from "../auth/bootstrap-status/route";
import { POST as loginPost } from "../auth/login/route";
import { GET as meGet } from "../auth/me/route";
import { POST as acceptInvitePost } from "../invites/[code]/accept/route";
import { GET as getInviteGet } from "../invites/[code]/route";
import { GET as getFrames, POST as postFrame } from "./frames/route";
import { GET as getMembers, POST as postMembersAction } from "./frames/[id]/members/route";
import { DELETE as removeMember } from "./frames/[id]/members/[userId]/route";
import { POST as postFrameReload } from "./frames/[id]/reload/route";
import { DELETE as deleteFrame, PATCH as patchFrame } from "./frames/[id]/route";
import { POST as postTestR2 } from "./frames/test-r2/route";
import { POST as postMemory } from "./memories/route";
import { DELETE as deleteMemory, PATCH as patchMemory } from "./memories/[id]/route";
import { POST as postPush } from "./push/route";
import { PATCH as patchSettings } from "./settings/route";
import { GET as getStorage } from "./storage/route";

const SECRET = "s".repeat(48);
const ORIG_ENV = { ...process.env };

let repo: CerquicaRepository;
let verifyCustomR2Mock: ReturnType<typeof vi.fn>;

function extractCookie(res: Response, name = "cerquica_sender"): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = new RegExp(`${name}=([^;]+)`).exec(raw);
  if (!match) throw new Error(`Missing cookie ${name} in response`);
  return `${name}=${match[1]}`;
}

beforeEach(() => {
  resetAllRateLimits();
  process.env.DATABASE_URL = "postgres://u:p@h/db";
  process.env.SESSION_SECRET = SECRET;
  process.env.SENDER_PASSWORD = "founder-secret-pass";
  process.env.FRAME_PAIR_SECRET = "PAIR-HOME-1";
  process.env.R2_ACCOUNT_ID = "instance-acc";
  process.env.R2_ACCESS_KEY_ID = "instance-key";
  process.env.R2_SECRET_ACCESS_KEY = "instance-secret";
  process.env.R2_BUCKET_NAME = "instance-bucket";
  process.env.R2_PUBLIC_URL = "https://cdn.example.com";
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL = "https://cdn.example.com";

  repo = createInMemoryRepository();
  verifyCustomR2Mock = vi.fn(async () => ({ ok: true as const }));
  const r2: R2Service = {
    createPresignedUpload: vi.fn(async (input) => ({
      uploadUrl: "https://r2.example/put",
      key: `media/test.${input.kind === "photo" ? "webp" : "mp4"}`,
      cacheControl: "public, max-age=31536000, immutable",
    })),
    createPresignedReadUrl: vi.fn(async (key: string) => `https://r2.example/${key}`),
    readSyncVersion: vi.fn(async () => null),
    publishSyncVersion: vi.fn(async () => {}),
    deleteKeys: vi.fn(async () => {}),
  };
  setRuntimeForTests({
    repo,
    r2,
    verifyCustomR2: verifyCustomR2Mock,
    geocode: vi.fn(async (q: string) => [{ name: q, label: q, lat: 40.4, lon: -3.7 }]),
  });
});

afterEach(() => {
  resetRuntimeForTests();
  process.env = { ...ORIG_ENV };
});

describe("lightweight accounts, shared Homes (N:M), invites, RBAC, BYO-R2 & per-Home push", () => {
  it("bootstraps instanceAdmin once, rejects public/second bootstrap, supports invite-only signup, enforces owner/member RBAC, BYO-R2, and per-Home push", async () => {
    // 1. Fresh instance needs bootstrap
    const statusBefore = await bootstrapStatusGet();
    expect(statusBefore.status).toBe(200);
    expect(await statusBefore.json()).toMatchObject({ needsBootstrap: true, userCount: 0 });

    // Rejects wrong SENDER_PASSWORD
    const badBoot = await bootstrapPost(
      new Request("http://localhost/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Juan",
          username: "juan",
          password: "mi-password-123",
          setupPassword: "wrong-secret",
        }),
      })
    );
    expect(badBoot.status).toBe(401);

    // Valid founder bootstrap creates instanceAdmin & claims default frame
    const okBoot = await bootstrapPost(
      new Request("http://localhost/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Juan",
          username: "juan",
          password: "mi-password-123",
          setupPassword: "founder-secret-pass",
        }),
      })
    );
    expect(okBoot.status).toBe(201);
    const juanCookie = extractCookie(okBoot);
    const juanData = (await okBoot.json()) as { user: { id: string; username: string; isInstanceAdmin: boolean } };
    expect(juanData.user.isInstanceAdmin).toBe(true);

    // Bootstrap status is now false & second bootstrap returns 409
    const statusAfter = await bootstrapStatusGet();
    expect(await statusAfter.json()).toMatchObject({ needsBootstrap: false, userCount: 1 });

    const secondBoot = await bootstrapPost(
      new Request("http://localhost/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Intruso",
          username: "intruso",
          password: "password-123",
          setupPassword: "founder-secret-pass",
        }),
      })
    );
    expect(secondBoot.status).toBe(409);

    // Login with username + password works and rejects wrong password
    const badLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "juan", password: "wrong" }),
      })
    );
    expect(badLogin.status).toBe(401);

    const okLogin = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "juan", password: "mi-password-123" }),
      })
    );
    expect(okLogin.status).toBe(200);

    // /api/auth/me returns Juan's profile
    const meRes = await meGet(new Request("http://localhost/api/auth/me", { headers: { cookie: juanCookie } }));
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({
      user: { username: "juan", displayName: "Juan", isInstanceAdmin: true },
    });

    // 2. Juan sees default frame as owner with an invite code
    const framesRes = await getFrames(
      new Request("http://localhost/api/sender/frames", { headers: { cookie: juanCookie } })
    );
    const { frames: juanFrames } = (await framesRes.json()) as {
      frames: Array<{ id: string; role: string; inviteCode: string; hasCustomR2: boolean }>;
    };
    expect(juanFrames).toHaveLength(1);
    const homeCasa = juanFrames[0];
    expect(homeCasa.role).toBe("owner");
    expect(homeCasa.inviteCode).toBeTruthy();
    expect(homeCasa.hasCustomR2).toBe(false);

    // 3. Marta inspects invite link and creates a lightweight account joining "Casa" as member
    const invitePreview = await getInviteGet(
      new Request(`http://localhost/api/invites/${homeCasa.inviteCode}`),
      { params: Promise.resolve({ code: homeCasa.inviteCode }) }
    );
    expect(invitePreview.status).toBe(200);

    const martaJoin = await acceptInvitePost(
      new Request(`http://localhost/api/invites/${homeCasa.inviteCode}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          displayName: "Marta",
          username: "marta",
          password: "clave-marta-123",
        }),
      }),
      { params: Promise.resolve({ code: homeCasa.inviteCode }) }
    );
    expect(martaJoin.status).toBe(201);
    const martaCookie = extractCookie(martaJoin);
    const martaJoinJson = (await martaJoin.json()) as { user: { id: string; isInstanceAdmin: boolean }; frameId: string };
    expect(martaJoinJson.user.isInstanceAdmin).toBe(false);
    expect(martaJoinJson.frameId).toBe(homeCasa.id);
    expect((await repo.getMembership(homeCasa.id, martaJoinJson.user.id))?.role).toBe("member");

    // 4. RBAC: Juan creates a memory, Marta creates a memory (stamped with authorName "Marta")
    const juanMemRes = await postMemory(
      new Request("http://localhost/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: juanCookie },
        body: JSON.stringify({ frameId: homeCasa.id, type: "note", caption: "Nota de Juan" }),
      })
    );
    expect(juanMemRes.status).toBe(201);
    const { memory: juanMem } = (await juanMemRes.json()) as { memory: { id: string; authorName: string } };
    expect(juanMem.authorName).toBe("Juan");

    const martaMemRes = await postMemory(
      new Request("http://localhost/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({ frameId: homeCasa.id, type: "note", caption: "Nota de Marta" }),
      })
    );
    expect(martaMemRes.status).toBe(201);
    const { memory: martaMem } = (await martaMemRes.json()) as { memory: { id: string; authorName: string } };
    expect(martaMem.authorName).toBe("Marta");

    // Marta CAN edit her own memory
    const martaEditOwn = await patchMemory(
      new Request(`http://localhost/api/sender/memories/${martaMem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({ caption: "Nota de Marta editada" }),
      }),
      { params: Promise.resolve({ id: martaMem.id }) }
    );
    expect(martaEditOwn.status).toBe(200);

    // Marta CANNOT edit or delete Juan's memory (403)
    const martaEditJuan = await patchMemory(
      new Request(`http://localhost/api/sender/memories/${juanMem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({ caption: "Secuestro" }),
      }),
      { params: Promise.resolve({ id: juanMem.id }) }
    );
    expect(martaEditJuan.status).toBe(403);

    const martaDelJuan = await deleteMemory(
      new Request(`http://localhost/api/sender/memories/${juanMem.id}`, {
        method: "DELETE",
        headers: { cookie: martaCookie },
      }),
      { params: Promise.resolve({ id: juanMem.id }) }
    );
    expect(martaDelJuan.status).toBe(403);

    // Marta CANNOT patch settings, trigger remote reload, view storage, rename, or delete Home (403)
    expect(
      (
        await patchSettings(
          new Request(`http://localhost/api/sender/settings?frameId=${homeCasa.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", cookie: martaCookie },
            body: JSON.stringify({ erasmusCity: "Madrid" }),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await postFrameReload(
          new Request(`http://localhost/api/sender/frames/${homeCasa.id}/reload`, {
            method: "POST",
            headers: { cookie: martaCookie },
          }),
          { params: Promise.resolve({ id: homeCasa.id }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await getStorage(
          new Request(`http://localhost/api/sender/storage?frameId=${homeCasa.id}`, {
            headers: { cookie: martaCookie },
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await patchFrame(
          new Request(`http://localhost/api/sender/frames/${homeCasa.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", cookie: martaCookie },
            body: JSON.stringify({ name: "Hackeado" }),
          }),
          { params: Promise.resolve({ id: homeCasa.id }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await deleteFrame(
          new Request(`http://localhost/api/sender/frames/${homeCasa.id}`, {
            method: "DELETE",
            headers: { cookie: martaCookie },
          }),
          { params: Promise.resolve({ id: homeCasa.id }) }
        )
      ).status
    ).toBe(403);

    // Marta CAN delete her own memory
    const martaDelOwn = await deleteMemory(
      new Request(`http://localhost/api/sender/memories/${martaMem.id}`, {
        method: "DELETE",
        headers: { cookie: martaCookie },
      }),
      { params: Promise.resolve({ id: martaMem.id }) }
    );
    expect(martaDelOwn.status).toBe(200);

    // 5. BYO-R2: Non-admin (Marta) CANNOT create a new Home without her own R2 credentials
    const martaNoR2 = await postFrame(
      new Request("http://localhost/api/sender/frames", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({ name: "Casa Abuelos" }),
      })
    );
    expect(martaNoR2.status).toBe(400);

    // Rejects SSRF-like / malformed accountId on test-r2 and frame creation
    const ssrfTestR2 = await postTestR2(
      new Request("http://localhost/api/sender/frames/test-r2", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({
          accountId: "evil.example.com/#",
          bucketName: "abuelos-r2",
          accessKeyId: "marta-key-1234",
          secretAccessKey: "marta-super-secret-value",
        }),
      })
    );
    expect(ssrfTestR2.status).toBe(400);
    expect(verifyCustomR2Mock).not.toHaveBeenCalled();

    // Test R2 connection endpoint works with valid 32-char Cloudflare hex accountId
    const testR2Res = await postTestR2(
      new Request("http://localhost/api/sender/frames/test-r2", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({
          accountId: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
          bucketName: "abuelos-r2",
          accessKeyId: "marta-key-1234",
          secretAccessKey: "marta-super-secret-value",
        }),
      })
    );
    expect(testR2Res.status).toBe(200);
    expect(verifyCustomR2Mock).toHaveBeenCalledTimes(1);

    // Marta creates her own Home WITH valid BYO-R2 -> succeeds, encrypted at rest
    const martaWithR2 = await postFrame(
      new Request("http://localhost/api/sender/frames", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({
          name: "Casa Abuelos",
          r2Config: {
            accountId: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
            bucketName: "abuelos-r2",
            accessKeyId: "marta-key-1234",
            secretAccessKey: "marta-super-secret-value",
          },
        }),
      })
    );
    expect(martaWithR2.status).toBe(201);
    const { frame: homeAbuelos } = (await martaWithR2.json()) as {
      frame: { id: string; hasCustomR2: boolean; role: string; bucketLabel: string };
    };
    expect(homeAbuelos.hasCustomR2).toBe(true);
    expect(homeAbuelos.role).toBe("owner");
    expect(homeAbuelos.bucketLabel).toBe("abuelos-r2");

    // Verify encrypted blob in repository does NOT contain plaintext secret AND PATCH /frames/[id] never exposes r2ConfigEnc
    const storedAbuelos = await repo.getFrameById(homeAbuelos.id);
    expect(storedAbuelos?.r2ConfigEnc).toBeTruthy();
    expect(storedAbuelos?.r2ConfigEnc).not.toContain("marta-super-secret-value");

    const renameAbuelos = await patchFrame(
      new Request(`http://localhost/api/sender/frames/${homeAbuelos.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({ name: "Casa Abuelos Norte" }),
      }),
      { params: Promise.resolve({ id: homeAbuelos.id }) }
    );
    expect(renameAbuelos.status).toBe(200);
    const renameBody = (await renameAbuelos.json()) as { frame: Record<string, unknown> };
    expect(renameBody.frame.r2ConfigEnc).toBeUndefined();
    expect(renameBody.frame.hasCustomR2).toBe(true);

    // Rejects arbitrary / non-media keys on POST /api/sender/memories (prevents arbitrary R2 deletion)
    const badKeyMem = await postMemory(
      new Request("http://localhost/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({
          frameId: homeAbuelos.id,
          type: "photo",
          mediaKey: "sync/version.json",
          mimeType: "image/webp",
        }),
      })
    );
    expect(badKeyMem.status).toBe(400);

    // Rejects SSRF Web Push endpoints (non-HTTPS, localhost, cloud metadata IPs)
    const ssrfPush = await postPush(
      new Request("http://localhost/api/sender/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({
          endpoint: "http://169.254.169.254/latest/meta-data/",
          keys: { p256dh: "p256-bad", auth: "auth-bad" },
        }),
      })
    );
    expect(ssrfPush.status).toBe(400);

    // InstanceAdmin (Juan) CAN still create a second Home without BYO-R2 (uses .env R2)
    const juanSecondHome = await postFrame(
      new Request("http://localhost/api/sender/frames", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: juanCookie },
        body: JSON.stringify({ name: "Piso Erasmus" }),
      })
    );
    expect(juanSecondHome.status).toBe(201);

    // 6. Per-Home Web Push routing:
    // Both Juan and Marta subscribe to push; "Casa Abuelos" only has Marta -> miss_you on "Casa Abuelos" notifies ONLY Marta
    await postPush(
      new Request("http://localhost/api/sender/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: juanCookie },
        body: JSON.stringify({
          endpoint: "https://push.example/juan",
          keys: { p256dh: "p256-juan", auth: "auth-juan" },
        }),
      })
    );
    await postPush(
      new Request("http://localhost/api/sender/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: martaCookie },
        body: JSON.stringify({
          endpoint: "https://push.example/marta",
          keys: { p256dh: "p256-marta", auth: "auth-marta" },
        }),
      })
    );

    const deliveredEndpoints: string[] = [];
    await notifyMissYou(
      repo,
      {
        frameId: homeAbuelos.id,
        senderName: "Marta",
        recipientLabel: "Casa Abuelos",
        fromMember: "Abuela",
      },
      {
        hasVapid: true,
        sendPush: async (sub) => {
          deliveredEndpoints.push(sub.endpoint);
        },
      }
    );
    expect(deliveredEndpoints).toEqual(["https://push.example/marta"]);

    // Whereas "Casa" has BOTH Juan and Marta -> both receive the alert
    deliveredEndpoints.length = 0;
    await notifyMissYou(
      repo,
      {
        frameId: homeCasa.id,
        senderName: "Juan",
        recipientLabel: "casa",
        fromMember: "Mamá",
      },
      {
        hasVapid: true,
        sendPush: async (sub) => {
          deliveredEndpoints.push(sub.endpoint);
        },
      }
    );
    expect(deliveredEndpoints.sort()).toEqual([
      "https://push.example/juan",
      "https://push.example/marta",
    ]);

    // 7. Members management: Juan regenerates invite, sees both members, and removes Marta
    const membersBefore = await getMembers(
      new Request(`http://localhost/api/sender/frames/${homeCasa.id}/members`, {
        headers: { cookie: juanCookie },
      }),
      { params: Promise.resolve({ id: homeCasa.id }) }
    );
    expect(membersBefore.status).toBe(200);
    const membersJson = (await membersBefore.json()) as { members: Array<{ userId: string }>; inviteCode: string };
    expect(membersJson.members).toHaveLength(2);

    const regenRes = await postMembersAction(
      new Request(`http://localhost/api/sender/frames/${homeCasa.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: juanCookie },
        body: JSON.stringify({ action: "regenerate_invite" }),
      }),
      { params: Promise.resolve({ id: homeCasa.id }) }
    );
    expect(regenRes.status).toBe(200);
    const regenJson = (await regenRes.json()) as { inviteCode: string };
    expect(regenJson.inviteCode).not.toBe(homeCasa.inviteCode);

    // Logged-in user (Juan) accepts Marta's invite in 1 click and then leaves via action="leave"
    const abuelosInvRes = await getMembers(
      new Request(`http://localhost/api/sender/frames/${homeAbuelos.id}/members`, {
        headers: { cookie: martaCookie },
      }),
      { params: Promise.resolve({ id: homeAbuelos.id }) }
    );
    const { inviteCode: abuelosInvite } = (await abuelosInvRes.json()) as { inviteCode: string };

    const juanJoinAbuelos = await acceptInvitePost(
      new Request(`http://localhost/api/invites/${abuelosInvite}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: juanCookie },
        body: JSON.stringify({ mode: "join" }),
      }),
      { params: Promise.resolve({ code: abuelosInvite }) }
    );
    expect(juanJoinAbuelos.status).toBe(200);

    const juanLeavesAbuelos = await postMembersAction(
      new Request(`http://localhost/api/sender/frames/${homeAbuelos.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: juanCookie },
        body: JSON.stringify({ action: "leave" }),
      }),
      { params: Promise.resolve({ id: homeAbuelos.id }) }
    );
    expect(juanLeavesAbuelos.status).toBe(200);

    // Juan kicks Marta from Casa
    const kickRes = await removeMember(
      new Request(`http://localhost/api/sender/frames/${homeCasa.id}/members/${martaJoinJson.user.id}`, {
        method: "DELETE",
        headers: { cookie: juanCookie },
      }),
      { params: Promise.resolve({ id: homeCasa.id, userId: martaJoinJson.user.id }) }
    );
    expect(kickRes.status).toBe(200);
  });

  it("keeps bootstrap open for instanceAdmin even if an invited member signed up before founder setup", async () => {
    const defFrame = await repo.getDefaultFrame();
    expect(defFrame.inviteCode).toBeTruthy();

    const guestJoin = await acceptInvitePost(
      new Request(`http://localhost/api/invites/${defFrame.inviteCode}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "signup",
          displayName: "Carlos",
          username: "carlos",
          password: "clave-carlos-123",
        }),
      }),
      { params: Promise.resolve({ code: defFrame.inviteCode! }) }
    );
    expect(guestJoin.status).toBe(201);

    const status = await bootstrapStatusGet();
    expect(await status.json()).toMatchObject({ needsBootstrap: true, userCount: 1 });

    const founderBoot = await bootstrapPost(
      new Request("http://localhost/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Juan",
          username: "juan",
          password: "clave-juan-123",
          setupPassword: "founder-secret-pass",
        }),
      })
    );
    expect(founderBoot.status).toBe(201);

    const statusAfter = await bootstrapStatusGet();
    expect(await statusAfter.json()).toMatchObject({ needsBootstrap: false, userCount: 2 });
  });
});
