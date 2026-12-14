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
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Mamá", caption: "Foto en la nieve" },
      { sendPush, hasVapid: true, now: t0 }
    );
    expect(first).toEqual({ notified: true, throttled: false });
    expect(sendPush).toHaveBeenCalledTimes(2);
    const payload = JSON.parse((sendPush.mock.calls[0] as unknown[])[1] as string);
    const options = (sendPush.mock.calls[0] as unknown[])[2] as { TTL: number; urgency: string };
    expect(payload.title).toBe("Mamá te extraña ❤️");
    expect(options).toEqual({ TTL: 86_400, urgency: "high" });
    expect(await repo.listPushSubscriptions()).toHaveLength(1);

    // Immediate second call (within 10s) is throttled
    const second = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Papá" },
      { sendPush, hasVapid: true, now: new Date("2026-12-25T10:00:05Z") }
    );
    expect(second).toEqual({ notified: false, throttled: true });
    expect(sendPush).toHaveBeenCalledTimes(2);

    // After 11s another family member CAN notify
    const third = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Papá" },
      { sendPush, hasVapid: true, now: new Date("2026-12-25T10:00:12Z") }
    );
    expect(third).toEqual({ notified: true, throttled: false });
    expect(sendPush).toHaveBeenCalledTimes(3);
  });

  it("sends a diagnostic test push bypassing cooldown and returning delivery counts", async () => {
    const repo = createInMemoryRepository();
    await repo.upsertPushSubscription({ endpoint: "https://push.example/ok", p256dh: "k1", auth: "a1" });
    const sendPush = vi.fn(async () => {});

    const res = await sendTestPushNotification(repo, { sendPush, hasVapid: true });
    expect(res).toEqual({ delivered: 1, total: 1, pruned: 0, errors: [], hasVapid: true });
  });
});
