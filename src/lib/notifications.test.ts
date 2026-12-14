import { describe, expect, it, vi } from "vitest";
import { createInMemoryRepository } from "@/db/repository";
import { notifyMissYou } from "./notifications";

describe("notifyMissYou (Web Push only)", () => {
  it("sends personalized push with member name, enforces 60s throttle, and prunes 410 subscriptions", async () => {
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

    const first = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Mamá", caption: "Foto en la nieve" },
      { sendPush, hasVapid: true }
    );
    expect(first).toEqual({ notified: true, throttled: false });
    expect(sendPush).toHaveBeenCalledTimes(2);
    const payload = JSON.parse((sendPush.mock.calls[0] as unknown[])[1] as string);
    expect(payload.title).toBe("Mamá te extraña ❤️");
    expect(await repo.listPushSubscriptions()).toHaveLength(1);

    // Immediate second call is throttled
    const second = await notifyMissYou(
      repo,
      { senderName: "Juan", recipientLabel: "casa", fromMember: "Papá" },
      { sendPush, hasVapid: true }
    );
    expect(second).toEqual({ notified: false, throttled: true });
    expect(sendPush).toHaveBeenCalledTimes(2);
  });
});
