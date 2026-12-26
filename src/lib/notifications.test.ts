import { describe, expect, it, vi } from "vitest";
import { createInMemoryRepository } from "@/db/repository";
import { notifyMissYou, sendTestPushNotification } from "./notifications";

describe("notifyMissYou (Web Push only)", () => {
  it("sends personalized high-urgency push with member name, enforces cooldown, and prunes 410 subscriptions", async () => {
    const repo = createInMemoryRepository();
    await repo.upsertPushSubscription({ endpoint: "https://push.example/ok", p256dh: "k1", auth: "a1" });
    await repo.upsertPushSubscription({ endpoint: "https://push.example/gone", p256dh: "k2", auth: "a2" });

    const sendPush = vi.fn(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("/gone")) {
        const err = new Error("Gone") as Error & { statusCode?: number };
        err.statusCode = 410;
        throw err;
      }
    });

    const t0 = new Date("2026-12-25T10:00:00Z");
    const first = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Mamá", caption: "Foto en la nieve", reactionId: "r-1" },
      { sendPush, hasVapid: true, now: t0 }
    );
    expect(first).toEqual({ notified: true, throttled: false, delivered: 1, total: 2 });
    expect(sendPush).toHaveBeenCalledTimes(2);
    const payload = JSON.parse((sendPush.mock.calls[0] as unknown[])[1] as string);
    const options = (sendPush.mock.calls[0] as unknown[])[2] as { TTL: number; urgency: string };
    expect(payload.title).toBe("Mamá te extraña ❤️");
    expect(payload.tag).toBe("miss-you-r-1");
    expect(options).toEqual({ TTL: 86_400, urgency: "high" });
    expect(await repo.listPushSubscriptions()).toHaveLength(1);

    // Immediate second call (within 10s) is throttled
    const second = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Papá" },
      { sendPush, hasVapid: true, now: new Date("2026-12-25T10:00:05Z") }
    );
    expect(second).toEqual({ notified: false, throttled: true, delivered: 0, total: 0 });
    expect(sendPush).toHaveBeenCalledTimes(2);

    // After 11s another family member CAN notify
    const third = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Papá" },
      { sendPush, hasVapid: true, now: new Date("2026-12-25T10:00:12Z") }
    );
    expect(third).toEqual({ notified: true, throttled: false, delivered: 1, total: 1 });
    expect(sendPush).toHaveBeenCalledTimes(3);
  });

  it("retries once on transient ECONNRESET and releases cooldown slot when all deliveries fail", async () => {
    const repo = createInMemoryRepository();
    await repo.upsertPushSubscription({ endpoint: "https://push.example/flaky", p256dh: "k1", auth: "a1" });

    let attempts = 0;
    const flakySend = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = new Error("socket hang up") as Error & { code?: string };
        err.code = "ECONNRESET";
        throw err;
      }
    });

    const t0 = new Date("2026-12-25T11:00:00Z");
    const recovered = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Gabriel" },
      { sendPush: flakySend, hasVapid: true, now: t0 }
    );
    expect(recovered).toEqual({ notified: true, throttled: false, delivered: 1, total: 1 });
    expect(flakySend).toHaveBeenCalledTimes(2);

    // Permanent failure must NOT lock out the 10s cooldown slot
    const alwaysFail = vi.fn(async () => {
      const err = new Error("Bad request") as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    });
    const t1 = new Date("2026-12-25T11:01:00Z");
    const failed = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Andrés" },
      { sendPush: alwaysFail, hasVapid: true, now: t1 }
    );
    expect(failed).toEqual({ notified: false, throttled: false, delivered: 0, total: 1 });

    // Immediate retry 2s later succeeds because failed delivery released the slot
    const okSend = vi.fn(async () => {});
    const retryImmediate = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Andrés" },
      { sendPush: okSend, hasVapid: true, now: new Date("2026-12-25T11:01:02Z") }
    );
    expect(retryImmediate).toEqual({ notified: true, throttled: false, delivered: 1, total: 1 });
  });

  it("prunes duplicate subscriptions for the same user and device user-agent without affecting other devices", async () => {
    const repo = createInMemoryRepository();
    const iphoneUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)";
    const macUa = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)";

    await repo.upsertPushSubscription({
      userId: "u1",
      endpoint: "https://web.push.apple.com/old-origin",
      p256dh: "k1",
      auth: "a1",
      userAgent: iphoneUa,
    });
    await repo.upsertPushSubscription({
      userId: "u1",
      endpoint: "https://web.push.apple.com/mac-device",
      p256dh: "k2",
      auth: "a2",
      userAgent: macUa,
    });
    await repo.upsertPushSubscription({
      userId: "u1",
      endpoint: "https://web.push.apple.com/new-origin",
      p256dh: "k3",
      auth: "a3",
      userAgent: iphoneUa,
    });

    const removed = await repo.pruneDevicePushSubscriptions("u1", "https://web.push.apple.com/new-origin", iphoneUa);
    expect(removed).toBe(1);
    const remaining = (await repo.listPushSubscriptions("u1")).map((s) => s.endpoint).sort();
    expect(remaining).toEqual([
      "https://web.push.apple.com/mac-device",
      "https://web.push.apple.com/new-origin",
    ]);
  });

  it("sends a diagnostic test push bypassing cooldown and returning delivery counts", async () => {
    const repo = createInMemoryRepository();
    await repo.upsertPushSubscription({ endpoint: "https://push.example/ok", p256dh: "k1", auth: "a1" });
    const sendPush = vi.fn(async () => {});

    const res = await sendTestPushNotification(repo, { sendPush, hasVapid: true });
    expect(res).toEqual({ delivered: 1, total: 1, pruned: 0, errors: [], hasVapid: true });
  });
});
