import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";

export interface GoogleCalendarStoredConfig {
  webhookUrl: string;
  webhookSecret: string;
  calendarId?: string;
}

export interface GoogleCalendarEventInput {
  summary: string;
  description?: string;
  startDate: Date;
  durationMinutes?: number;
  timeZone?: string;
}

export interface GoogleCalendarSyncResult {
  ok: boolean;
  eventId?: string;
  htmlLink?: string;
  notConfigured?: boolean;
  error?: string;
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/**
 * Создаёт событие в Google Календаре через Apps Script Web App Webhook
 * (GOOGLE_CALENDAR_WEBHOOK_URL + опциональный GOOGLE_CALENDAR_WEBHOOK_SECRET).
 */
async function createEventViaWebhook(params: {
  webhookUrl: string;
  secret?: string;
  calendarId?: string;
  summary: string;
  description: string;
  startIso: string;
  endIso: string;
  timeZone: string;
}): Promise<GoogleCalendarSyncResult> {
  try {
    const res = await fetch(params.webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        secret: params.secret || "",
        calendarId: params.calendarId || "primary",
        summary: params.summary,
        description: params.description,
        startIso: params.startIso,
        endIso: params.endIso,
        timeZone: params.timeZone,
      }),
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });

    const text = await res.text();
    const trimmed = text.trim();

    // Google Apps Script returns an HTML login/error page if access is not set to "Anyone"
    if (trimmed.startsWith("<!DOCTYPE") || trimmed.startsWith("<html")) {
      return {
        ok: false,
        error:
          "Google Apps Script вернул HTML-страницу входа. В настройках развёртывания Apps Script выберите «У кого есть доступ: Все» (Anyone) и создайте новое развёртывание.",
      };
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = trimmed ? (JSON.parse(trimmed) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      return {
        ok: false,
        error:
          (parsed?.error as string) ||
          `Google Calendar Webhook вернул HTTP ${res.status}`,
      };
    }

    if (parsed && parsed.ok === false) {
      return {
        ok: false,
        error: String(parsed.error || "Ошибка создания события в Google Календаре"),
      };
    }

    return {
      ok: true,
      eventId: typeof parsed?.eventId === "string" ? parsed.eventId : undefined,
      htmlLink: typeof parsed?.htmlLink === "string" ? parsed.htmlLink : undefined,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Ошибка сети Google Calendar Webhook: ${err.message}`
          : "Ошибка сети Google Calendar Webhook",
    };
  }
}

/**
 * Создаёт событие напрямую через Google Calendar API v3 с помощью Service Account (JWT RS256).
 */
async function createEventViaServiceAccount(params: {
  clientEmail: string;
  privateKey: string;
  calendarId: string;
  summary: string;
  description: string;
  startIso: string;
  endIso: string;
  timeZone: string;
}): Promise<GoogleCalendarSyncResult> {
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: params.clientEmail,
        scope: "https://www.googleapis.com/auth/calendar.events",
        aud: "https://oauth2.googleapis.com/token",
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );

    const unsignedToken = `${header}.${claimSet}`;
    const normalizedKey = params.privateKey.replace(/\\n/g, "\n");
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(unsignedToken);
    signer.end();
    const signature = base64UrlEncode(signer.sign(normalizedKey));
    const assertion = `${unsignedToken}.${signature}`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(10000),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!tokenRes.ok || typeof tokenJson.access_token !== "string") {
      return {
        ok: false,
        error:
          String(tokenJson.error_description || tokenJson.error || "") ||
          `Не удалось получить OAuth токен Google (HTTP ${tokenRes.status})`,
      };
    }

    const encodedCalId = encodeURIComponent(params.calendarId);
    const eventRes = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodedCalId}/events`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          summary: params.summary,
          description: params.description,
          start: {
            dateTime: params.startIso,
            timeZone: params.timeZone,
          },
          end: {
            dateTime: params.endIso,
            timeZone: params.timeZone,
          },
          reminders: {
            useDefault: true,
          },
        }),
        signal: AbortSignal.timeout(10000),
      }
    );

    const eventJson = (await eventRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!eventRes.ok) {
      const errObj = eventJson.error as Record<string, unknown> | undefined;
      return {
        ok: false,
        error:
          String(errObj?.message || "") ||
          `Google Calendar API вернул HTTP ${eventRes.status}`,
      };
    }

    return {
      ok: true,
      eventId: typeof eventJson.id === "string" ? eventJson.id : undefined,
      htmlLink: typeof eventJson.htmlLink === "string" ? eventJson.htmlLink : undefined,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Ошибка Google Calendar API: ${err.message}`
          : "Ошибка Google Calendar API",
    };
  }
}

export function isGoogleCalendarAutoSyncConfigured(): boolean {
  const webhookUrl = (process.env.GOOGLE_CALENDAR_WEBHOOK_URL || "").trim();
  if (webhookUrl) return true;

  const email = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
  const key = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").trim();
  const calId = (process.env.GOOGLE_CALENDAR_ID || "").trim();
  return Boolean(email && key && calId);
}

export async function getStoredGoogleCalendarConfig(): Promise<GoogleCalendarStoredConfig | null> {
  try {
    const inst =
      (await prisma.whatsappInstance.findFirst({
        where: { isDefault: true },
        select: { googleCalendarConfig: true },
      })) ||
      (await prisma.whatsappInstance.findFirst({
        select: { googleCalendarConfig: true },
      }));

    const raw = inst?.googleCalendarConfig;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      const webhookUrl = typeof obj.webhookUrl === "string" ? obj.webhookUrl.trim() : "";
      const webhookSecret = typeof obj.webhookSecret === "string" ? obj.webhookSecret.trim() : "";
      const calendarId = typeof obj.calendarId === "string" ? obj.calendarId.trim() : "primary";
      if (webhookUrl) {
        return { webhookUrl, webhookSecret, calendarId };
      }
    }
  } catch {
    // Fallback to env vars
  }
  return null;
}

export async function createGoogleCalendarEventForTask(
  input: GoogleCalendarEventInput
): Promise<GoogleCalendarSyncResult> {
  const start = new Date(input.startDate);
  if (isNaN(start.getTime())) {
    return { ok: false, error: "Некорректная дата задачи" };
  }

  const durationMin = input.durationMinutes ?? 30;
  const end = new Date(start.getTime() + durationMin * 60 * 1000);
  const timeZone = input.timeZone || "Asia/Almaty";
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const description = input.description || "";

  // Способ 1: Google Apps Script Web App Webhook (из Настроек CRM в БД или из .env)
  const stored = await getStoredGoogleCalendarConfig();
  const webhookUrl = stored?.webhookUrl || (process.env.GOOGLE_CALENDAR_WEBHOOK_URL || "").trim();
  if (webhookUrl) {
    return createEventViaWebhook({
      webhookUrl,
      secret:
        stored?.webhookSecret || (process.env.GOOGLE_CALENDAR_WEBHOOK_SECRET || "").trim(),
      calendarId:
        stored?.calendarId || (process.env.GOOGLE_CALENDAR_ID || "").trim() || "primary",
      summary: input.summary,
      description,
      startIso,
      endIso,
      timeZone,
    });
  }

  // Способ 2: Прямой Google Calendar API v3 через Service Account
  const saEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
  const saKey = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").trim();
  const calId = (process.env.GOOGLE_CALENDAR_ID || "").trim();

  if (saEmail && saKey && calId) {
    return createEventViaServiceAccount({
      clientEmail: saEmail,
      privateKey: saKey,
      calendarId: calId,
      summary: input.summary,
      description,
      startIso,
      endIso,
      timeZone,
    });
  }

  return {
    ok: false,
    notConfigured: true,
    error:
      "Google Календарь ещё не подключен — откройте Настройки → Google Календарь и вставьте URL вебхука.",
  };
}
