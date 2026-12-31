import nodemailer from "nodemailer";
import { prisma } from "@/lib/prisma";

export interface ResolvedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
}

export interface MailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
  cid?: string;
  encoding?: string;
}

/**
 * Получает актуальные настройки SMTP из базы данных (приоритетно)
 * или из переменных окружения (.env).
 */
export async function getActiveSmtpConfig(): Promise<ResolvedSmtpConfig | null> {
  const dbSmtp = await prisma.smtpSetting.findFirst();

  if (dbSmtp && dbSmtp.enabled && dbSmtp.host && dbSmtp.user && dbSmtp.password) {
    return {
      host: dbSmtp.host.trim(),
      port: dbSmtp.port || 465,
      secure: dbSmtp.port === 465 ? true : dbSmtp.secure,
      user: dbSmtp.user.trim(),
      pass: dbSmtp.password,
      fromEmail: (dbSmtp.fromEmail || dbSmtp.user).trim(),
      fromName: dbSmtp.fromName?.trim() || "DAMA CRM",
    };
  }

  const envHost = process.env.SMTP_HOST;
  const envUser = process.env.SMTP_USER;
  const envPass = process.env.SMTP_PASS;

  if (envHost && envUser && envPass) {
    const port = parseInt(process.env.SMTP_PORT || "465", 10);
    return {
      host: envHost.trim(),
      port,
      secure: port === 465 || process.env.SMTP_SECURE === "true",
      user: envUser.trim(),
      pass: envPass,
      fromEmail: (process.env.SMTP_FROM || envUser).trim(),
      fromName: process.env.SMTP_FROM_NAME || "DAMA CRM",
    };
  }

  return null;
}

/**
 * Преобразует HTML в чистый plain-text fallback для лучшей доставляемости писем (Zoho / анти-спам).
 */
export function stripHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Аккуратно вставляет фирменную подпись в HTML-письмо.
 * Если это полный HTML-документ с </body>, подпись добавляется перед </body>,
 * сохраняя <head>, <style>, шрифты и верстку.
 */
export function injectSignatureIntoHtml(bodyHtml: string, signatureHtml: string): string {
  const sig = (signatureHtml || "").trim();
  if (!sig) return bodyHtml;

  const block = `\n<div class="crm-signature" style="margin-top:20px;padding-top:12px;border-top:1px solid #e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:13px;line-height:1.5;color:#334155;">${sig}</div>\n`;

  if (/<\/body\s*>/i.test(bodyHtml)) {
    return bodyHtml.replace(/<\/body\s*>/i, `${block}</body>`);
  }
  return `${bodyHtml}${block}`;
}

/**
 * Конвертирует data URI (data:image/...;base64,...) в объект вложения для nodemailer.
 */
export function dataUriToAttachment(
  dataUri: string,
  fallbackName: string,
  cid?: string
): MailAttachment | null {
  if (!dataUri || !dataUri.trim()) return null;
  const match = dataUri.trim().match(/^data:([^,;]+)(?:;[^,]+)*;base64,([\s\S]+)$/);
  if (!match) return null;

  const contentType = match[1].trim() || "image/jpeg";
  const base64Data = match[2].replace(/\s+/g, "");
  const ext = contentType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "jpg";
  const filename = fallbackName || `image.${ext}`;

  return {
    filename,
    content: Buffer.from(base64Data, "base64"),
    contentType,
    ...(cid ? { cid } : {}),
  };
}

/**
 * Преобразует plain text в безопасный читаемый HTML.
 */
export function plainTextToHtml(text: string): string {
  const escaped = escapeHtml(text || "");
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:14px;line-height:1.6;color:#1e293b;">${escaped.replace(/\n/g, "<br/>")}</div>`;
}

/**
 * Отправка произвольного письма через активный SMTP-транспорт (поддержка Zoho SMTP, HTML, CC/BCC, вложений).
 */
export async function sendMail(params: {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: MailAttachment[];
  headers?: Record<string, string>;
  configOverride?: ResolvedSmtpConfig;
}): Promise<{ sent: boolean; messageId?: string; error?: string }> {
  const config = params.configOverride || (await getActiveSmtpConfig());

  if (!config) {
    return { sent: false, error: "Почтовый сервер (SMTP) не настроен" };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });

    const effectiveFromEmail = config.fromEmail || config.user;
    const safeName = config.fromName.replace(/"/g, "'");
    const textFallback =
      params.text && params.text.trim().length > 0
        ? params.text
        : stripHtmlToText(params.html);

    const info = await transporter.sendMail({
      from: `"${safeName}" <${effectiveFromEmail}>`,
      to: params.to,
      cc: params.cc,
      bcc: params.bcc,
      replyTo: params.replyTo || effectiveFromEmail,
      subject: params.subject,
      text: textFallback,
      html: params.html,
      attachments: params.attachments,
      headers: params.headers,
    });

    return { sent: true, messageId: info?.messageId };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Ошибка отправки письма";
    console.error("[DAMA CRM Mailer] SMTP Error:", msg);
    return { sent: false, error: msg };
  }
}

/**
 * Отправка письма с одноразовой ссылкой для сброса пароля.
 */
export async function sendPasswordResetEmail(params: {
  toEmail: string;
  userName: string;
  loginEmail: string;
  resetUrl: string;
}) {
  const { toEmail, userName, loginEmail, resetUrl } = params;

  const subject = "Восстановление пароля — DAMA CRM";
  const text = [
    `Здравствуйте, ${userName}!`,
    "",
    `Мы получили запрос на сброс пароля для вашей учетной записи (${loginEmail}) в DAMA CRM.`,
    "Чтобы задать новый пароль, перейдите по ссылке (действительна 1 час):",
    resetUrl,
    "",
    "Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо.",
  ].join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #f8fafc; border-radius: 16px;">
      <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
        <h2 style="margin: 0 0 12px; color: #0f172a; font-size: 20px;">Восстановление пароля в DAMA CRM</h2>
        <p style="color: #334155; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
          Здравствуйте, <strong>${escapeHtml(userName)}</strong>!<br/>
          Был запрошен сброс пароля для аккаунта <strong>${escapeHtml(loginEmail)}</strong>.
        </p>
        <p style="margin: 24px 0;">
          <a href="${escapeHtml(resetUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 10px;">
            Задать новый пароль
          </a>
        </p>
        <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0 0 12px;">
          Ссылка действительна в течение <strong>1 часа</strong> и может быть использована только один раз.<br/>
          Если кнопка не нажимается, скопируйте ссылку в браузер:
        </p>
        <p style="background: #f1f5f9; padding: 10px 12px; border-radius: 8px; font-size: 11px; color: #475569; word-break: break-all; margin: 0 0 16px;">
          ${escapeHtml(resetUrl)}
        </p>
        <p style="color: #94a3b8; font-size: 12px; margin: 0;">
          Если вы не отправляли этот запрос, просто проигнорируйте это письмо.
        </p>
      </div>
    </div>
  `;

  return sendMail({ to: toEmail, subject, text, html });
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
