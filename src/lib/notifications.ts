import webpush from "web-push";
import type { CerquicaRepository, PushSubscriptionRecord } from "@/db/repository";

export interface NotificationDeps {
  sendPush?: (
    sub: PushSubscriptionRecord,
    payload: string,
    options?: { TTL: number; urgency: "high" | "normal" | "low" | "very-low" }
  ) => Promise<void>;
  hasVapid?: boolean;
  now?: Date;
}

export const PUSH_COOLDOWN_SECONDS = 10;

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

async function deliverToSubscriptions(
  repo: CerquicaRepository,
  subs: PushSubscriptionRecord[],
  payload: string,
  deps: NotificationDeps = {}
): Promise<{ delivered: number; total: number; pruned: number; errors: string[]; hasVapid: boolean }> {
  const hasVapid = deps.hasVapid ?? ensureVapidConfigured();
  if (!hasVapid) {
    return { delivered: 0, total: 0, pruned: 0, errors: ["VAPID keys not configured"], hasVapid: false };
  }

  if (subs.length === 0) {
    return { delivered: 0, total: 0, pruned: 0, errors: [], hasVapid: true };
  }

  const sendOptions = { TTL: 86_400, urgency: "high" as const };
  const sendFn =
    deps.sendPush ??
    (async (
      sub: PushSubscriptionRecord,
      data: string,
      opts?: { TTL: number; urgency: "high" | "normal" | "low" | "very-low" }
    ) => {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        data,
        opts
      );
    });

  let delivered = 0;
  let pruned = 0;
  const errors: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendFn(sub, payload, sendOptions);
        delivered += 1;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        const body = (err as { body?: string }).body;
        const message = err instanceof Error ? err.message : String(err);
        console.error("[cerquica] Web Push send failed:", { status, message, body });
        errors.push(status ? `HTTP ${status}: ${body || message}` : message);
        if (status === 404 || status === 410) {
          await repo.deletePushSubscription(sub.endpoint);
          pruned += 1;
        }
      }
    })
  );

  return { delivered, total: subs.length, pruned, errors, hasVapid: true };
}

export async function notifyMissYou(
  repo: CerquicaRepository,
  input: {
    frameId?: string;
    senderName: string;
    recipientLabel: string;
    fromMember?: string | null;
    caption?: string | null;
  },
  deps: NotificationDeps = {}
): Promise<{ notified: boolean; throttled: boolean }> {
  const claimed = await repo.tryClaimPushSlot(PUSH_COOLDOWN_SECONDS, deps.now, input.frameId);
  if (!claimed) {
    return { notified: false, throttled: true };
  }

  const who = input.fromMember?.trim();
  const title = who
    ? `${who} te extraña ❤️`
    : `Desde ${input.recipientLabel} te extrañan ❤️`;
  const body = input.caption?.trim()
    ? `Estaban mirando: "${input.caption.trim().slice(0, 90)}"`
    : `Alguien acaba de pensar en ti frente al marco de ${input.recipientLabel}.`;
  const payload = JSON.stringify({ title, body, url: "/enviar" });

  const subs = input.frameId
    ? await repo.listPushSubscriptionsForFrame(input.frameId)
    : await repo.listPushSubscriptions();
  const result = await deliverToSubscriptions(repo, subs, payload, deps);
  return { notified: result.delivered > 0, throttled: false };
}

export async function sendTestPushNotification(
  repo: CerquicaRepository,
  deps: NotificationDeps = {},
  userId?: string | null
): Promise<{ delivered: number; total: number; pruned: number; errors: string[]; hasVapid: boolean }> {
  const payload = JSON.stringify({
    title: "Cerquica · Aviso de prueba ❤️",
    body: "Las notificaciones están llegando correctamente a tu móvil.",
    url: "/enviar",
  });
  const subs = await repo.listPushSubscriptions(userId);
  return deliverToSubscriptions(repo, subs, payload, deps);
}
