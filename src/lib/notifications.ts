import https from "node:https";
import webpush from "web-push";
import type { CerquicaRepository, PushSubscriptionRecord } from "@/db/repository";

export interface NotificationDeps {
  sendPush?: (
    sub: PushSubscriptionRecord,
    payload: string,
    options?: { TTL: number; urgency: "high" | "normal" | "low" | "very-low" }
  ) => Promise<{ statusCode?: number } | void>;
  hasVapid?: boolean;
  now?: Date;
}

export const PUSH_COOLDOWN_SECONDS = 10;
const PUSH_REQUEST_TIMEOUT_MS = 8_000;

// Disable socket pooling so frozen/thawed serverless containers never reuse dead TLS sockets to APNs/FCM.
const pushHttpsAgent = new https.Agent({ keepAlive: false });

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

function isTransientPushError(err: unknown): boolean {
  const status = (err as { statusCode?: number }).statusCode;
  if (typeof status === "number") {
    return status >= 500;
  }
  const code = (err as { code?: string }).code ?? "";
  const message = err instanceof Error ? err.message : String(err);
  return (
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "EAI_AGAIN" ||
    /socket hang up|socket timeout|econnreset|etimedout/i.test(message)
  );
}

function summarizeEndpoint(endpoint: string): string {
  try {
    const parsed = new URL(endpoint);
    return `${parsed.host}${parsed.pathname.slice(0, 14)}…`;
  } catch {
    return endpoint.slice(0, 24);
  }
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

  const startedAt = Date.now();
  const sendOptions = { TTL: 86_400, urgency: "high" as const };
  const sendFn =
    deps.sendPush ??
    (async (
      sub: PushSubscriptionRecord,
      data: string,
      opts?: { TTL: number; urgency: "high" | "normal" | "low" | "very-low" }
    ) => {
      return webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        data,
        {
          ...opts,
          timeout: PUSH_REQUEST_TIMEOUT_MS,
          agent: pushHttpsAgent,
        }
      );
    });

  let delivered = 0;
  let pruned = 0;
  const errors: string[] = [];
  const statuses: Array<{ target: string; status: number | string; retried: boolean }> = [];

  await Promise.all(
    subs.map(async (sub) => {
      const target = summarizeEndpoint(sub.endpoint);
      let retried = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await sendFn(sub, payload, sendOptions);
          delivered += 1;
          statuses.push({
            target,
            status: typeof res?.statusCode === "number" ? res.statusCode : 201,
            retried,
          });
          return;
        } catch (err) {
          if (attempt === 0 && isTransientPushError(err)) {
            retried = true;
            continue;
          }
          const status = (err as { statusCode?: number }).statusCode;
          const body = (err as { body?: string }).body;
          const message = err instanceof Error ? err.message : String(err);
          console.error("[cerquica] Web Push send failed:", { target, status, message, body, retried });
          errors.push(status ? `HTTP ${status}: ${body || message}` : message);
          statuses.push({ target, status: status ?? message, retried });
          if (status === 404 || status === 410) {
            await repo.deletePushSubscription(sub.endpoint);
            pruned += 1;
          }
          return;
        }
      }
    })
  );

  if (!deps.sendPush) {
    console.info("[cerquica] Web Push delivery:", {
      delivered,
      total: subs.length,
      pruned,
      durationMs: Date.now() - startedAt,
      statuses,
    });
  }

  return { delivered, total: subs.length, pruned, errors, hasVapid: true };
}

export async function notifyMissYou(
  repo: CerquicaRepository,
  input: {
    frameId?: string;
    reactionId?: string;
    senderName: string;
    recipientLabel: string;
    fromMember?: string | null;
    caption?: string | null;
  },
  deps: NotificationDeps = {}
): Promise<{ notified: boolean; throttled: boolean; delivered: number; total: number }> {
  const claimTime = deps.now ?? new Date();
  const claimed = await repo.tryClaimPushSlot(PUSH_COOLDOWN_SECONDS, claimTime, input.frameId);
  if (!claimed) {
    return { notified: false, throttled: true, delivered: 0, total: 0 };
  }

  const who = input.fromMember?.trim();
  const title = who
    ? `${who} te extraña ❤️`
    : `Desde ${input.recipientLabel} te extrañan ❤️`;
  const body = input.caption?.trim()
    ? `Estaban mirando: "${input.caption.trim().slice(0, 90)}"`
    : `Alguien acaba de pensar en ti frente al marco de ${input.recipientLabel}.`;
  const payload = JSON.stringify({
    title,
    body,
    url: "/enviar",
    ...(input.reactionId ? { tag: `miss-you-${input.reactionId}` } : {}),
  });

  const subs = input.frameId
    ? await repo.listPushSubscriptionsForFrame(input.frameId)
    : await repo.listPushSubscriptions();
  const result = await deliverToSubscriptions(repo, subs, payload, deps);
  if (result.delivered === 0) {
    await repo.resetPushSlot(claimTime, input.frameId);
  }
  return {
    notified: result.delivered > 0,
    throttled: false,
    delivered: result.delivered,
    total: result.total,
  };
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
