import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository, type CerquicaRepository } from "@/db/repository";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import { FRAME_COOKIE, signSessionToken, verifySessionToken } from "@/lib/auth";
import { invalidateFrameR2Cache, type R2Service } from "@/lib/r2";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { POST as postPin } from "./pin/route";
import { POST as postReaction } from "./reactions/route";
import { POST as postSeen } from "./seen/route";
import { GET as getState } from "./state/route";
import { GET as getSync } from "./sync/route";
import { POST as postWelcomeOpen } from "./welcome-open/route";

const SECRET = "f".repeat(40);
const ORIG_ENV = { ...process.env };

let frameCookieHeader = "";
let repo: CerquicaRepository;
let publishSyncVersion: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  process.env.SESSION_SECRET = SECRET;
  const token = await signSessionToken("frame", SECRET, 3600);
  frameCookieHeader = `${FRAME_COOKIE}=${token}`;

  repo = createInMemoryRepository();
  publishSyncVersion = vi.fn(async () => {});
  const r2: R2Service = {
    createPresignedUpload: vi.fn(),
    createPresignedReadUrl: vi.fn(async (key: string) => `https://r2.example/${key}`),
    readSyncVersion: vi.fn(async () => null),
    publishSyncVersion,
    deleteKeys: vi.fn(async () => {}),
  };
  setRuntimeForTests({ repo, r2 });
});

afterEach(() => {
  resetRuntimeForTests();
  process.env = { ...ORIG_ENV };
});

describe("frame API routes", () => {
  it("returns 401 when frame cookie is missing", async () => {
    const res = await getState(new Request("http://localhost/api/frame/state"));
    expect(res.status).toBe(401);
  });

  it("loads state, opens welcome, marks seen, and pins without rewriting sync/version.json", async () => {
    const { memory } = await repo.createMemory({ type: "note", caption: "Hola desde lejos" });

    const stateRes = await getState(
      new Request("http://localhost/api/frame/state", { headers: { cookie: frameCookieHeader } })
    );
    expect(stateRes.status).toBe(200);
    const state = (await stateRes.json()) as { unreadQueue: { id: string }[]; settings: { lastSeenFrameAt: string | null } };
    expect(state.unreadQueue).toHaveLength(1);
    expect(state.settings.lastSeenFrameAt).not.toBeNull();

    const wRes = await postWelcomeOpen(
      new Request("http://localhost/api/frame/welcome-open", { method: "POST", headers: { cookie: frameCookieHeader } })
    );
    expect(wRes.status).toBe(200);

    const seenRes = await postSeen(
      new Request("http://localhost/api/frame/seen", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: frameCookieHeader },
        body: JSON.stringify({ memoryId: memory.id }),
      })
    );
    expect(seenRes.status).toBe(200);

    const pinRes = await postPin(
      new Request("http://localhost/api/frame/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: frameCookieHeader },
        body: JSON.stringify({ mode: "pinned", memoryId: memory.id }),
      })
    );
    expect(pinRes.status).toBe(200);

    // Crucial: frame endpoints NEVER bump/publish sync/version.json
    expect(publishSyncVersion).not.toHaveBeenCalled();
  });

  it("records reaction with fromMember and rejects non-UUID memoryId on /seen", async () => {
    const badSeen = await postSeen(
      new Request("http://localhost/api/frame/seen", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: frameCookieHeader },
        body: JSON.stringify({ memoryId: "not-a-uuid" }),
      })
    );
    expect(badSeen.status).toBe(400);

    const res = await postReaction(
      new Request("http://localhost/api/frame/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: frameCookieHeader },
        body: JSON.stringify({ kind: "miss_you", fromMember: "Mamá" }),
      })
    );
    expect(res.status).toBe(201);
    const data = (await res.json()) as { reaction: { fromMember: string } };
    expect(data.reaction.fromMember).toBe("Mamá");
  });

  it("does NOT send push notifications or consume push throttle slot on photo heart likes", async () => {
    await repo.upsertPushSubscription({ endpoint: "https://push.example/ok", p256dh: "k1", auth: "a1" });

    const heartRes = await postReaction(
      new Request("http://localhost/api/frame/reactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: frameCookieHeader },
        body: JSON.stringify({ kind: "heart", fromMember: null }),
      })
    );
    expect(heartRes.status).toBe(201);
    const heartData = (await heartRes.json()) as { notified: boolean; throttled: boolean };
    expect(heartData.notified).toBe(false);
    expect(heartData.throttled).toBe(false);

    // Crucial: a heart like must NOT claim lastPushSentAt / throttle slot
    const settingsAfterHeart = await repo.getSettings();
    expect(settingsAfterHeart.lastPushSentAt).toBeNull();
  });

  it("performs ZERO Neon queries on /api/frame/sync when frame cookie carries r2Mode=instance, and upgrades legacy cookies on /state", async () => {
    invalidateFrameR2Cache();

    // 1. Legacy cookie without r2Mode gets upgraded on /api/frame/state
    const stateRes = await getState(
      new Request("http://localhost/api/frame/state", { headers: { cookie: frameCookieHeader } })
    );
    expect(stateRes.status).toBe(200);
    const setCookie = stateRes.headers.get("set-cookie") ?? "";
    const match = new RegExp(`${FRAME_COOKIE}=([^;]+)`).exec(setCookie);
    expect(match).not.toBeNull();
    const upgradedToken = match![1];
    const verified = await verifySessionToken(upgradedToken, ["frame"], SECRET);
    expect(verified?.r2Mode).toBe("instance");
    expect(verified?.frameId).toBe(DEFAULT_FRAME_ID);

    // 2. Subsequent /api/frame/sync polls with upgraded cookie NEVER touch Neon repo
    const getFrameSpy = vi.spyOn(repo, "getFrameById");
    const getDefSpy = vi.spyOn(repo, "getDefaultFrame");
    const syncRes = await getSync(
      new Request("http://localhost/api/frame/sync", {
        headers: { cookie: `${FRAME_COOKIE}=${upgradedToken}` },
      })
    );
    expect(syncRes.status).toBe(200);
    expect(getFrameSpy).not.toHaveBeenCalled();
    expect(getDefSpy).not.toHaveBeenCalled();
  });
});
