import {
  BroadcastChannel,
  BroadcastRecipientStatus,
  BroadcastStatus,
  WhatsappMessageType,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  dataUriToAttachment,
  injectSignatureIntoHtml,
  plainTextToHtml,
  sendMail,
  stripHtmlToText,
} from "@/lib/mailer";
import {
  checkEvolutionWhatsappNumber,
  normalizeEvolutionInstanceName,
  sendEvolutionMessage,
} from "@/lib/evolutionApi";
import { renderBroadcastText } from "@/lib/broadcastUtils";

const ALMATY_OFFSET_HOURS = 5;
const MAX_CONSECUTIVE_ERRORS = 5;
const SCHEDULER_INTERVAL_MS = 30_000;

const globalState = globalThis as typeof globalThis & {
  __damaBroadcastRunners?: Set<string>;
  __damaBroadcastStopFlags?: Set<string>;
  __damaBroadcastSchedulerStarted?: boolean;
};

function getRunners(): Set<string> {
  if (!globalState.__damaBroadcastRunners) {
    globalState.__damaBroadcastRunners = new Set<string>();
  }
  return globalState.__damaBroadcastRunners;
}

function getStopFlags(): Set<string> {
  if (!globalState.__damaBroadcastStopFlags) {
    globalState.__damaBroadcastStopFlags = new Set<string>();
  }
  return globalState.__damaBroadcastStopFlags;
}

function randomInt(min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

export function getAlmatyDateInfo(now: Date = new Date()): {
  hour: number;
  dateKey: string;
} {
  const shifted = new Date(now.getTime() + ALMATY_OFFSET_HOURS * 3600_000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return {
    hour: shifted.getUTCHours(),
    dateKey: `${yyyy}-${mm}-${dd}`,
  };
}

function getNextWorkWindowUtc(workHoursStart: number, nextDay: boolean): Date {
  const now = new Date();
  const shifted = new Date(now.getTime() + ALMATY_OFFSET_HOURS * 3600_000);
  const target = new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() + (nextDay ? 1 : 0),
      Math.max(0, Math.min(23, workHoursStart)),
      randomInt(1, 5),
      0
    )
  );
  // Обратно из UTC+5 в UTC
  return new Date(target.getTime() - ALMATY_OFFSET_HOURS * 3600_000);
}

/**
 * Сон чанками по 2 секунды с быстрой реакцией на флаг остановки или изменение статуса в БД.
 */
async function interruptibleSleep(campaignId: string, durationMs: number): Promise<boolean> {
  const stopFlags = getStopFlags();
  const endAt = Date.now() + Math.max(0, durationMs);

  while (Date.now() < endAt) {
    if (stopFlags.has(campaignId)) {
      return false;
    }
    const chunk = Math.min(2000, endAt - Date.now());
    await new Promise((resolve) => setTimeout(resolve, chunk));
  }

  return !stopFlags.has(campaignId);
}

export function requestStopBroadcastCampaign(campaignId: string) {
  getStopFlags().add(campaignId);
}

async function resolveActiveWhatsappInstance() {
  const instances = await prisma.whatsappInstance.findMany({
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
  });

  const preferred =
    instances.find((i) => i.isDefault && i.status === "CONNECTED" && i.apiUrl && i.apiKey) ||
    instances.find((i) => i.status === "CONNECTED" && i.apiUrl && i.apiKey) ||
    instances.find((i) => i.apiUrl && i.apiKey);

  return preferred || null;
}

function normalizePhoneToJid(phone: string): string {
  let digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("8")) {
    digits = "7" + digits.slice(1);
  }
  return `${digits}@s.whatsapp.net`;
}

async function runCampaignLoop(campaignId: string) {
  const runners = getRunners();
  const stopFlags = getStopFlags();
  stopFlags.delete(campaignId);

  let consecutiveErrors = 0;
  let sentInBatch = 0;

  try {
    const campaign = await prisma.broadcastCampaign.findUnique({
      where: { id: campaignId },
      include: { signature: true },
    });

    if (!campaign) return;

    await prisma.broadcastCampaign.update({
      where: { id: campaignId },
      data: {
        status: BroadcastStatus.RUNNING,
        startedAt: campaign.startedAt || new Date(),
        lastError: null,
      },
    });

    while (true) {
      if (stopFlags.has(campaignId)) {
        break;
      }

      const fresh = await prisma.broadcastCampaign.findUnique({
        where: { id: campaignId },
        include: { signature: true },
      });

      if (!fresh || fresh.status !== BroadcastStatus.RUNNING) {
        break;
      }

      const pendingRecipient = await prisma.broadcastRecipient.findFirst({
        where: {
          campaignId,
          status: BroadcastRecipientStatus.PENDING,
        },
        orderBy: { createdAt: "asc" },
      });

      if (!pendingRecipient) {
        await prisma.broadcastCampaign.update({
          where: { id: campaignId },
          data: {
            status: BroadcastStatus.COMPLETED,
            completedAt: new Date(),
            lastError: null,
          },
        });
        break;
      }

      // Проверка рабочих часов (Asia/Almaty)
      const { hour, dateKey } = getAlmatyDateInfo();
      const sentToday = fresh.sentTodayDate === dateKey ? fresh.sentTodayCount : 0;

      if (fresh.respectWorkHours) {
        const startH = fresh.workHoursStart ?? 9;
        const endH = fresh.workHoursEnd ?? 20;
        const outsideHours =
          startH < endH ? hour < startH || hour >= endH : hour < startH && hour >= endH;

        if (outsideHours) {
          const nextDay = hour >= endH;
          const nextWindow = getNextWorkWindowUtc(startH, nextDay);
          await prisma.broadcastCampaign.update({
            where: { id: campaignId },
            data: {
              status: BroadcastStatus.SCHEDULED,
              scheduledAt: nextWindow,
              lastError: `Вне рабочих часов (${startH}:00–${endH}:00). Автопродолжение в ${String(startH).padStart(2, "0")}:00.`,
            },
          });
          break;
        }
      }

      // Проверка дневного лимита
      if (fresh.dailyLimit > 0 && sentToday >= fresh.dailyLimit) {
        const nextWindow = getNextWorkWindowUtc(fresh.workHoursStart ?? 9, true);
        await prisma.broadcastCampaign.update({
          where: { id: campaignId },
          data: {
            status: BroadcastStatus.SCHEDULED,
            scheduledAt: nextWindow,
            lastError: `Достигнут дневной лимит (${sentToday}/${fresh.dailyLimit}). Автопродолжение завтра.`,
          },
        });
        break;
      }

      const vars = {
        name: pendingRecipient.contactName,
        company: pendingRecipient.companyName,
      };

      if (fresh.channel === BroadcastChannel.WHATSAPP) {
        const instance = await resolveActiveWhatsappInstance();
        if (!instance || !instance.apiUrl || !instance.apiKey) {
          await prisma.broadcastCampaign.update({
            where: { id: campaignId },
            data: {
              status: BroadcastStatus.PAUSED,
              lastError: "Нет подключенного WhatsApp инстанса (Evolution API).",
            },
          });
          break;
        }

        const instanceName = normalizeEvolutionInstanceName(instance.name, instance.id);

        // Предварительная проверка наличия WhatsApp у номера
        if (fresh.checkWhatsappBeforeSend) {
          const checkRes = await checkEvolutionWhatsappNumber({
            apiUrl: instance.apiUrl,
            apiKey: instance.apiKey,
            instanceName,
            phone: pendingRecipient.destination,
          });

          if (checkRes.ok && checkRes.exists === false) {
            await prisma.broadcastRecipient.update({
              where: { id: pendingRecipient.id },
              data: {
                status: BroadcastRecipientStatus.SKIPPED,
                error: "Номер не зарегистрирован в WhatsApp",
              },
            });
            await prisma.broadcastCampaign.update({
              where: { id: campaignId },
              data: { skippedCount: { increment: 1 } },
            });
            await interruptibleSleep(campaignId, randomInt(2000, 4000));
            continue;
          }
        }

        // Небольшая пауза «человек набирает текст» перед отправкой
        if (fresh.humanMode) {
          const ok = await interruptibleSleep(campaignId, randomInt(1500, 3500));
          if (!ok) break;
        }

        const personalizedText = renderBroadcastText(fresh.bodyText || "", vars);
        const hasImage = Boolean(fresh.imageUrl && fresh.imageUrl.trim());
        const sendRes = await sendEvolutionMessage({
          apiUrl: instance.apiUrl,
          apiKey: instance.apiKey,
          instanceName,
          to: pendingRecipient.destination,
          messageType: hasImage ? WhatsappMessageType.IMAGE : WhatsappMessageType.TEXT,
          textContent: personalizedText,
          mediaUrl: hasImage ? fresh.imageUrl || undefined : undefined,
          fileName: hasImage ? fresh.imageFileName || "broadcast.jpg" : undefined,
        });

        if (sendRes.ok) {
          consecutiveErrors = 0;
          sentInBatch += 1;

          await prisma.broadcastRecipient.update({
            where: { id: pendingRecipient.id },
            data: {
              status: BroadcastRecipientStatus.SENT,
              sentAt: new Date(),
              error: null,
            },
          });

          await prisma.broadcastCampaign.update({
            where: { id: campaignId },
            data: {
              sentCount: { increment: 1 },
              sentTodayCount: sentToday + 1,
              sentTodayDate: dateKey,
            },
          });

          // Лог в историю WhatsApp и заметки контакта
          try {
            const remoteJid = normalizePhoneToJid(pendingRecipient.destination);
            await prisma.whatsappMessage.create({
              data: {
                instanceId: instance.id,
                contactId: pendingRecipient.contactId || null,
                remoteJid,
                fromMe: true,
                senderName: "Рассылка CRM",
                messageType: hasImage ? WhatsappMessageType.IMAGE : WhatsappMessageType.TEXT,
                textContent: personalizedText || null,
                mediaUrl: hasImage ? fresh.imageUrl || null : null,
                fileName: hasImage ? fresh.imageFileName || "broadcast.jpg" : null,
                timestamp: new Date(),
              },
            });

            if (pendingRecipient.contactId) {
              const preview =
                personalizedText.length > 180
                  ? `${personalizedText.slice(0, 180)}...`
                  : personalizedText;
              await prisma.contactNote.create({
                data: {
                  contactId: pendingRecipient.contactId,
                  authorId: fresh.createdById,
                  content: `WhatsApp-рассылка «${fresh.name}»${hasImage ? " [+изображение]" : ""}: ${preview}`,
                },
              });
            }
          } catch (logErr) {
            console.error("[BroadcastRunner] WA history log error:", logErr);
          }
        } else {
          consecutiveErrors += 1;
          await prisma.broadcastRecipient.update({
            where: { id: pendingRecipient.id },
            data: {
              status: BroadcastRecipientStatus.FAILED,
              error: sendRes.error || "Ошибка отправки WhatsApp",
            },
          });
          await prisma.broadcastCampaign.update({
            where: { id: campaignId },
            data: {
              failedCount: { increment: 1 },
              lastError: sendRes.error || "Ошибка отправки WhatsApp",
            },
          });

          if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
            await prisma.broadcastCampaign.update({
              where: { id: campaignId },
              data: {
                status: BroadcastStatus.PAUSED,
                lastError: `Автопауза после ${MAX_CONSECUTIVE_ERRORS} ошибок подряд: ${sendRes.error || "проверьте соединение WhatsApp"}`,
              },
            });
            break;
          }
        }
      } else {
        // ================= EMAIL CHANNEL (Zoho SMTP) =================
        const subject = renderBroadcastText(fresh.subject || fresh.name, vars);
        const signatureHtml = fresh.signature?.htmlContent || "";
        const attachments = [];

        let bodyHtml = "";
        let bodyText = "";

        if (fresh.isHtmlMode && fresh.bodyHtml && fresh.bodyHtml.trim()) {
          bodyHtml = renderBroadcastText(fresh.bodyHtml, vars);
          bodyText = stripHtmlToText(bodyHtml);
        } else {
          const personalized = renderBroadcastText(fresh.bodyText || "", vars);
          bodyText = personalized;
          bodyHtml = plainTextToHtml(personalized);
        }

        if (fresh.imageUrl && fresh.imageUrl.trim()) {
          const inlineCid = "broadcast-image";
          const att = dataUriToAttachment(
            fresh.imageUrl,
            fresh.imageFileName || "image.jpg",
            inlineCid
          );
          if (att) {
            attachments.push(att);
            if (!bodyHtml.includes(`cid:${inlineCid}`)) {
              const imgTag = `<div style="margin:16px 0;"><img src="cid:${inlineCid}" alt="" style="max-width:100%;height:auto;border-radius:8px;display:block;"/></div>`;
              if (/<\/body\s*>/i.test(bodyHtml)) {
                bodyHtml = bodyHtml.replace(/<\/body\s*>/i, `${imgTag}</body>`);
              } else {
                bodyHtml = `${bodyHtml}${imgTag}`;
              }
            }
          } else if (/^https?:\/\//i.test(fresh.imageUrl.trim())) {
            const safeUrl = fresh.imageUrl.trim();
            if (!bodyHtml.includes(safeUrl)) {
              const imgTag = `<div style="margin:16px 0;"><img src="${safeUrl}" alt="" style="max-width:100%;height:auto;border-radius:8px;display:block;"/></div>`;
              if (/<\/body\s*>/i.test(bodyHtml)) {
                bodyHtml = bodyHtml.replace(/<\/body\s*>/i, `${imgTag}</body>`);
              } else {
                bodyHtml = `${bodyHtml}${imgTag}`;
              }
            }
          }
        }

        if (signatureHtml) {
          bodyHtml = injectSignatureIntoHtml(bodyHtml, signatureHtml);
          const sigText = fresh.signature?.textContent || stripHtmlToText(signatureHtml);
          if (sigText) {
            bodyText = `${bodyText}\n\n--\n${sigText}`.trim();
          }
        }

        const sendRes = await sendMail({
          to: pendingRecipient.destination,
          subject,
          html: bodyHtml,
          text: bodyText,
          attachments: attachments.length > 0 ? attachments : undefined,
          headers: {
            "X-Mailer": "DAMA CRM",
          },
        });

        if (sendRes.sent) {
          consecutiveErrors = 0;
          sentInBatch += 1;

          await prisma.broadcastRecipient.update({
            where: { id: pendingRecipient.id },
            data: {
              status: BroadcastRecipientStatus.SENT,
              sentAt: new Date(),
              error: null,
            },
          });

          await prisma.broadcastCampaign.update({
            where: { id: campaignId },
            data: {
              sentCount: { increment: 1 },
              sentTodayCount: sentToday + 1,
              sentTodayDate: dateKey,
            },
          });

          if (pendingRecipient.contactId) {
            try {
              await prisma.contactNote.create({
                data: {
                  contactId: pendingRecipient.contactId,
                  authorId: fresh.createdById,
                  content: `Email-рассылка «${fresh.name}» (${pendingRecipient.destination}) | Тема: «${subject}»`,
                },
              });
            } catch (logErr) {
              console.error("[BroadcastRunner] Email note log error:", logErr);
            }
          }
        } else {
          consecutiveErrors += 1;
          await prisma.broadcastRecipient.update({
            where: { id: pendingRecipient.id },
            data: {
              status: BroadcastRecipientStatus.FAILED,
              error: sendRes.error || "Ошибка отправки Email",
            },
          });
          await prisma.broadcastCampaign.update({
            where: { id: campaignId },
            data: {
              failedCount: { increment: 1 },
              lastError: sendRes.error || "Ошибка отправки Email",
            },
          });

          if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
            await prisma.broadcastCampaign.update({
              where: { id: campaignId },
              data: {
                status: BroadcastStatus.PAUSED,
                lastError: `Автопауза после ${MAX_CONSECUTIVE_ERRORS} ошибок подряд: ${sendRes.error || "проверьте настройки Zoho SMTP"}`,
              },
            });
            break;
          }
        }
      }

      // Проверяем, остались ли ещё PENDING получатели перед ожиданием
      const remaining = await prisma.broadcastRecipient.count({
        where: { campaignId, status: BroadcastRecipientStatus.PENDING },
      });

      if (remaining === 0) {
        await prisma.broadcastCampaign.update({
          where: { id: campaignId },
          data: {
            status: BroadcastStatus.COMPLETED,
            completedAt: new Date(),
            lastError: null,
          },
        });
        break;
      }

      // Имитация ручной рассылки человеком: случайная пауза + длинный перерыв после пачки
      let sleepMs: number;
      if (fresh.humanMode) {
        const minSec = Math.max(5, fresh.minDelaySec || 15);
        const maxSec = Math.max(minSec, fresh.maxDelaySec || minSec + 15);
        sleepMs = randomInt(minSec, maxSec) * 1000;

        if (fresh.batchSize > 0 && sentInBatch >= fresh.batchSize && fresh.batchPauseMin > 0) {
          sentInBatch = 0;
          const basePauseMs = fresh.batchPauseMin * 60 * 1000;
          const jitter = randomInt(-15, 15) / 100;
          sleepMs = Math.max(30_000, Math.round(basePauseMs * (1 + jitter)));
        }
      } else {
        sleepMs = randomInt(3000, 5000);
      }

      const keepGoing = await interruptibleSleep(campaignId, sleepMs);
      if (!keepGoing) break;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Неизвестная ошибка рассылки";
    console.error(`[BroadcastRunner] Campaign ${campaignId} crashed:`, err);
    try {
      await prisma.broadcastCampaign.update({
        where: { id: campaignId },
        data: {
          status: BroadcastStatus.PAUSED,
          lastError: message,
        },
      });
    } catch {
      // ignore
    }
  } finally {
    runners.delete(campaignId);
    stopFlags.delete(campaignId);
  }
}

export function startBroadcastCampaign(campaignId: string): { started: boolean } {
  ensureBroadcastSchedulerStarted();
  const runners = getRunners();
  if (runners.has(campaignId)) {
    return { started: false };
  }
  runners.add(campaignId);

  // Запускаем фоново без блокировки HTTP-ответа
  setTimeout(() => {
    void runCampaignLoop(campaignId);
  }, 50);

  return { started: true };
}

export async function tickScheduledBroadcasts(): Promise<string[]> {
  const startedIds: string[] = [];
  const runners = getRunners();
  const now = new Date();

  try {
    const dueCampaigns = await prisma.broadcastCampaign.findMany({
      where: {
        OR: [
          {
            status: BroadcastStatus.SCHEDULED,
            scheduledAt: { lte: now },
          },
          {
            status: BroadcastStatus.RUNNING,
          },
        ],
      },
      select: { id: true, status: true },
    });

    for (const c of dueCampaigns) {
      if (!runners.has(c.id)) {
        const res = startBroadcastCampaign(c.id);
        if (res.started) startedIds.push(c.id);
      }
    }
  } catch (err) {
    console.error("[BroadcastScheduler] tick error:", err);
  }

  return startedIds;
}

export function ensureBroadcastSchedulerStarted() {
  if (globalState.__damaBroadcastSchedulerStarted) return;
  globalState.__damaBroadcastSchedulerStarted = true;

  // Первый тик при старте процесса (восстановит зависшие RUNNING кампании)
  setTimeout(() => {
    void tickScheduledBroadcasts();
  }, 5000);

  const timer = setInterval(() => {
    void tickScheduledBroadcasts();
  }, SCHEDULER_INTERVAL_MS);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}
