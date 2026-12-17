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
import {
  PipelineTriggerRule,
  TriggerEventType,
  TriggerSourceCondition,
  wrapPipelineTriggers,
} from "@/lib/pipelineTriggers";
import { getOrSeedPipelineTriggers } from "@/modules/settings/pipelineTriggerActions";

const inFlightExecutions = new Set<string>();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeRevalidate(path: string) {
  try {
    revalidatePath(path);
  } catch {
    // Allow execution outside Next.js request scope
  }
}

function isConfiguredEvolution(apiUrl?: string | null, apiKey?: string | null): boolean {
  const url = (apiUrl || "").trim();
  const key = (apiKey || "").trim();
  return url.length > 0 && key.length > 0 && !url.includes("your-evolution-server");
}

function mergeUniqueTags(
  existingTags: string[] | null | undefined,
  existingCf: Prisma.JsonValue | null | undefined,
  tagToAdd: string
): { nextTags: string[]; nextCf: Record<string, unknown> } {
  const cf =
    existingCf && typeof existingCf === "object" && !Array.isArray(existingCf)
      ? { ...(existingCf as Record<string, unknown>) }
      : {};
  const fromCol = Array.isArray(existingTags) ? existingTags : [];
  const fromCf = Array.isArray(cf.tags)
    ? cf.tags.filter((t): t is string => typeof t === "string")
    : [];
  const unique = Array.from(new Set([...fromCol, ...fromCf].map((t) => t.trim()).filter(Boolean)));
  if (!unique.some((t) => t.toLowerCase() === tagToAdd.toLowerCase())) {
    unique.push(tagToAdd);
  }
  cf.tags = unique;
  return { nextTags: unique, nextCf: cf };
}

function matchesSourceCondition(
  ruleCondition: TriggerSourceCondition,
  eventSource: TriggerSourceCondition
): boolean {
  if (ruleCondition === "ALL") return true;
  if (ruleCondition === "WHATSAPP_ANY") {
    return eventSource === "WHATSAPP_ANY" || eventSource === "WHATSAPP_CODE";
  }
  return ruleCondition === eventSource;
}

async function incrementTriggerHit(instanceId: string, triggerId: string) {
  try {
    const { triggers } = await getOrSeedPipelineTriggers();
    const updated = triggers.map((t) =>
      t.id === triggerId
        ? { ...t, hitsCount: (t.hitsCount || 0) + 1, lastHitAt: new Date().toISOString() }
        : t
    );
    await prisma.whatsappInstance.update({
      where: { id: instanceId },
      data: {
        pipelineTriggers: wrapPipelineTriggers(updated) as unknown as Prisma.InputJsonValue,
      },
    });
  } catch {
    // Non-critical stat update
  }
}

async function executeSingleTrigger(
  trigger: PipelineTriggerRule,
  instanceId: string,
  params: {
    dealId: string;
    contactId: string;
    phone?: string;
    assignedUserId?: string;
  }
) {
  const { dealId, assignedUserId } = params;
  const execKey = `${trigger.id}:${dealId}`;
  if (inFlightExecutions.has(execKey)) return;
  inFlightExecutions.add(execKey);

  const marker = `[pipeline_trigger:${trigger.id}:${dealId}]`;

  try {
    if (trigger.delaySeconds > 0) {
      await sleep(trigger.delaySeconds * 1000);
    }

    const deal = await prisma.deal.findUnique({
      where: { id: dealId },
      include: {
        stage: true,
        pipeline: { include: { stages: { orderBy: { order: "asc" } } } },
        contact: true,
      },
    });

    if (!deal || !deal.contact) return;

    // Убеждаемся, что сделка всё ещё на нужном этапе (если была задержка)
    if (deal.stageId !== trigger.stageId) return;

    // Защита от повторного срабатывания этого триггера для этой сделки
    const alreadyRan = await prisma.contactNote.findFirst({
      where: {
        contactId: deal.contactId,
        content: { contains: marker },
      },
      select: { id: true },
    });
    if (alreadyRan) return;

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

    // ================= ACTION 1: SEND_WHATSAPP =================
    if (trigger.actionType === "SEND_WHATSAPP") {
      const messages = (trigger.whatsappMessages || []).map((m) => m.trim()).filter(Boolean);
      if (messages.length === 0) return;

      if (trigger.skipIfManagerReplied) {
        const manualReply = await prisma.whatsappMessage.findFirst({
          where: {
            contactId: deal.contactId,
            fromMe: true,
            timestamp: { gte: deal.createdAt },
          },
          select: { id: true },
        });
        if (manualReply) return;
      }

      const normPhone = normalizePhoneValue(params.phone || deal.contact.phone);
      const cleanPhone = normPhone?.cleanPhone || params.phone || deal.contact.phone;

      const handleFailure = async (reason: string) => {
        if (trigger.onFailureAddTag) {
          const { nextTags, nextCf } = mergeUniqueTags(
            deal.contact.tags,
            deal.contact.customFields,
            trigger.onFailureAddTag
          );
          await prisma.contact.update({
            where: { id: deal.contactId },
            data: {
              tags: nextTags,
              customFields: nextCf as Prisma.InputJsonValue,
            },
          });
        }

        if (authorId) {
          const tagNote = trigger.onFailureAddTag
            ? ` Контакту назначен тег «${trigger.onFailureAddTag}».`
            : "";
          await prisma.contactNote.create({
            data: {
              contactId: deal.contactId,
              authorId,
              content: `⚠️ Автотриггер «${trigger.name}»: не удалось отправить сообщение в WhatsApp на ${cleanPhone} (${reason}). Повторная отправка не выполняется.${tagNote} ${marker}`,
            },
          });
        }

        safeRevalidate("/deals");
        safeRevalidate("/contacts");
        safeRevalidate("/whatsapp");
      };

      const instance = await prisma.whatsappInstance.findUnique({ where: { id: instanceId } });
      if (!instance || !isConfiguredEvolution(instance.apiUrl, instance.apiKey)) {
        await handleFailure("шлюз WhatsApp не настроен");
        return;
      }

      const instanceName = normalizeEvolutionInstanceName(instance.name, instance.id);

      // Если настроен тег при отсутствии WhatsApp — предварительно проверяем номер
      if (trigger.onFailureAddTag) {
        const waCheck = await checkEvolutionWhatsappNumber({
          apiUrl: instance.apiUrl!,
          apiKey: instance.apiKey!,
          instanceName,
          phone: cleanPhone,
        });
        if (waCheck.ok && waCheck.exists === false) {
          await handleFailure("номер не зарегистрирован в WhatsApp");
          return;
        }
      }

      for (let i = 0; i < messages.length; i++) {
        if (i > 0) {
          await sleep(i === 1 ? 1500 : 2000);
        }
        const msgText = messages[i];
        const sendRes = await sendEvolutionMessage({
          apiUrl: instance.apiUrl!,
          apiKey: instance.apiKey!,
          instanceName,
          to: cleanPhone,
          messageType: WhatsappMessageType.TEXT,
          textContent: msgText,
        });

        if (!sendRes.ok) {
          await handleFailure(sendRes.error || "ошибка доставки");
          return;
        }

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
        }
      }

      if (instance.status !== WhatsappStatus.CONNECTED) {
        await prisma.whatsappInstance.update({
          where: { id: instance.id },
          data: { status: WhatsappStatus.CONNECTED },
        });
      }

      let movedStageName: string | null = null;
      if (trigger.onSuccessMoveToStageId && trigger.onSuccessMoveToStageId !== deal.stageId) {
        const nextStage = deal.pipeline.stages.find(
          (s) => s.id === trigger.onSuccessMoveToStageId
        );
        if (nextStage) {
          await prisma.deal.update({
            where: { id: deal.id },
            data: { stageId: nextStage.id, updatedAt: new Date() },
          });
          movedStageName = nextStage.name;
        }
      }

      if (authorId) {
        const moveText = movedStageName ? ` Сделка переведена на этап «${movedStageName}».` : "";
        await prisma.contactNote.create({
          data: {
            contactId: deal.contactId,
            authorId,
            content: `🤖 Автотриггер «${trigger.name}»: отправлено сообщений в WhatsApp (${messages.length}) на ${cleanPhone}.${moveText} ${marker}`,
          },
        });
      }

      if (trigger.onSuccessSendPush) {
        const pushRecipient = deal.assignedToId || deal.contact.assignedToId || authorId;
        if (pushRecipient) {
          await sendPushToUser(pushRecipient, {
            title:
              trigger.onSuccessPushTitle ||
              (movedStageName
                ? `Новая сделка на этапе «${movedStageName}»`
                : `Автотриггер: ${trigger.name}`),
            body:
              trigger.onSuccessPushBody
                ? `${deal.title} (${cleanPhone}) — ${trigger.onSuccessPushBody}`
                : `${deal.title} (${cleanPhone})`,
            url: `/deals?dealId=${deal.id}`,
            tag: `pipeline-trigger-${trigger.id}-${deal.id}`,
          }).catch(() => {});
        }
      }

      await incrementTriggerHit(instanceId, trigger.id);
      safeRevalidate("/deals");
      safeRevalidate("/contacts");
      safeRevalidate("/whatsapp");
      safeRevalidate("/");
      return;
    }

    // ================= ACTION 2: ADD_TAG =================
    if (trigger.actionType === "ADD_TAG" && trigger.tagToAdd) {
      const { nextTags: cTags, nextCf: cCf } = mergeUniqueTags(
        deal.contact.tags,
        deal.contact.customFields,
        trigger.tagToAdd
      );
      const { nextTags: dTags, nextCf: dCf } = mergeUniqueTags(
        deal.tags,
        deal.customFields,
        trigger.tagToAdd
      );

      await Promise.all([
        prisma.contact.update({
          where: { id: deal.contactId },
          data: { tags: cTags, customFields: cCf as Prisma.InputJsonValue },
        }),
        prisma.deal.update({
          where: { id: deal.id },
          data: { tags: dTags, customFields: dCf as Prisma.InputJsonValue },
        }),
      ]);

      if (authorId) {
        await prisma.contactNote.create({
          data: {
            contactId: deal.contactId,
            authorId,
            content: `🤖 Автотриггер «${trigger.name}»: добавлен тег #${trigger.tagToAdd}. ${marker}`,
          },
        });
      }

      await incrementTriggerHit(instanceId, trigger.id);
      safeRevalidate("/deals");
      safeRevalidate("/contacts");
      return;
    }

    // ================= ACTION 3: CREATE_TASK =================
    if (trigger.actionType === "CREATE_TASK" && trigger.taskTitle && authorId) {
      const due = new Date(Date.now() + (trigger.taskDueOffsetMinutes ?? 60) * 60_000);
      await prisma.task.create({
        data: {
          title: trigger.taskTitle,
          taskType: trigger.taskType || "CALL",
          dueDate: due,
          dealId: deal.id,
          contactId: deal.contactId,
          assignedToId: deal.assignedToId || authorId,
          createdById: authorId,
        },
      });

      await prisma.contactNote.create({
        data: {
          contactId: deal.contactId,
          authorId,
          content: `🤖 Автотриггер «${trigger.name}»: автоматически создана задача «${trigger.taskTitle}». ${marker}`,
        },
      });

      await incrementTriggerHit(instanceId, trigger.id);
      safeRevalidate("/deals");
      safeRevalidate("/tasks");
      return;
    }

    // ================= ACTION 4: SEND_PUSH =================
    if (trigger.actionType === "SEND_PUSH" && trigger.pushTitle) {
      const pushRecipient = deal.assignedToId || deal.contact.assignedToId || authorId;
      if (pushRecipient) {
        await sendPushToUser(pushRecipient, {
          title: trigger.pushTitle,
          body: trigger.pushBody
            ? `${deal.title}: ${trigger.pushBody}`
            : `${deal.title} (${deal.contact.phone})`,
          url: `/deals?dealId=${deal.id}`,
          tag: `pipeline-trigger-${trigger.id}-${deal.id}`,
        }).catch(() => {});
      }

      if (authorId) {
        await prisma.contactNote.create({
          data: {
            contactId: deal.contactId,
            authorId,
            content: `🤖 Автотриггер «${trigger.name}»: отправлено Push-уведомление «${trigger.pushTitle}». ${marker}`,
          },
        });
      }

      await incrementTriggerHit(instanceId, trigger.id);
      return;
    }

    // ================= ACTION 5: MOVE_STAGE =================
    if (
      trigger.actionType === "MOVE_STAGE" &&
      trigger.targetStageId &&
      trigger.targetStageId !== deal.stageId
    ) {
      const targetStage = deal.pipeline.stages.find((s) => s.id === trigger.targetStageId);
      if (targetStage) {
        await prisma.deal.update({
          where: { id: deal.id },
          data: { stageId: targetStage.id, updatedAt: new Date() },
        });

        if (authorId) {
          await prisma.contactNote.create({
            data: {
              contactId: deal.contactId,
              authorId,
              content: `🤖 Автотриггер «${trigger.name}»: сделка автоматически переведена на этап «${targetStage.name}». ${marker}`,
            },
          });
        }

        await incrementTriggerHit(instanceId, trigger.id);
        safeRevalidate("/deals");
        safeRevalidate("/");
      }
    }
  } catch (err) {
    console.error(`[PipelineTrigger ${trigger.id} Error]:`, err);
  } finally {
    inFlightExecutions.delete(execKey);
  }
}

/**
 * Находит и запускает все подходящие активные автотриггеры для сделки на указанном этапе.
 */
export async function dispatchPipelineTriggers(params: {
  pipelineId: string;
  stageId: string;
  dealId: string;
  contactId: string;
  phone?: string;
  assignedUserId?: string;
  eventType: TriggerEventType;
  source: TriggerSourceCondition;
  awaitCompletion?: boolean;
}) {
  try {
    const { instanceId, triggers } = await getOrSeedPipelineTriggers();
    const matching = triggers.filter((t) => {
      if (!t.isActive) return false;
      if (t.pipelineId !== params.pipelineId || t.stageId !== params.stageId) return false;
      if (t.eventType === "ON_DEAL_CREATED" && params.eventType !== "ON_DEAL_CREATED") {
        return false;
      }
      return matchesSourceCondition(t.sourceCondition, params.source);
    });

    if (matching.length === 0) return { matchedCount: 0 };

    const runners = matching.map((t) =>
      executeSingleTrigger(t, instanceId, {
        dealId: params.dealId,
        contactId: params.contactId,
        phone: params.phone,
        assignedUserId: params.assignedUserId,
      })
    );

    if (params.awaitCompletion) {
      await Promise.all(runners);
    } else {
      void Promise.all(runners).catch(() => {});
    }

    return { matchedCount: matching.length };
  } catch (err) {
    console.error("[dispatchPipelineTriggers Error]:", err);
    return { matchedCount: 0 };
  }
}
