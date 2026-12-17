export type TriggerEventType =
  | "ON_STAGE_ENTER"     // При переходе сделки на этап (включая создание на этапе)
  | "ON_DEAL_CREATED";   // Только при создании новой сделки на этапе

export type TriggerSourceCondition =
  | "ALL"
  | "CALLO"
  | "WHATSAPP_CODE"
  | "WHATSAPP_ANY";

export type TriggerActionType =
  | "SEND_WHATSAPP"
  | "ADD_TAG"
  | "CREATE_TASK"
  | "SEND_PUSH"
  | "MOVE_STAGE";

export interface PipelineTriggerRule {
  id: string;
  name: string;
  pipelineId: string;
  stageId: string;
  isActive: boolean;
  eventType: TriggerEventType;
  sourceCondition: TriggerSourceCondition;
  delaySeconds: number; // 0 = сразу
  actionType: TriggerActionType;

  // Параметры SEND_WHATSAPP
  whatsappMessages?: string[]; // 1 или несколько сообщений подряд
  skipIfManagerReplied?: boolean;
  onSuccessMoveToStageId?: string | null;
  onSuccessSendPush?: boolean;
  onSuccessPushTitle?: string | null;
  onSuccessPushBody?: string | null;
  onFailureAddTag?: string | null; // например, "нет Ватсапп"

  // Параметры ADD_TAG
  tagToAdd?: string | null;

  // Параметры CREATE_TASK
  taskTitle?: string | null;
  taskType?: string | null; // CALL | MEETING | MESSAGE | TASK
  taskDueOffsetMinutes?: number; // через сколько минут от срабатывания

  // Параметры SEND_PUSH
  pushTitle?: string | null;
  pushBody?: string | null;

  // Параметры MOVE_STAGE
  targetStageId?: string | null;

  hitsCount: number;
  lastHitAt?: string | null;
  createdAt: string;
}

export function isPipelineTriggersInitialized(raw: unknown): boolean {
  if (Array.isArray(raw)) return raw.length > 0;
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (obj.initialized === true) return true;
    if (Array.isArray(obj.triggers) && obj.triggers.length > 0) return true;
  }
  return false;
}

export function wrapPipelineTriggers(triggers: PipelineTriggerRule[]): {
  initialized: true;
  triggers: PipelineTriggerRule[];
} {
  return { initialized: true, triggers };
}

export function normalizePipelineTriggers(raw: unknown): PipelineTriggerRule[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).triggers)
    ? ((raw as Record<string, unknown>).triggers as unknown[])
    : [];

  const result: PipelineTriggerRule[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : "";
    const pipelineId =
      typeof obj.pipelineId === "string" && obj.pipelineId.trim() ? obj.pipelineId.trim() : "";
    const stageId =
      typeof obj.stageId === "string" && obj.stageId.trim() ? obj.stageId.trim() : "";
    if (!id || !pipelineId || !stageId) continue;

    const actionType = (
      ["SEND_WHATSAPP", "ADD_TAG", "CREATE_TASK", "SEND_PUSH", "MOVE_STAGE"].includes(
        String(obj.actionType)
      )
        ? obj.actionType
        : "SEND_WHATSAPP"
    ) as TriggerActionType;

    const eventType = (
      obj.eventType === "ON_DEAL_CREATED" ? "ON_DEAL_CREATED" : "ON_STAGE_ENTER"
    ) as TriggerEventType;

    const sourceCondition = (
      ["ALL", "CALLO", "WHATSAPP_CODE", "WHATSAPP_ANY"].includes(String(obj.sourceCondition))
        ? obj.sourceCondition
        : "ALL"
    ) as TriggerSourceCondition;

    result.push({
      id,
      name:
        typeof obj.name === "string" && obj.name.trim()
          ? obj.name.trim()
          : "Автотриггер",
      pipelineId,
      stageId,
      isActive: obj.isActive !== false,
      eventType,
      sourceCondition,
      delaySeconds:
        typeof obj.delaySeconds === "number" && obj.delaySeconds >= 0
          ? Math.min(obj.delaySeconds, 3600)
          : 0,
      actionType,
      whatsappMessages: Array.isArray(obj.whatsappMessages)
        ? obj.whatsappMessages
            .filter((m): m is string => typeof m === "string" && m.trim().length > 0)
        : [],
      skipIfManagerReplied: obj.skipIfManagerReplied === true,
      onSuccessMoveToStageId:
        typeof obj.onSuccessMoveToStageId === "string" && obj.onSuccessMoveToStageId.trim()
          ? obj.onSuccessMoveToStageId.trim()
          : null,
      onSuccessSendPush: obj.onSuccessSendPush === true,
      onSuccessPushTitle:
        typeof obj.onSuccessPushTitle === "string" ? obj.onSuccessPushTitle : null,
      onSuccessPushBody:
        typeof obj.onSuccessPushBody === "string" ? obj.onSuccessPushBody : null,
      onFailureAddTag:
        typeof obj.onFailureAddTag === "string" && obj.onFailureAddTag.trim()
          ? obj.onFailureAddTag.trim()
          : null,
      tagToAdd:
        typeof obj.tagToAdd === "string" && obj.tagToAdd.trim() ? obj.tagToAdd.trim() : null,
      taskTitle:
        typeof obj.taskTitle === "string" && obj.taskTitle.trim() ? obj.taskTitle.trim() : null,
      taskType:
        typeof obj.taskType === "string" && obj.taskType.trim() ? obj.taskType.trim() : "CALL",
      taskDueOffsetMinutes:
        typeof obj.taskDueOffsetMinutes === "number" && obj.taskDueOffsetMinutes >= 0
          ? obj.taskDueOffsetMinutes
          : 60,
      pushTitle:
        typeof obj.pushTitle === "string" && obj.pushTitle.trim() ? obj.pushTitle.trim() : null,
      pushBody:
        typeof obj.pushBody === "string" && obj.pushBody.trim() ? obj.pushBody.trim() : null,
      targetStageId:
        typeof obj.targetStageId === "string" && obj.targetStageId.trim()
          ? obj.targetStageId.trim()
          : null,
      hitsCount: typeof obj.hitsCount === "number" && obj.hitsCount >= 0 ? obj.hitsCount : 0,
      lastHitAt: typeof obj.lastHitAt === "string" ? obj.lastHitAt : null,
      createdAt:
        typeof obj.createdAt === "string" ? obj.createdAt : new Date().toISOString(),
    });
  }

  return result;
}
