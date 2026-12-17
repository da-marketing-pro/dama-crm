import { revalidatePath } from "next/cache";
import { WhatsappMessageType, WhatsappStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  normalizeEvolutionInstanceName,
  sendEvolutionMessage,
} from "@/lib/evolutionApi";
import { normalizePhoneValue } from "@/lib/contactPhones";

export const TARGET_INSTAGRAM_AUTO_REPLY_TEXT =
  "Когда вам удобно созвониться на 30 минут для проведения диагностики вашего бизнеса?";

// Отправляем через 18 секунд после появления нового лида (в пределах 30 секунд)
const AUTO_REPLY_DELAY_MS = 18_000;

const inFlightTargetIgReplies = new Set<string>();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Allow execution outside request context
  }
}

function isConfiguredEvolution(apiUrl?: string | null, apiKey?: string | null): boolean {
  const url = (apiUrl || "").trim();
  const key = (apiKey || "").trim();
  return url.length > 0 && key.length > 0 && !url.includes("your-evolution-server");
}

export function isTargetInstagramPipelineName(name?: string | null): boolean {
  const lower = (name || "").trim().toLowerCase();
  return lower.includes("таргет") && lower.includes("instagram");
}

/**
 * Автотриггер для воронки «Таргет Instagram»:
 * В течение 30 секунд (через ~18 сек) после появления нового лида по коду в WhatsApp
 * отправляет приветственный вопрос о созвоне на диагностику.
 * Сделка НЕ перемещается и остаётся на первом этапе воронки.
 */
export async function scheduleTargetInstagramAutoReply(params: {
  dealId: string;
  contactId: string;
  phone: string;
  instanceId?: string;
  assignedUserId?: string;
  pipelineName?: string;
}) {
  const { dealId, contactId, phone, instanceId, assignedUserId, pipelineName } = params;

  if (!isTargetInstagramPipelineName(pipelineName)) {
    return { status: "skipped" as const, reason: "not_target_instagram_pipeline" };
  }

  if (inFlightTargetIgReplies.has(dealId)) {
    return { status: "skipped" as const, reason: "already_scheduled" };
  }
  inFlightTargetIgReplies.add(dealId);

  const marker = `[target_ig_auto_reply:${dealId}]`;

  try {
    // Ждём 18 секунд, чтобы ответ выглядел естественно и уложился в 30 секунд
    await sleep(AUTO_REPLY_DELAY_MS);

    const deal = await prisma.deal.findUnique({
      where: { id: dealId },
      include: {
        contact: true,
        pipeline: { select: { id: true, name: true } },
      },
    });

    if (!deal || !deal.contact) {
      return { status: "skipped" as const, reason: "deal_not_found" };
    }

    // Защита от повторной отправки по этой же сделке
    const priorNote = await prisma.contactNote.findFirst({
      where: {
        contactId: deal.contactId,
        content: { contains: marker },
      },
      select: { id: true },
    });
    if (priorNote) {
      return { status: "skipped" as const, reason: "already_sent" };
    }

    // Если менеджер уже успел вручную ответить клиенту за эти 18 секунд — не перебиваем
    const manualReply = await prisma.whatsappMessage.findFirst({
      where: {
        contactId: deal.contactId,
        fromMe: true,
        timestamp: { gte: deal.createdAt },
      },
      select: { id: true },
    });
    if (manualReply) {
      return { status: "skipped" as const, reason: "manager_already_replied" };
    }

    const instance =
      (instanceId
        ? await prisma.whatsappInstance.findUnique({ where: { id: instanceId } })
        : null) ||
      (await prisma.whatsappInstance.findFirst({ where: { isDefault: true } })) ||
      (await prisma.whatsappInstance.findFirst());

    if (!instance || !isConfiguredEvolution(instance.apiUrl, instance.apiKey)) {
      return { status: "failed" as const, reason: "evolution_not_configured" };
    }

    const normPhone = normalizePhoneValue(phone || deal.contact.phone);
    const cleanPhone = normPhone?.cleanPhone || phone || deal.contact.phone;
    const instanceName = normalizeEvolutionInstanceName(instance.name, instance.id);

    const sendRes = await sendEvolutionMessage({
      apiUrl: instance.apiUrl!,
      apiKey: instance.apiKey!,
      instanceName,
      to: cleanPhone,
      messageType: WhatsappMessageType.TEXT,
      textContent: TARGET_INSTAGRAM_AUTO_REPLY_TEXT,
    });

    const authorId =
      deal.assignedToId ||
      deal.contact.assignedToId ||
      assignedUserId ||
      (
        await prisma.user.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })
      )?.id;

    if (!sendRes.ok) {
      if (authorId) {
        await prisma.contactNote.create({
          data: {
            contactId: deal.contactId,
            authorId,
            content: `⚠️ Автотриггер «Таргет Instagram»: не удалось отправить автоответ в WhatsApp на ${cleanPhone} (${sendRes.error || "ошибка доставки"}). ${marker}`,
          },
        });
      }
      safeRevalidate("/deals");
      safeRevalidate("/contacts");
      return { status: "failed" as const, reason: sendRes.error };
    }

    // Защита от гонки с эхо-вебхуком Evolution API (fromMe: true)
    const recentEcho = await prisma.whatsappMessage.findFirst({
      where: {
        contactId: deal.contactId,
        fromMe: true,
        messageType: WhatsappMessageType.TEXT,
        textContent: TARGET_INSTAGRAM_AUTO_REPLY_TEXT,
        timestamp: { gte: new Date(Date.now() - 30_000) },
      },
      select: { id: true },
    });

    if (!recentEcho) {
      await prisma.whatsappMessage.create({
        data: {
          instanceId: instance.id,
          remoteJid: cleanPhone,
          contactId: deal.contactId,
          dealId: deal.id,
          fromMe: true,
          senderName: "Автотриггер CRM",
          messageType: WhatsappMessageType.TEXT,
          textContent: TARGET_INSTAGRAM_AUTO_REPLY_TEXT,
          timestamp: new Date(),
        },
      });
    }

    if (authorId) {
      await prisma.contactNote.create({
        data: {
          contactId: deal.contactId,
          authorId,
          content: `🤖 Автотриггер «Таргет Instagram» (WhatsApp): ${TARGET_INSTAGRAM_AUTO_REPLY_TEXT} ${marker}`,
        },
      });
    }

    if (instance.status !== WhatsappStatus.CONNECTED) {
      await prisma.whatsappInstance.update({
        where: { id: instance.id },
        data: { status: WhatsappStatus.CONNECTED },
      });
    }

    // Сделка НЕ перемещается — остаётся на первом этапе
    safeRevalidate("/deals");
    safeRevalidate("/contacts");
    safeRevalidate("/whatsapp");
    safeRevalidate("/");

    return { status: "sent" as const };
  } catch (err: unknown) {
    console.error("[Target Instagram AutoReply Error]:", err);
    return {
      status: "failed" as const,
      reason: err instanceof Error ? err.message : "unknown_error",
    };
  } finally {
    inFlightTargetIgReplies.delete(dealId);
  }
}
