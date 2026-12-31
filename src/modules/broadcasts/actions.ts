"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import {
  BroadcastChannel,
  BroadcastRecipientStatus,
  BroadcastStatus,
  WhatsappMessageType,
} from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  dataUriToAttachment,
  injectSignatureIntoHtml,
  plainTextToHtml,
  sendMail,
  stripHtmlToText,
} from "@/lib/mailer";
import {
  normalizeEvolutionInstanceName,
  sendEvolutionMessage,
} from "@/lib/evolutionApi";
import {
  BroadcastAudienceFilter,
  DEFAULT_SIGNATURE_HTML,
  DEFAULT_SIGNATURE_NAME,
  DEFAULT_SIGNATURE_TEXT,
  isValidEmailAddress,
  renderBroadcastText,
  resolveBroadcastRecipients,
} from "@/lib/broadcastUtils";
import {
  ensureBroadcastSchedulerStarted,
  requestStopBroadcastCampaign,
  startBroadcastCampaign,
} from "@/lib/broadcastRunner";

async function requireUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    throw new Error("Требуется авторизация");
  }
  return session.user;
}

// ============================================================
// ФИРМЕННЫЕ ПОДПИСИ
// ============================================================

export async function getEmailSignaturesAction() {
  const user = await requireUser();
  let list = await prisma.emailSignature.findMany({
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  if (list.length === 0) {
    const created = await prisma.emailSignature.create({
      data: {
        name: DEFAULT_SIGNATURE_NAME,
        htmlContent: DEFAULT_SIGNATURE_HTML,
        textContent: DEFAULT_SIGNATURE_TEXT,
        isDefault: true,
        createdById: user.id,
      },
    });
    list = [created];
  }

  return list;
}

export async function saveEmailSignatureAction(input: {
  id?: string;
  name: string;
  htmlContent: string;
  textContent?: string;
  isDefault?: boolean;
}) {
  try {
    const user = await requireUser();
    const name = (input.name || "").trim();
    const htmlContent = (input.htmlContent || "").trim();
    const textContent = (input.textContent || "").trim() || stripHtmlToText(htmlContent);

    if (!name) {
      return { success: false, error: "Укажите название подписи" };
    }
    if (!htmlContent) {
      return { success: false, error: "Введите текст или HTML-код подписи" };
    }

    const result = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.emailSignature.count();
      const shouldBeDefault = Boolean(input.isDefault) || existingCount === 0;

      if (shouldBeDefault) {
        await tx.emailSignature.updateMany({
          data: { isDefault: false },
        });
      }

      if (input.id) {
        return tx.emailSignature.update({
          where: { id: input.id },
          data: {
            name,
            htmlContent,
            textContent,
            isDefault: shouldBeDefault,
          },
        });
      }

      return tx.emailSignature.create({
        data: {
          name,
          htmlContent,
          textContent,
          isDefault: shouldBeDefault,
          createdById: user.id,
        },
      });
    });

    revalidatePath("/broadcasts");
    return { success: true, signature: result };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка сохранения подписи",
    };
  }
}

export async function setDefaultEmailSignatureAction(id: string) {
  try {
    await requireUser();
    await prisma.$transaction([
      prisma.emailSignature.updateMany({ data: { isDefault: false } }),
      prisma.emailSignature.update({
        where: { id },
        data: { isDefault: true },
      }),
    ]);
    revalidatePath("/broadcasts");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка обновления подписи",
    };
  }
}

export async function deleteEmailSignatureAction(id: string) {
  try {
    await requireUser();
    const target = await prisma.emailSignature.findUnique({ where: { id } });
    if (!target) {
      return { success: false, error: "Подпись не найдена" };
    }

    await prisma.emailSignature.delete({ where: { id } });

    if (target.isDefault) {
      const next = await prisma.emailSignature.findFirst({
        orderBy: { createdAt: "asc" },
      });
      if (next) {
        await prisma.emailSignature.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }

    revalidatePath("/broadcasts");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления подписи",
    };
  }
}

// ============================================================
// РАССЫЛКИ: АУДИТОРИЯ И КАМПАНИИ
// ============================================================

async function loadAudienceContacts() {
  const rows = await prisma.contact.findMany({
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      company: true,
      tags: true,
      customFields: true,
      assignedToId: true,
      deals: {
        select: { pipelineId: true, stageId: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map((r) => ({
    ...r,
    customFields:
      r.customFields && typeof r.customFields === "object" && !Array.isArray(r.customFields)
        ? (r.customFields as Record<string, unknown>)
        : null,
  }));
}

export async function previewBroadcastAudienceAction(
  channel: BroadcastChannel,
  filter: BroadcastAudienceFilter
) {
  try {
    await requireUser();
    const contacts = await loadAudienceContacts();
    const resolved = resolveBroadcastRecipients(contacts, channel, filter);
    return {
      success: true,
      total: resolved.length,
      sample: resolved.slice(0, 10),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка расчета аудитории",
      total: 0,
      sample: [],
    };
  }
}

export interface SaveBroadcastInput {
  id?: string;
  name: string;
  channel: BroadcastChannel;
  subject?: string | null;
  bodyText?: string | null;
  bodyHtml?: string | null;
  isHtmlMode?: boolean;
  imageUrl?: string | null;
  imageFileName?: string | null;
  signatureId?: string | null;
  scheduledAt?: string | null;
  audienceFilter: BroadcastAudienceFilter;
  humanMode: boolean;
  minDelaySec: number;
  maxDelaySec: number;
  batchSize: number;
  batchPauseMin: number;
  dailyLimit: number;
  respectWorkHours: boolean;
  workHoursStart: number;
  workHoursEnd: number;
  checkWhatsappBeforeSend: boolean;
  launchMode: "DRAFT" | "SCHEDULE" | "NOW";
}

export async function createOrUpdateBroadcastAction(input: SaveBroadcastInput) {
  try {
    const user = await requireUser();
    ensureBroadcastSchedulerStarted();

    const name = (input.name || "").trim();
    if (!name) {
      return { success: false, error: "Укажите название рассылки" };
    }

    if (input.channel === BroadcastChannel.EMAIL) {
      if (!(input.subject || "").trim()) {
        return { success: false, error: "Укажите тему письма для Email-рассылки" };
      }
      const hasContent = input.isHtmlMode
        ? Boolean((input.bodyHtml || "").trim())
        : Boolean((input.bodyText || "").trim() || input.imageUrl);
      if (!hasContent) {
        return { success: false, error: "Заполните текст или HTML-код письма" };
      }
    } else {
      if (!(input.bodyText || "").trim() && !input.imageUrl) {
        return { success: false, error: "Введите текст сообщения или прикрепите картинку" };
      }
    }

    const contacts = await loadAudienceContacts();
    const resolvedRecipients = resolveBroadcastRecipients(
      contacts,
      input.channel,
      input.audienceFilter
    );

    if (input.launchMode !== "DRAFT" && resolvedRecipients.length === 0) {
      return {
        success: false,
        error:
          input.channel === BroadcastChannel.EMAIL
            ? "По выбранным фильтрам нет ни одного контакта с корректным Email"
            : "По выбранным фильтрам нет ни одного контакта с номером телефона",
      };
    }

    let scheduledDate: Date | null = null;
    if (input.launchMode === "SCHEDULE") {
      if (!input.scheduledAt) {
        return { success: false, error: "Выберите дату и время запуска рассылки" };
      }
      const parsed = new Date(input.scheduledAt);
      if (Number.isNaN(parsed.getTime())) {
        return { success: false, error: "Некорректная дата/время запуска" };
      }
      scheduledDate = parsed;
    }

    const minDelaySec = Math.max(5, Math.min(600, Math.round(input.minDelaySec || 15)));
    const maxDelaySec = Math.max(
      minDelaySec,
      Math.min(900, Math.round(input.maxDelaySec || minDelaySec + 15))
    );
    const batchSize = Math.max(1, Math.min(500, Math.round(input.batchSize || 15)));
    const batchPauseMin = Math.max(0, Math.min(120, Math.round(input.batchPauseMin || 5)));
    const dailyLimit = Math.max(1, Math.min(5000, Math.round(input.dailyLimit || 80)));
    const workHoursStart = Math.max(0, Math.min(23, Math.round(input.workHoursStart ?? 9)));
    const workHoursEnd = Math.max(1, Math.min(24, Math.round(input.workHoursEnd ?? 20)));

    const nextStatus: BroadcastStatus =
      input.launchMode === "NOW"
        ? BroadcastStatus.RUNNING
        : input.launchMode === "SCHEDULE"
        ? BroadcastStatus.SCHEDULED
        : BroadcastStatus.DRAFT;

    const existing = input.id
      ? await prisma.broadcastCampaign.findUnique({ where: { id: input.id } })
      : null;

    if (existing && existing.status === BroadcastStatus.RUNNING) {
      return {
        success: false,
        error: "Сначала поставьте рассылку на паузу перед редактированием",
      };
    }

    const commonData = {
      name,
      channel: input.channel,
      subject: input.channel === BroadcastChannel.EMAIL ? (input.subject || "").trim() : null,
      bodyText: input.bodyText ?? null,
      bodyHtml: input.bodyHtml ?? null,
      isHtmlMode: input.channel === BroadcastChannel.EMAIL ? Boolean(input.isHtmlMode) : false,
      imageUrl: input.imageUrl || null,
      imageFileName: input.imageUrl ? input.imageFileName || "image.jpg" : null,
      signatureId: input.channel === BroadcastChannel.EMAIL ? input.signatureId || null : null,
      scheduledAt: scheduledDate,
      audienceFilter: input.audienceFilter as object,
      humanMode: Boolean(input.humanMode),
      minDelaySec,
      maxDelaySec,
      batchSize,
      batchPauseMin,
      dailyLimit,
      respectWorkHours: Boolean(input.respectWorkHours),
      workHoursStart,
      workHoursEnd,
      checkWhatsappBeforeSend:
        input.channel === BroadcastChannel.WHATSAPP
          ? Boolean(input.checkWhatsappBeforeSend)
          : false,
      totalRecipients: resolvedRecipients.length,
      lastError: null,
    };

    const campaign = await prisma.$transaction(async (tx) => {
      let savedId: string;

      if (existing) {
        await tx.broadcastCampaign.update({
          where: { id: existing.id },
          data: {
            ...commonData,
            status: nextStatus,
            sentCount: 0,
            failedCount: 0,
            skippedCount: 0,
            completedAt: null,
            startedAt: input.launchMode === "NOW" ? new Date() : null,
          },
        });
        await tx.broadcastRecipient.deleteMany({ where: { campaignId: existing.id } });
        savedId = existing.id;
      } else {
        const created = await tx.broadcastCampaign.create({
          data: {
            ...commonData,
            status: nextStatus,
            startedAt: input.launchMode === "NOW" ? new Date() : null,
            createdById: user.id,
          },
        });
        savedId = created.id;
      }

      if (resolvedRecipients.length > 0) {
        await tx.broadcastRecipient.createMany({
          data: resolvedRecipients.map((r) => ({
            campaignId: savedId,
            contactId: r.contactId,
            contactName: r.contactName,
            companyName: r.companyName,
            destination: r.destination,
            status: BroadcastRecipientStatus.PENDING,
          })),
        });
      }

      return tx.broadcastCampaign.findUnique({ where: { id: savedId } });
    });

    if (campaign && input.launchMode === "NOW") {
      startBroadcastCampaign(campaign.id);
    }

    revalidatePath("/broadcasts");
    return { success: true, campaignId: campaign?.id };
  } catch (err) {
    console.error("[Broadcasts] save error:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка сохранения рассылки",
    };
  }
}

export async function launchBroadcastAction(campaignId: string) {
  try {
    await requireUser();
    const campaign = await prisma.broadcastCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return { success: false, error: "Рассылка не найдена" };

    const pendingCount = await prisma.broadcastRecipient.count({
      where: { campaignId, status: BroadcastRecipientStatus.PENDING },
    });

    if (pendingCount === 0) {
      return { success: false, error: "Нет получателей в очереди для отправки" };
    }

    await prisma.broadcastCampaign.update({
      where: { id: campaignId },
      data: {
        status: BroadcastStatus.RUNNING,
        startedAt: campaign.startedAt || new Date(),
        lastError: null,
      },
    });

    startBroadcastCampaign(campaignId);
    revalidatePath("/broadcasts");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка запуска рассылки",
    };
  }
}

export async function pauseBroadcastAction(campaignId: string) {
  try {
    await requireUser();
    requestStopBroadcastCampaign(campaignId);
    await prisma.broadcastCampaign.update({
      where: { id: campaignId },
      data: { status: BroadcastStatus.PAUSED },
    });
    revalidatePath("/broadcasts");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка постановки на паузу",
    };
  }
}

export async function cancelBroadcastAction(campaignId: string) {
  try {
    await requireUser();
    requestStopBroadcastCampaign(campaignId);
    await prisma.broadcastCampaign.update({
      where: { id: campaignId },
      data: { status: BroadcastStatus.CANCELLED },
    });
    revalidatePath("/broadcasts");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка отмены рассылки",
    };
  }
}

export async function duplicateBroadcastAction(campaignId: string) {
  try {
    const user = await requireUser();
    const src = await prisma.broadcastCampaign.findUnique({
      where: { id: campaignId },
      include: { recipients: true },
    });
    if (!src) return { success: false, error: "Рассылка не найдена" };

    const copy = await prisma.$transaction(async (tx) => {
      const created = await tx.broadcastCampaign.create({
        data: {
          name: `${src.name} (копия)`,
          channel: src.channel,
          status: BroadcastStatus.DRAFT,
          subject: src.subject,
          bodyText: src.bodyText,
          bodyHtml: src.bodyHtml,
          isHtmlMode: src.isHtmlMode,
          imageUrl: src.imageUrl,
          imageFileName: src.imageFileName,
          signatureId: src.signatureId,
          audienceFilter: (src.audienceFilter || {}) as object,
          humanMode: src.humanMode,
          minDelaySec: src.minDelaySec,
          maxDelaySec: src.maxDelaySec,
          batchSize: src.batchSize,
          batchPauseMin: src.batchPauseMin,
          dailyLimit: src.dailyLimit,
          respectWorkHours: src.respectWorkHours,
          workHoursStart: src.workHoursStart,
          workHoursEnd: src.workHoursEnd,
          checkWhatsappBeforeSend: src.checkWhatsappBeforeSend,
          totalRecipients: src.recipients.length,
          createdById: user.id,
        },
      });

      if (src.recipients.length > 0) {
        await tx.broadcastRecipient.createMany({
          data: src.recipients.map((r) => ({
            campaignId: created.id,
            contactId: r.contactId,
            contactName: r.contactName,
            companyName: r.companyName,
            destination: r.destination,
            status: BroadcastRecipientStatus.PENDING,
          })),
        });
      }

      return created;
    });

    revalidatePath("/broadcasts");
    return { success: true, campaignId: copy.id };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка дублирования рассылки",
    };
  }
}

export async function deleteBroadcastAction(campaignId: string) {
  try {
    await requireUser();
    requestStopBroadcastCampaign(campaignId);
    await prisma.broadcastCampaign.delete({ where: { id: campaignId } });
    revalidatePath("/broadcasts");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления рассылки",
    };
  }
}

export async function getBroadcastDetailAction(campaignId: string) {
  try {
    await requireUser();
    const campaign = await prisma.broadcastCampaign.findUnique({
      where: { id: campaignId },
      include: {
        signature: { select: { id: true, name: true } },
        createdBy: { select: { name: true } },
        recipients: {
          orderBy: [{ sentAt: "desc" }, { createdAt: "asc" }],
          take: 500,
        },
      },
    });
    if (!campaign) return { success: false, error: "Рассылка не найдена" };

    return {
      success: true,
      campaign: {
        id: campaign.id,
        name: campaign.name,
        channel: campaign.channel,
        status: campaign.status,
        subject: campaign.subject,
        totalRecipients: campaign.totalRecipients,
        sentCount: campaign.sentCount,
        failedCount: campaign.failedCount,
        skippedCount: campaign.skippedCount,
        lastError: campaign.lastError,
        scheduledAt: campaign.scheduledAt?.toISOString() || null,
        startedAt: campaign.startedAt?.toISOString() || null,
        completedAt: campaign.completedAt?.toISOString() || null,
        humanMode: campaign.humanMode,
        minDelaySec: campaign.minDelaySec,
        maxDelaySec: campaign.maxDelaySec,
        batchSize: campaign.batchSize,
        batchPauseMin: campaign.batchPauseMin,
        dailyLimit: campaign.dailyLimit,
        sentTodayCount: campaign.sentTodayCount,
      },
      recipients: campaign.recipients.map((r) => ({
        id: r.id,
        contactId: r.contactId,
        contactName: r.contactName,
        companyName: r.companyName,
        destination: r.destination,
        status: r.status,
        sentAt: r.sentAt?.toISOString() || null,
        error: r.error,
      })),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка загрузки деталей",
    };
  }
}

export async function sendTestBroadcastAction(input: {
  channel: BroadcastChannel;
  destination: string;
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
  isHtmlMode?: boolean;
  imageUrl?: string | null;
  imageFileName?: string | null;
  signatureId?: string | null;
}) {
  try {
    await requireUser();
    const dest = (input.destination || "").trim();
    const sampleVars = { name: "Иван (тест)", company: "DA Marketing" };

    if (input.channel === BroadcastChannel.EMAIL) {
      if (!isValidEmailAddress(dest)) {
        return { success: false, error: "Укажите корректный тестовый Email" };
      }

      const subject = `[ТЕСТ] ${renderBroadcastText(input.subject || "Тестовая рассылка", sampleVars)}`;
      let bodyHtml = "";
      let bodyText = "";

      if (input.isHtmlMode && input.bodyHtml?.trim()) {
        bodyHtml = renderBroadcastText(input.bodyHtml, sampleVars);
        bodyText = stripHtmlToText(bodyHtml);
      } else {
        const txt = renderBroadcastText(input.bodyText || "", sampleVars);
        bodyText = txt;
        bodyHtml = plainTextToHtml(txt);
      }

      const attachments = [];
      if (input.imageUrl?.trim()) {
        const inlineCid = "broadcast-image";
        const att = dataUriToAttachment(
          input.imageUrl,
          input.imageFileName || "image.jpg",
          inlineCid
        );
        if (att) {
          attachments.push(att);
          if (!bodyHtml.includes(`cid:${inlineCid}`)) {
            const imgTag = `<div style="margin:16px 0;"><img src="cid:${inlineCid}" alt="" style="max-width:100%;height:auto;border-radius:8px;display:block;"/></div>`;
            bodyHtml = /<\/body\s*>/i.test(bodyHtml)
              ? bodyHtml.replace(/<\/body\s*>/i, `${imgTag}</body>`)
              : `${bodyHtml}${imgTag}`;
          }
        }
      }

      if (input.signatureId) {
        const sig = await prisma.emailSignature.findUnique({
          where: { id: input.signatureId },
        });
        if (sig) {
          bodyHtml = injectSignatureIntoHtml(bodyHtml, sig.htmlContent);
          const sigText = sig.textContent || stripHtmlToText(sig.htmlContent);
          if (sigText) bodyText = `${bodyText}\n\n--\n${sigText}`.trim();
        }
      }

      const res = await sendMail({
        to: dest,
        subject,
        html: bodyHtml,
        text: bodyText,
        attachments: attachments.length > 0 ? attachments : undefined,
      });

      if (!res.sent) {
        return { success: false, error: res.error || "Ошибка отправки тестового письма" };
      }
      return { success: true };
    } else {
      const digits = dest.replace(/\D/g, "");
      if (digits.length < 10) {
        return { success: false, error: "Укажите корректный тестовый номер WhatsApp" };
      }

      const instances = await prisma.whatsappInstance.findMany({
        orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      });
      const instance =
        instances.find((i) => i.isDefault && i.status === "CONNECTED" && i.apiUrl && i.apiKey) ||
        instances.find((i) => i.status === "CONNECTED" && i.apiUrl && i.apiKey) ||
        instances.find((i) => i.apiUrl && i.apiKey);

      if (!instance || !instance.apiUrl || !instance.apiKey) {
        return { success: false, error: "Нет подключенного WhatsApp инстанса" };
      }

      const text = renderBroadcastText(input.bodyText || "", sampleVars);
      const hasImage = Boolean(input.imageUrl?.trim());
      const res = await sendEvolutionMessage({
        apiUrl: instance.apiUrl,
        apiKey: instance.apiKey,
        instanceName: normalizeEvolutionInstanceName(instance.name, instance.id),
        to: dest,
        messageType: hasImage ? WhatsappMessageType.IMAGE : WhatsappMessageType.TEXT,
        textContent: text,
        mediaUrl: hasImage ? input.imageUrl || undefined : undefined,
        fileName: hasImage ? input.imageFileName || "test.jpg" : undefined,
      });

      if (!res.ok) {
        return { success: false, error: res.error || "Ошибка отправки тестового WhatsApp" };
      }
      return { success: true };
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка тестовой отправки",
    };
  }
}
