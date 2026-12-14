import webpush from "web-push";
import type { CerquicaRepository, PushSubscriptionRecord } from "@/db/repository";

export interface NotificationDeps {
  sendPush?: (sub: PushSubscriptionRecord, payload: string) => Promise<void>;
  hasVapid?: boolean;
  now?: Date;
}

let vapidInitialized = false;

function ensureVapidConfigured(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:cerquica@example.com";
  if (!pub || !priv) return false;
  if (!vapidInitialized) {
    webpush.setVapidDetails(subject, pub, priv);
    vapidInitialized = true;
  }
  return true;
}

export async function notifyMissYou(
  repo: CerquicaRepository,
  input: {
    senderName: string;
    recipientLabel: string;
    fromMember?: string | null;
    caption?: string | null;
  },
  deps: NotificationDeps = {}
): Promise<{ notified: boolean; throttled: boolean }> {
  const claimed = await repo.tryClaimPushSlot(60, deps.now);
  if (!claimed) {
    return { notified: false, throttled: true };
  }

  const hasVapid = deps.hasVapid ?? ensureVapidConfigured();
  if (!hasVapid) {
    return { notified: false, throttled: false };
  }

  const subs = await repo.listPushSubscriptions();
  if (subs.length === 0) {
    return { notified: false, throttled: false };
  }

  const who = input.fromMember?.trim();
  const title = who ? `❤️ ${who} te echa de menos` : `❤️ Te echan de menos desde ${input.recipientLabel}`;
  const body = input.caption?.trim()
    ? `Estaban mirando: "${input.caption.trim().slice(0, 90)}"`
    : "Alguien acaba de pensar en ti frente al marco.";
  const payload = JSON.stringify({ title, body, url: "/enviar" });

  const sendFn =
    deps.sendPush ??
    (async (sub: PushSubscriptionRecord, data: string) => {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        data
      );
    });

  let delivered = 0;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendFn(sub, payload);
        delivered += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await repo.deletePushSubscription(sub.endpoint);
        }
      }
    })
  );

  return { notified: delivered > 0, throttled: false };
}
