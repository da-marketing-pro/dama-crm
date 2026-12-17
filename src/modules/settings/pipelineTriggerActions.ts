"use server";

import crypto from "node:crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, Role, StageType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import {
  isPipelineTriggersInitialized,
  normalizePipelineTriggers,
  PipelineTriggerRule,
  TriggerActionType,
  TriggerEventType,
  TriggerSourceCondition,
  wrapPipelineTriggers,
} from "@/lib/pipelineTriggers";
import { CALLO_WELCOME_MESSAGES } from "@/lib/calloAutoTrigger";
import { TARGET_INSTAGRAM_AUTO_REPLY_TEXT } from "@/lib/targetInstagramAutoTrigger";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    throw new Error("Требуется авторизация");
  }
  if (session.user.role !== Role.ADMIN) {
    throw new Error("Доступно только администратору");
  }
  return session.user;
}

async function getOrCreateInstance() {
  const existing =
    (await prisma.whatsappInstance.findFirst({ where: { isDefault: true } })) ||
    (await prisma.whatsappInstance.findFirst());
  if (existing) return existing;

  return prisma.whatsappInstance.create({
    data: {
      name: "Основной WhatsApp",
      isDefault: true,
    },
  });
}

/**
 * Loads all pipeline triggers. On first run, seeds the two active scenarios:
 * 1) «Холодный автообзвон» → «Неразобранные»: 3 WhatsApp messages → «Новый лид» + Push (or tag «нет Ватсапп»)
 * 2) «Таргет Instagram» → 1st stage: 18s auto-reply in WhatsApp (stays on 1st stage)
 */
export async function getOrSeedPipelineTriggers(): Promise<{
  instanceId: string;
  triggers: PipelineTriggerRule[];
}> {
  const [instance, pipelines] = await Promise.all([
    getOrCreateInstance(),
    prisma.pipeline.findMany({
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      include: { stages: { orderBy: { order: "asc" } } },
    }),
  ]);

  let triggers = normalizePipelineTriggers(instance.pipelineTriggers);

  if (!isPipelineTriggersInitialized(instance.pipelineTriggers)) {
    const seeded: PipelineTriggerRule[] = [];

    // 1. Воронка «Холодный автообзвон»
    const calloPipeline = pipelines.find((p) =>
      p.name.trim().toLowerCase().includes("автообзвон")
    );
    if (calloPipeline && calloPipeline.stages.length > 0) {
      const unsortedStage =
        calloPipeline.stages.find((s) => s.name.trim().toLowerCase().includes("неразобран")) ||
        calloPipeline.stages.find((s) => s.type === StageType.OPEN) ||
        calloPipeline.stages[0];
      const newLeadStage =
        calloPipeline.stages.find((s) => /^нов(ый|ые)\s+лид$/i.test(s.name.trim())) ||
        calloPipeline.stages.find((s) => s.name.trim().toLowerCase().includes("новый лид")) ||
        null;

      seeded.push({
        id: `trg_callo_${crypto.randomBytes(4).toString("hex")}`,
        name: "Callo: 3 сообщения WhatsApp → Новый лид",
        pipelineId: calloPipeline.id,
        stageId: unsortedStage.id,
        isActive: true,
        eventType: "ON_DEAL_CREATED",
        sourceCondition: "CALLO",
        delaySeconds: 0,
        actionType: "SEND_WHATSAPP",
        whatsappMessages: [...CALLO_WELCOME_MESSAGES],
        skipIfManagerReplied: false,
        onSuccessMoveToStageId: newLeadStage?.id || null,
        onSuccessSendPush: true,
        onSuccessPushTitle: `Новая сделка на этапе «${newLeadStage?.name || "Новый лид"}»`,
        onSuccessPushBody: "Приветственные сообщения в WhatsApp доставлены",
        onFailureAddTag: "нет Ватсапп",
        hitsCount: 0,
        lastHitAt: null,
        createdAt: new Date().toISOString(),
      });
    }

    // 2. Воронка «Таргет Instagram»
    const targetIgPipeline = pipelines.find((p) => {
      const lower = p.name.trim().toLowerCase();
      return lower.includes("таргет") && lower.includes("instagram");
    });
    if (targetIgPipeline && targetIgPipeline.stages.length > 0) {
      const firstStage =
        targetIgPipeline.stages.find((s) => s.type === StageType.OPEN) ||
        targetIgPipeline.stages[0];

      seeded.push({
        id: `trg_ig_${crypto.randomBytes(4).toString("hex")}`,
        name: "Автоответ на диагностику (18 сек)",
        pipelineId: targetIgPipeline.id,
        stageId: firstStage.id,
        isActive: true,
        eventType: "ON_DEAL_CREATED",
        sourceCondition: "WHATSAPP_CODE",
        delaySeconds: 18,
        actionType: "SEND_WHATSAPP",
        whatsappMessages: [TARGET_INSTAGRAM_AUTO_REPLY_TEXT],
        skipIfManagerReplied: true,
        onSuccessMoveToStageId: null,
        onSuccessSendPush: false,
        onFailureAddTag: null,
        hitsCount: 0,
        lastHitAt: null,
        createdAt: new Date().toISOString(),
      });
    }

    triggers = seeded;
    await prisma.whatsappInstance.update({
      where: { id: instance.id },
      data: {
        pipelineTriggers: wrapPipelineTriggers(triggers) as unknown as Prisma.InputJsonValue,
      },
    });
  }

  return { instanceId: instance.id, triggers };
}

export async function savePipelineTriggerAction(data: {
  id?: string;
  name: string;
  pipelineId: string;
  stageId: string;
  isActive?: boolean;
  eventType: TriggerEventType;
  sourceCondition: TriggerSourceCondition;
  delaySeconds: number;
  actionType: TriggerActionType;
  whatsappMessages?: string[];
  skipIfManagerReplied?: boolean;
  onSuccessMoveToStageId?: string | null;
  onSuccessSendPush?: boolean;
  onSuccessPushTitle?: string | null;
  onSuccessPushBody?: string | null;
  onFailureAddTag?: string | null;
  tagToAdd?: string | null;
  taskTitle?: string | null;
  taskType?: string | null;
  taskDueOffsetMinutes?: number;
  pushTitle?: string | null;
  pushBody?: string | null;
  targetStageId?: string | null;
}) {
  try {
    await requireAdmin();

    if (!data.pipelineId || !data.stageId) {
      return { success: false, error: "Укажите воронку и этап для триггера" };
    }

    const cleanMessages = (data.whatsappMessages || [])
      .map((m) => m.trim())
      .filter(Boolean);

    if (data.actionType === "SEND_WHATSAPP" && cleanMessages.length === 0) {
      return { success: false, error: "Добавьте хотя бы одно сообщение для отправки в WhatsApp" };
    }
    if (data.actionType === "ADD_TAG" && !data.tagToAdd?.trim()) {
      return { success: false, error: "Укажите название тега" };
    }
    if (data.actionType === "CREATE_TASK" && !data.taskTitle?.trim()) {
      return { success: false, error: "Укажите название задачи" };
    }
    if (data.actionType === "SEND_PUSH" && !data.pushTitle?.trim()) {
      return { success: false, error: "Укажите заголовок Push-уведомления" };
    }
    if (data.actionType === "MOVE_STAGE" && !data.targetStageId) {
      return { success: false, error: "Выберите этап, на который переместить сделку" };
    }

    const { instanceId, triggers } = await getOrSeedPipelineTriggers();

    const delaySeconds = Math.max(0, Math.min(Number(data.delaySeconds) || 0, 3600));

    let updated: PipelineTriggerRule[];
    if (data.id) {
      updated = triggers.map((t) =>
        t.id === data.id
          ? {
              ...t,
              name: data.name.trim() || "Автотриггер",
              pipelineId: data.pipelineId,
              stageId: data.stageId,
              isActive: data.isActive !== undefined ? data.isActive : t.isActive,
              eventType: data.eventType,
              sourceCondition: data.sourceCondition,
              delaySeconds,
              actionType: data.actionType,
              whatsappMessages: cleanMessages,
              skipIfManagerReplied: Boolean(data.skipIfManagerReplied),
              onSuccessMoveToStageId: data.onSuccessMoveToStageId || null,
              onSuccessSendPush: Boolean(data.onSuccessSendPush),
              onSuccessPushTitle: data.onSuccessPushTitle?.trim() || null,
              onSuccessPushBody: data.onSuccessPushBody?.trim() || null,
              onFailureAddTag: data.onFailureAddTag?.trim() || null,
              tagToAdd: data.tagToAdd?.trim() || null,
              taskTitle: data.taskTitle?.trim() || null,
              taskType: data.taskType || "CALL",
              taskDueOffsetMinutes: Number(data.taskDueOffsetMinutes) || 60,
              pushTitle: data.pushTitle?.trim() || null,
              pushBody: data.pushBody?.trim() || null,
              targetStageId: data.targetStageId || null,
            }
          : t
      );
    } else {
      const newTrigger: PipelineTriggerRule = {
        id: `trg_${crypto.randomBytes(6).toString("hex")}`,
        name: data.name.trim() || "Автотриггер",
        pipelineId: data.pipelineId,
        stageId: data.stageId,
        isActive: data.isActive !== false,
        eventType: data.eventType,
        sourceCondition: data.sourceCondition,
        delaySeconds,
        actionType: data.actionType,
        whatsappMessages: cleanMessages,
        skipIfManagerReplied: Boolean(data.skipIfManagerReplied),
        onSuccessMoveToStageId: data.onSuccessMoveToStageId || null,
        onSuccessSendPush: Boolean(data.onSuccessSendPush),
        onSuccessPushTitle: data.onSuccessPushTitle?.trim() || null,
        onSuccessPushBody: data.onSuccessPushBody?.trim() || null,
        onFailureAddTag: data.onFailureAddTag?.trim() || null,
        tagToAdd: data.tagToAdd?.trim() || null,
        taskTitle: data.taskTitle?.trim() || null,
        taskType: data.taskType || "CALL",
        taskDueOffsetMinutes: Number(data.taskDueOffsetMinutes) || 60,
        pushTitle: data.pushTitle?.trim() || null,
        pushBody: data.pushBody?.trim() || null,
        targetStageId: data.targetStageId || null,
        hitsCount: 0,
        lastHitAt: null,
        createdAt: new Date().toISOString(),
      };
      updated = [...triggers, newTrigger];
    }

    await prisma.whatsappInstance.update({
      where: { id: instanceId },
      data: {
        pipelineTriggers: wrapPipelineTriggers(updated) as unknown as Prisma.InputJsonValue,
      },
    });

    revalidatePath("/settings/triggers");
    revalidatePath("/settings");
    return { success: true, triggers: updated };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка сохранения триггера",
    };
  }
}

export async function togglePipelineTriggerAction(triggerId: string, isActive: boolean) {
  try {
    await requireAdmin();
    const { instanceId, triggers } = await getOrSeedPipelineTriggers();
    const updated = triggers.map((t) =>
      t.id === triggerId ? { ...t, isActive } : t
    );

    await prisma.whatsappInstance.update({
      where: { id: instanceId },
      data: {
        pipelineTriggers: wrapPipelineTriggers(updated) as unknown as Prisma.InputJsonValue,
      },
    });

    revalidatePath("/settings/triggers");
    return { success: true, triggers: updated };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка переключения триггера",
    };
  }
}

export async function deletePipelineTriggerAction(triggerId: string) {
  try {
    await requireAdmin();
    const { instanceId, triggers } = await getOrSeedPipelineTriggers();
    const updated = triggers.filter((t) => t.id !== triggerId);

    await prisma.whatsappInstance.update({
      where: { id: instanceId },
      data: {
        pipelineTriggers: wrapPipelineTriggers(updated) as unknown as Prisma.InputJsonValue,
      },
    });

    revalidatePath("/settings/triggers");
    return { success: true, triggers: updated };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления триггера",
    };
  }
}
