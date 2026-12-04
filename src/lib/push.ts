import * as webpush from "web-push";
import { prisma } from "@/lib/prisma";

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export interface SendPushResult {
  configured: boolean;
  total: number;
  sent: number;
  removed: number;
  failed: number;
  error?: string;
}

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:admin@crm.local").trim();

  if (!publicKey || !privateKey) {
    return false;
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }

  return true;
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim() &&
      (process.env.VAPID_PRIVATE_KEY || "").trim()
  );
}

export async function sendPushToUser(
  userId: string,
  payload: PushPayload
): Promise<SendPushResult> {
  if (!userId) {
    return { configured: isWebPushConfigured(), total: 0, sent: 0, removed: 0, failed: 0 };
  }

  if (!ensureVapidConfigured()) {
    console.warn("[WebPush] VAPID keys are not configured. Skipping push delivery.");
    return {
      configured: false,
      total: 0,
      sent: 0,
      removed: 0,
      failed: 0,
      error: "VAPID-ключи не настроены на сервере",
    };
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
  });

  if (subscriptions.length === 0) {
    return { configured: true, total: 0, sent: 0, removed: 0, failed: 0 };
  }

  const notificationPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/",
    tag: payload.tag || "dama-crm-notification",
    icon: payload.icon || "/icons/icon-192x192.png",
    badge: payload.badge || "/icons/icon-192x192.png",
  });

  let sent = 0;
  let removed = 0;
  let failed = 0;

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          notificationPayload,
          {
            TTL: 60 * 60 * 12, // 12 hours
            urgency: "high",
          }
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : undefined;

        // 410 Gone or 404 Not Found: subscription expired or revoked by Apple/browser
        if (statusCode === 410 || statusCode === 404) {
          try {
            await prisma.pushSubscription.delete({
              where: { id: sub.id },
            });
            removed += 1;
          } catch {
            // Ignore race if already deleted
          }
        } else {
          failed += 1;
          console.error(
            `[WebPush] Failed to deliver push to subscription ${sub.id} (status=${statusCode ?? "unknown"}):`,
            err
          );
        }
      }
    })
  );

  return {
    configured: true,
    total: subscriptions.length,
    sent,
    removed,
    failed,
  };
}
