import { revalidatePath } from "next/cache";
import { Prisma, WhatsappMessageType, WhatsappStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  checkEvolutionWhatsappNumber,
  normalizeEvolutionInstanceName,
  sendEvolutionMessage,
} from "@/lib/evolutionApi";
import { sendPushToUser } from "@/lib/push";
import { normalizePhoneValue } from "@/lib/contactPhones";

export const CALLO_WELCOME_MESSAGES: readonly string[] = [
  "*Добрый день.*",
  "*Вы откликнулись на наш обзвон с предложением разбора продвижения и продаж в вашем бизнесе.*",
  [
    "Меня зовут Денис Бедарев. Я руководитель маркетингового агентства DA Marketing. Мы уже 14 лет помогаем зарабатывать бизнесам с помощью продвижения и продаж.",
    "",
    "*На созвоне мы за 30 - 40 минут разберем вашу ситуацию и покажем точки роста* , с минимальными вложениями.",
    "",
    "*Когда вам удобно созвониться для проведения разбора?*",
  ].join("\n"),
];

const NO_WHATSAPP_TAG = "нет Ватсапп";
const MESSAGE_DELAYS_MS = [0, 1500, 2000];

// Защита от одновременного дублирующего запуска автотриггера по одной сделке
const inFlightDealTriggers = new Set<string>();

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

function extractExistingContactTags(
  tags: string[] | null | undefined,
  customFields: Prisma.JsonValue | null | undefined
): string[] {
  const cf =
    customFields && typeof customFields === "object" && !Array.isArray(customFields)
      ? (customFields as Record<string, unknown>)
      : {};
  const fromCol = Array.isArray(tags) ? tags : [];
  const fromCf = Array.isArray(cf.tags)
    ? cf.tags.filter((t): t is string => typeof t === "string")
    : [];
  return Array.from(new Set([...fromCol, ...fromCf].map((t) => t.trim()).filter(Boolean)));
}

export interface CalloAutoTriggerResult {
  status: "sent_and_moved" | "failed_no_whatsapp" | "skipped";
  reason?: string;
  sentCount: number;
  movedToStageName?: string;
}

/**
 * Автотриггер для воронки автообзвона:
 * Когда лид из Callo попадает на этап «Неразобранные»:
 * 1) Отправляет 3 приветственных сообщения в WhatsApp (без повторных попыток при неудаче).
 * 2) При успешной доставке всех 3 сообщений перемещает сделку на этап «Новый лид»
 *    и отправляет Web Push-уведомление о новой сделке на этапе «Новый лид».
 * 3) При неудаче фиксирует запись в таймлайне, вешает на контакт тег «нет Ватсапп»
 *    и оставляет сделку на этапе «Неразобранные».
 */
export async function runCalloWhatsappAutoTrigger(params: {
  dealId: string;
  contactId: string;
  phone: string;
  instanceId?: string;
  assignedUserId?: string;
}): Promise<CalloAutoTriggerResult> {
  const { dealId, contactId, phone, instanceId, assignedUserId } = params;

  if (inFlightDealTriggers.has(dealId)) {
    return { status: "skipped", reason: "already_in_flight", sentCount: 0 };
  }
  inFlightDealTriggers.add(dealId);

  const triggerMarker = `[callo_wa_autotrigger:${dealId}]`;

  try {
    // 1. Проверяем актуальное состояние сделки и контакта
    const deal = await prisma.deal.findUnique({
      where: { id: dealId },
      include: {
        stage: true,
        pipeline: {
          include: {
            stages: { orderBy: { order: "asc" } },
          },
        },
        contact: true,
      },
    });

    if (!deal || !deal.contact) {
      return { status: "skipped", reason: "deal_or_contact_not_found", sentCount: 0 };
    }

    // Срабатываем только если сделка находится на этапе «Неразобранные»
    if (!deal.stage.name.trim().toLowerCase().includes("неразобран")) {
      return { status: "skipped", reason: "deal_not_in_unsorted_stage", sentCount: 0 };
    }

    // Проверяем, не выполнялся ли уже автотриггер по этой сделке (не пытаемся повторно!)
    const priorTriggerNote = await prisma.contactNote.findFirst({
      where: {
        contactId: deal.contactId,
        content: { contains: triggerMarker },
      },
      select: { id: true },
    });

    if (priorTriggerNote) {
      return { status: "skipped", reason: "already_triggered_for_deal", sentCount: 0 };
    }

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

    const normPhone = normalizePhoneValue(phone || deal.contact.phone);
    const cleanPhone = normPhone?.cleanPhone || phone || deal.contact.phone;

    const markFailedAndTag = async (reason: string, sentCount: number): Promise<CalloAutoTriggerResult> => {
      const existingTags = extractExistingContactTags(
        deal.contact.tags,
        deal.contact.customFields
      );
      const hasNoWaTag = existingTags.some(
        (t) => t.trim().toLowerCase() === NO_WHATSAPP_TAG.toLowerCase()
      );
      const nextTags = hasNoWaTag ? existingTags : [...existingTags, NO_WHATSAPP_TAG];

      const existingCf =
        deal.contact.customFields &&
        typeof deal.contact.customFields === "object" &&
        !Array.isArray(deal.contact.customFields)
          ? { ...(deal.contact.customFields as Record<string, unknown>) }
          : {};

      await prisma.contact.update({
        where: { id: deal.contactId },
        data: {
          tags: nextTags,
          customFields: {
            ...existingCf,
            tags: nextTags,
          } as Prisma.InputJsonValue,
        },
      });

      if (authorId) {
        await prisma.contactNote.create({
          data: {
            contactId: deal.contactId,
            authorId,
            content: `⚠️ Автотриггер WhatsApp: не удалось отправить приветственное сообщение на номер ${cleanPhone} (${reason}). Повторная отправка не выполняется. Контакту назначен тег «${NO_WHATSAPP_TAG}», сделка оставлена на этапе «Неразобранные». ${triggerMarker}`,
          },
        });
      }

      safeRevalidate("/deals");
      safeRevalidate("/contacts");
      safeRevalidate("/whatsapp");
      safeRevalidate("/");

      return { status: "failed_no_whatsapp", reason, sentCount };
    };

    // Если у контакта уже стоит тег «нет Ватсапп» — не делаем повторную попытку
    const currentTags = extractExistingContactTags(deal.contact.tags, deal.contact.customFields);
    if (currentTags.some((t) => t.toLowerCase() === NO_WHATSAPP_TAG.toLowerCase())) {
      if (authorId) {
        await prisma.contactNote.create({
          data: {
            contactId: deal.contactId,
            authorId,
            content: `⚠️ Автотриггер WhatsApp пропущен: у контакта уже установлен тег «${NO_WHATSAPP_TAG}». Сделка оставлена на этапе «Неразобранные». ${triggerMarker}`,
          },
        });
      }
      return { status: "skipped", reason: "contact_already_tagged_no_whatsapp", sentCount: 0 };
    }

    if (!normPhone) {
      return markFailedAndTag("некорректный формат номера телефона", 0);
    }

    // 2. Получаем WhatsApp инстанс
    const instance =
      (instanceId
        ? await prisma.whatsappInstance.findUnique({ where: { id: instanceId } })
        : null) ||
      (await prisma.whatsappInstance.findFirst({ where: { isDefault: true } })) ||
      (await prisma.whatsappInstance.findFirst());

    if (!instance || !isConfiguredEvolution(instance.apiUrl, instance.apiKey)) {
      return markFailedAndTag("шлюз WhatsApp (Evolution API) не настроен или не подключен", 0);
    }

    const instanceName = normalizeEvolutionInstanceName(instance.name, instance.id);

    // 3. Предварительная проверка наличия номера в WhatsApp (без повторных попыток)
    const waCheck = await checkEvolutionWhatsappNumber({
      apiUrl: instance.apiUrl!,
      apiKey: instance.apiKey!,
      instanceName,
      phone: cleanPhone,
    });

    if (waCheck.ok && waCheck.exists === false) {
      return markFailedAndTag("номер не зарегистрирован в WhatsApp", 0);
    }

    // 4. Отправляем 3 шаблонных сообщения последовательно (1 попытка на каждое, без ретраев)
    let sentCount = 0;
    for (let i = 0; i < CALLO_WELCOME_MESSAGES.length; i++) {
      const delayMs = MESSAGE_DELAYS_MS[i] || 0;
      if (delayMs > 0) {
        await sleep(delayMs);
      }

      const msgText = CALLO_WELCOME_MESSAGES[i];
      const sendRes = await sendEvolutionMessage({
        apiUrl: instance.apiUrl!,
        apiKey: instance.apiKey!,
        instanceName,
        to: cleanPhone,
        messageType: WhatsappMessageType.TEXT,
        textContent: msgText,
      });

      if (!sendRes.ok) {
        const errDetail = sendRes.error || "не удалось доставить сообщение через WhatsApp";
        return markFailedAndTag(
          sentCount === 0
            ? errDetail
            : `ошибка на сообщении ${i + 1} из ${CALLO_WELCOME_MESSAGES.length}: ${errDetail}`,
          sentCount
        );
      }

      sentCount++;

      // Защита от гонки с эхо-вебхуком Evolution API (fromMe: true)
      const recentEcho = await prisma.whatsappMessage.findFirst({
        where: {
          contactId: deal.contactId,
          fromMe: true,
          messageType: WhatsappMessageType.TEXT,
          textContent: msgText,
          timestamp: { gte: new Date(Date.now() - 30_000) },
        },
        select: { id: true },
      });

      if (!recentEcho) {
        // Сохраняем отправленное сообщение в историю чата WhatsApp
        await prisma.whatsappMessage.create({
          data: {
            instanceId: instance.id,
            remoteJid: cleanPhone,
            contactId: deal.contactId,
            dealId: deal.id,
            fromMe: true,
            senderName: "Автотриггер CRM",
            messageType: WhatsappMessageType.TEXT,
            textContent: msgText,
            timestamp: new Date(),
          },
        });

        if (authorId) {
          await prisma.contactNote.create({
            data: {
              contactId: deal.contactId,
              authorId,
              content: `WhatsApp (Исходящее, автотриггер): ${msgText}`,
            },
          });
        }
      }
    }

    if (instance.status !== WhatsappStatus.CONNECTED) {
      await prisma.whatsappInstance.update({
        where: { id: instance.id },
        data: { status: WhatsappStatus.CONNECTED },
      });
    }

    // 5. Все 3 сообщения успешно доставлены → перемещаем сделку на этап «Новый лид»
    const newLeadStage =
      deal.pipeline.stages.find((s) => /^нов(ый|ые)\s+лид$/i.test(s.name.trim())) ||
      deal.pipeline.stages.find((s) => s.name.trim().toLowerCase().includes("новый лид")) ||
      deal.pipeline.stages.find((s) => s.name.trim().toLowerCase().includes("новые лид"));

    if (newLeadStage && newLeadStage.id !== deal.stageId) {
      await prisma.deal.update({
        where: { id: deal.id },
        data: {
          stageId: newLeadStage.id,
          updatedAt: new Date(),
        },
      });
    }

    const movedStageName = newLeadStage?.name || "Новый лид";

    if (authorId) {
      await prisma.contactNote.create({
        data: {
          contactId: deal.contactId,
          authorId,
          content: `🤖 Автотриггер автообзвона: все 3 приветственных сообщения успешно доставлены в WhatsApp (${cleanPhone}). Сделка переведена на этап «${movedStageName}». ${triggerMarker}`,
        },
      });
    }

    safeRevalidate("/deals");
    safeRevalidate("/contacts");
    safeRevalidate("/whatsapp");
    safeRevalidate("/");

    // 6. Отправляем Web Push-уведомление о появлении новой сделки на этапе «Новый лид»
    const pushTargetUserId = deal.assignedToId || deal.contact.assignedToId || authorId;
    if (pushTargetUserId) {
      await sendPushToUser(pushTargetUserId, {
        title: `Новая сделка на этапе «${movedStageName}»`,
        body: `${deal.title} (${cleanPhone}) — приветственные сообщения в WhatsApp доставлены`,
        url: `/deals?dealId=${deal.id}`,
        tag: `callo-new-lead-${deal.id}`,
      }).catch((err) => {
        console.error("[Callo AutoTrigger WebPush Error]:", err);
      });
    }

    return {
      status: "sent_and_moved",
      sentCount,
      movedToStageName: movedStageName,
    };
  } catch (err: unknown) {
    console.error("[Callo AutoTrigger Fatal Error]:", err);
    return {
      status: "failed_no_whatsapp",
      reason: err instanceof Error ? err.message : "Неизвестная ошибка автотриггера",
      sentCount: 0,
    };
  } finally {
    inFlightDealTriggers.delete(dealId);
  }
}
