"use client";

import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PipelineTriggerRule,
  TriggerActionType,
  TriggerEventType,
  TriggerSourceCondition,
} from "@/lib/pipelineTriggers";
import {
  deletePipelineTriggerAction,
  savePipelineTriggerAction,
  togglePipelineTriggerAction,
} from "../pipelineTriggerActions";
import {
  Zap,
  Plus,
  ArrowLeft,
  MessageCircle,
  Tag,
  CheckSquare,
  Bell,
  ArrowRightCircle,
  Clock,
  Power,
  Edit2,
  Trash2,
  X,
  Check,
  AlertCircle,
  Activity,
} from "lucide-react";

interface StageInfo {
  id: string;
  name: string;
  color: string;
  type: string;
}

interface PipelineInfo {
  id: string;
  name: string;
  stages: StageInfo[];
}

interface PipelineTriggersManagerProps {
  initialTriggers: PipelineTriggerRule[];
  pipelines: PipelineInfo[];
  isAdmin: boolean;
}

const ACTION_META: Record<
  TriggerActionType,
  { label: string; short: string; colorClass: string; badgeBg: string; icon: any }
> = {
  SEND_WHATSAPP: {
    label: "Отправить WhatsApp",
    short: "WhatsApp",
    colorClass: "text-emerald-600",
    badgeBg: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: MessageCircle,
  },
  ADD_TAG: {
    label: "Добавить тег",
    short: "Тег",
    colorClass: "text-purple-600",
    badgeBg: "bg-purple-50 text-purple-700 border-purple-200",
    icon: Tag,
  },
  CREATE_TASK: {
    label: "Поставить задачу",
    short: "Задача",
    colorClass: "text-blue-600",
    badgeBg: "bg-blue-50 text-blue-700 border-blue-200",
    icon: CheckSquare,
  },
  SEND_PUSH: {
    label: "Отправить Push",
    short: "Push",
    colorClass: "text-amber-600",
    badgeBg: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Bell,
  },
  MOVE_STAGE: {
    label: "Переместить этап",
    short: "Этап",
    colorClass: "text-indigo-600",
    badgeBg: "bg-indigo-50 text-indigo-700 border-indigo-200",
    icon: ArrowRightCircle,
  },
};

const SOURCE_LABELS: Record<TriggerSourceCondition, string> = {
  ALL: "Все сделки",
  CALLO: "Автообзвон Callo",
  WHATSAPP_CODE: "WhatsApp с кодом",
  WHATSAPP_ANY: "Любые из WhatsApp",
};

export function PipelineTriggersManager({
  initialTriggers,
  pipelines,
  isAdmin,
}: PipelineTriggersManagerProps) {
  const router = useRouter();
  const [triggers, setTriggers] = useState<PipelineTriggerRule[]>(initialTriggers);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>(
    pipelines[0]?.id || ""
  );
  const [mounted, setMounted] = useState(false);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [stageId, setStageId] = useState("");
  const [eventType, setEventType] = useState<TriggerEventType>("ON_STAGE_ENTER");
  const [sourceCondition, setSourceCondition] = useState<TriggerSourceCondition>("ALL");
  const [delaySeconds, setDelaySeconds] = useState(0);
  const [actionType, setActionType] = useState<TriggerActionType>("SEND_WHATSAPP");

  // Action-specific fields
  const [whatsappMessages, setWhatsappMessages] = useState<string[]>([""]);
  const [skipIfManagerReplied, setSkipIfManagerReplied] = useState(false);
  const [onSuccessMoveToStageId, setOnSuccessMoveToStageId] = useState("");
  const [onSuccessSendPush, setOnSuccessSendPush] = useState(false);
  const [onSuccessPushTitle, setOnSuccessPushTitle] = useState("");
  const [onSuccessPushBody, setOnSuccessPushBody] = useState("");
  const [onFailureAddTag, setOnFailureAddTag] = useState("");

  const [tagToAdd, setTagToAdd] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskType, setTaskType] = useState("CALL");
  const [taskDueOffsetMinutes, setTaskDueOffsetMinutes] = useState(60);
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");
  const [targetStageId, setTargetStageId] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const activePipeline = useMemo(
    () => pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0] || null,
    [pipelines, selectedPipelineId]
  );

  const triggersByStage = useMemo(() => {
    const map = new Map<string, PipelineTriggerRule[]>();
    if (!activePipeline) return map;
    for (const st of activePipeline.stages) {
      map.set(st.id, []);
    }
    for (const trg of triggers) {
      if (trg.pipelineId !== activePipeline.id) continue;
      const list = map.get(trg.stageId);
      if (list) list.push(trg);
    }
    return map;
  }, [activePipeline, triggers]);

  const openCreateModal = (forStageId: string) => {
    if (!isAdmin) return;
    setEditingId(null);
    setName("");
    setStageId(forStageId);
    setEventType("ON_STAGE_ENTER");
    setSourceCondition("ALL");
    setDelaySeconds(0);
    setActionType("SEND_WHATSAPP");
    setWhatsappMessages([""]);
    setSkipIfManagerReplied(true);
    setOnSuccessMoveToStageId("");
    setOnSuccessSendPush(false);
    setOnSuccessPushTitle("");
    setOnSuccessPushBody("");
    setOnFailureAddTag("");
    setTagToAdd("");
    setTaskTitle("");
    setTaskType("CALL");
    setTaskDueOffsetMinutes(60);
    setPushTitle("");
    setPushBody("");
    setTargetStageId("");
    setError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (trg: PipelineTriggerRule) => {
    if (!isAdmin) return;
    setEditingId(trg.id);
    setName(trg.name);
    setStageId(trg.stageId);
    setEventType(trg.eventType);
    setSourceCondition(trg.sourceCondition);
    setDelaySeconds(trg.delaySeconds || 0);
    setActionType(trg.actionType);
    setWhatsappMessages(
      trg.whatsappMessages && trg.whatsappMessages.length > 0 ? [...trg.whatsappMessages] : [""]
    );
    setSkipIfManagerReplied(Boolean(trg.skipIfManagerReplied));
    setOnSuccessMoveToStageId(trg.onSuccessMoveToStageId || "");
    setOnSuccessSendPush(Boolean(trg.onSuccessSendPush));
    setOnSuccessPushTitle(trg.onSuccessPushTitle || "");
    setOnSuccessPushBody(trg.onSuccessPushBody || "");
    setOnFailureAddTag(trg.onFailureAddTag || "");
    setTagToAdd(trg.tagToAdd || "");
    setTaskTitle(trg.taskTitle || "");
    setTaskType(trg.taskType || "CALL");
    setTaskDueOffsetMinutes(trg.taskDueOffsetMinutes ?? 60);
    setPushTitle(trg.pushTitle || "");
    setPushBody(trg.pushBody || "");
    setTargetStageId(trg.targetStageId || "");
    setError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePipeline || !stageId) return;

    setSaving(true);
    setError(null);

    const res = await savePipelineTriggerAction({
      id: editingId || undefined,
      name: name.trim() || ACTION_META[actionType].label,
      pipelineId: activePipeline.id,
      stageId,
      eventType,
      sourceCondition,
      delaySeconds,
      actionType,
      whatsappMessages,
      skipIfManagerReplied,
      onSuccessMoveToStageId: onSuccessMoveToStageId || null,
      onSuccessSendPush,
      onSuccessPushTitle: onSuccessPushTitle || null,
      onSuccessPushBody: onSuccessPushBody || null,
      onFailureAddTag: onFailureAddTag || null,
      tagToAdd: tagToAdd || null,
      taskTitle: taskTitle || null,
      taskType,
      taskDueOffsetMinutes,
      pushTitle: pushTitle || null,
      pushBody: pushBody || null,
      targetStageId: targetStageId || null,
    });

    setSaving(false);

    if (!res.success) {
      setError(res.error || "Ошибка сохранения триггера");
    } else {
      if (res.triggers) setTriggers(res.triggers);
      setIsModalOpen(false);
      router.refresh();
    }
  };

  const handleToggle = async (trg: PipelineTriggerRule) => {
    if (!isAdmin) return;
    const res = await togglePipelineTriggerAction(trg.id, !trg.isActive);
    if (res.success && res.triggers) {
      setTriggers(res.triggers);
      router.refresh();
    }
  };

  const handleDelete = async (trg: PipelineTriggerRule) => {
    if (!isAdmin) return;
    if (!confirm(`Удалить автотриггер «${trg.name}»?`)) return;
    const res = await deletePipelineTriggerAction(trg.id);
    if (res.success && res.triggers) {
      setTriggers(res.triggers);
      router.refresh();
    }
  };

  const formatDelay = (sec: number) => {
    if (!sec || sec <= 0) return "Сразу";
    if (sec < 60) return `Через ${sec} сек`;
    const mins = Math.round(sec / 60);
    return `Через ${mins} мин`;
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="space-y-1">
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Назад в Настройки</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Автотриггеры в воронках (Digital Pipeline)
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Настройка автоматических действий на каждом этапе воронки по модели amoCRM: WhatsApp-сообщения, теги, задачи, Push и переводы этапов
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Pipeline Selector Tabs (amoCRM style) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {pipelines.map((p) => {
          const isSelected = activePipeline?.id === p.id;
          const activeCount = triggers.filter((t) => t.pipelineId === p.id && t.isActive).length;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPipelineId(p.id)}
              className={`min-h-[42px] md:min-h-0 px-4 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                isSelected
                  ? "bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-600/20"
                  : "bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700"
              }`}
            >
              <span>{p.name}</span>
              {activeCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    isSelected
                      ? "bg-white/20 text-white"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {activeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Digital Pipeline Stage Columns Board (amoCRM style) */}
      {activePipeline && (
        <div className="kanban-scroll-area overflow-x-auto pb-4">
          <div className="flex items-stretch gap-3.5 min-w-max">
            {activePipeline.stages.map((stage) => {
              const stageTriggers = triggersByStage.get(stage.id) || [];

              return (
                <div
                  key={stage.id}
                  className="w-[295px] sm:w-[310px] bg-slate-50/90 rounded-2xl border border-slate-200/90 flex flex-col overflow-hidden shrink-0 shadow-xs"
                >
                  {/* Colored Stage Header */}
                  <div
                    className="h-1.5 w-full shrink-0"
                    style={{ backgroundColor: stage.color || "#3b82f6" }}
                  />
                  <div className="px-3.5 py-3 bg-white border-b border-slate-200/80 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: stage.color || "#3b82f6" }}
                      />
                      <h3 className="text-xs font-bold text-slate-900 truncate" title={stage.name}>
                        {stage.name}
                      </h3>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">
                      {stageTriggers.length}
                    </span>
                  </div>

                  {/* Triggers Stack */}
                  <div className="p-3 space-y-2.5 flex-1">
                    {stageTriggers.map((trg) => {
                      const meta = ACTION_META[trg.actionType];
                      const ActionIcon = meta.icon;
                      const moveTarget = trg.onSuccessMoveToStageId
                        ? activePipeline.stages.find((s) => s.id === trg.onSuccessMoveToStageId)
                        : trg.targetStageId
                        ? activePipeline.stages.find((s) => s.id === trg.targetStageId)
                        : null;

                      return (
                        <div
                          key={trg.id}
                          className={`rounded-xl border p-3 space-y-2 transition-all ${
                            trg.isActive
                              ? "bg-white border-slate-200 shadow-xs hover:border-blue-300"
                              : "bg-slate-100/80 border-slate-200/70 opacity-65"
                          }`}
                        >
                          {/* Top Row: Action badge + controls */}
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.badgeBg}`}
                            >
                              <ActionIcon className="w-3 h-3 shrink-0" />
                              <span>{meta.short}</span>
                            </span>

                            {isAdmin && (
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggle(trg)}
                                  title={trg.isActive ? "Выключить" : "Включить"}
                                  className={`p-1 rounded-lg transition-colors cursor-pointer ${
                                    trg.isActive
                                      ? "text-emerald-600 hover:bg-emerald-50"
                                      : "text-slate-400 hover:bg-slate-200"
                                  }`}
                                >
                                  <Power className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(trg)}
                                  title="Редактировать триггер"
                                  className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(trg)}
                                  title="Удалить триггер"
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Title */}
                          <div className="text-xs font-bold text-slate-900 leading-snug">
                            {trg.name}
                          </div>

                          {/* Condition Pills */}
                          <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 font-medium">
                              <Clock className="w-2.5 h-2.5" />
                              {formatDelay(trg.delaySeconds)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 font-medium">
                              {trg.eventType === "ON_DEAL_CREATED" ? "Создание" : "Вход на этап"}
                            </span>
                            {trg.sourceCondition !== "ALL" && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                                {SOURCE_LABELS[trg.sourceCondition]}
                              </span>
                            )}
                          </div>

                          {/* Action Preview */}
                          <div className="text-[11px] text-slate-600 bg-slate-50 rounded-lg p-2 border border-slate-100 space-y-1">
                            {trg.actionType === "SEND_WHATSAPP" && (
                              <>
                                <div className="line-clamp-2 text-slate-700">
                                  {trg.whatsappMessages && trg.whatsappMessages.length > 1
                                    ? `${trg.whatsappMessages.length} сообщ.: «${trg.whatsappMessages[0]}»`
                                    : `«${trg.whatsappMessages?.[0] || ""}»`}
                                </div>
                                {moveTarget && (
                                  <div className="text-[10px] text-emerald-700 font-semibold">
                                    ✓ Успех → этап «{moveTarget.name}»
                                    {trg.onSuccessSendPush ? " + Push" : ""}
                                  </div>
                                )}
                                {trg.onFailureAddTag && (
                                  <div className="text-[10px] text-rose-600 font-medium">
                                    ✕ Ошибка → тег #{trg.onFailureAddTag}
                                  </div>
                                )}
                              </>
                            )}
                            {trg.actionType === "ADD_TAG" && (
                              <div>Тег: <strong className="text-purple-700">#{trg.tagToAdd}</strong></div>
                            )}
                            {trg.actionType === "CREATE_TASK" && (
                              <div>Задача: <strong>{trg.taskTitle}</strong> (+{trg.taskDueOffsetMinutes} мин)</div>
                            )}
                            {trg.actionType === "SEND_PUSH" && (
                              <div>Push: <strong>{trg.pushTitle}</strong></div>
                            )}
                            {trg.actionType === "MOVE_STAGE" && (
                              <div>Перевод → <strong>«{moveTarget?.name || "—"}»</strong></div>
                            )}
                          </div>

                          {/* Hits footer */}
                          <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <Activity className="w-3 h-3" />
                              Срабатываний: <strong className="text-slate-600">{trg.hitsCount || 0}</strong>
                            </span>
                            {!trg.isActive && <span className="text-rose-500 font-semibold">Выкл</span>}
                          </div>
                        </div>
                      );
                    })}

                    {/* Add Trigger Button inside Stage Column (amoCRM style) */}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => openCreateModal(stage.id)}
                        className="w-full py-2.5 px-3 rounded-xl border-2 border-dashed border-slate-300/90 hover:border-blue-400 hover:bg-blue-50/50 text-slate-500 hover:text-blue-700 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Добавить триггер</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= TRIGGER EDITOR MODAL ================= */}
      {isModalOpen && mounted && activePipeline &&
        createPortal(
          <div className="fixed inset-0 !m-0 z-50 flex items-end md:items-center justify-center md:p-4">
            <div
              onClick={() => setIsModalOpen(false)}
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            />
            <form
              onSubmit={handleSave}
              className="relative z-10 w-full md:max-w-2xl max-h-[92dvh] bg-white rounded-t-3xl md:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {editingId ? "Редактировать автотриггер" : "Новый автотриггер"}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Воронка: {activePipeline.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
                {/* Basic info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Название триггера *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Например: Приветствие в WhatsApp после заявки"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Этап срабатывания
                    </label>
                    <select
                      value={stageId}
                      onChange={(e) => setStageId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                    >
                      {activePipeline.stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Событие запуска
                    </label>
                    <select
                      value={eventType}
                      onChange={(e) => setEventType(e.target.value as TriggerEventType)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                    >
                      <option value="ON_STAGE_ENTER">При переходе / создании на этапе</option>
                      <option value="ON_DEAL_CREATED">Только при создании новой сделки</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Условие по источнику
                    </label>
                    <select
                      value={sourceCondition}
                      onChange={(e) =>
                        setSourceCondition(e.target.value as TriggerSourceCondition)
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                    >
                      <option value="ALL">Все сделки на этапе</option>
                      <option value="CALLO">Только лиды из автообзвона Callo</option>
                      <option value="WHATSAPP_CODE">Только WhatsApp с кодом рекламы</option>
                      <option value="WHATSAPP_ANY">Любые входящие из WhatsApp</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Задержка (секунд, 0 = сразу)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={delaySeconds}
                      onChange={(e) => setDelaySeconds(Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                    />
                  </div>
                </div>

                {/* Action Type Selector */}
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <label className="block font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                    Выполняемое действие
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {(Object.keys(ACTION_META) as TriggerActionType[]).map((type) => {
                      const meta = ACTION_META[type];
                      const Icon = meta.icon;
                      const active = actionType === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setActionType(type)}
                          className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1 ${
                            active
                              ? "bg-blue-50 border-blue-500 text-blue-800 ring-2 ring-blue-500/20"
                              : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                          }`}
                        >
                          <Icon className={`w-4 h-4 ${meta.colorClass}`} />
                          <span className="text-[11px] font-semibold leading-tight">
                            {meta.short}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Action-specific Settings */}
                {actionType === "SEND_WHATSAPP" && (
                  <div className="space-y-3 p-3.5 rounded-xl bg-emerald-50/40 border border-emerald-200/80">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-900">
                        Сообщения WhatsApp ({whatsappMessages.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setWhatsappMessages((prev) => [...prev, ""])}
                        className="text-[11px] font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Добавить сообщение в цепочку</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {whatsappMessages.map((msg, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
                            <span>Сообщение #{idx + 1}</span>
                            {whatsappMessages.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setWhatsappMessages((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-rose-500 hover:underline cursor-pointer"
                              >
                                Удалить
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={idx === 2 ? 4 : 2}
                            value={msg}
                            onChange={(e) =>
                              setWhatsappMessages((prev) =>
                                prev.map((m, i) => (i === idx ? e.target.value : m))
                              )
                            }
                            placeholder="Текст сообщения (поддерживается *жирный* шрифт WhatsApp)..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-base md:text-xs resize-y"
                          />
                        </div>
                      ))}
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={skipIfManagerReplied}
                        onChange={(e) => setSkipIfManagerReplied(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600 cursor-pointer"
                      />
                      <span>Не отправлять, если менеджер уже ответил клиенту за время задержки</span>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-emerald-200/60">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          После успешной доставки перевести на этап:
                        </label>
                        <select
                          value={onSuccessMoveToStageId}
                          onChange={(e) => setOnSuccessMoveToStageId(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-base md:text-xs"
                        >
                          <option value="">Оставить на текущем этапе</option>
                          {activePipeline.stages.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Если не удалось доставить — тег контакта:
                        </label>
                        <input
                          type="text"
                          value={onFailureAddTag}
                          onChange={(e) => setOnFailureAddTag(e.target.value)}
                          placeholder="Например: нет Ватсапп"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-rose-500 text-base md:text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer font-medium">
                        <input
                          type="checkbox"
                          checked={onSuccessSendPush}
                          onChange={(e) => setOnSuccessSendPush(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600 cursor-pointer"
                        />
                        <span>Отправить Push-уведомление менеджеру после успешной доставки</span>
                      </label>

                      {onSuccessSendPush && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-6">
                          <input
                            type="text"
                            value={onSuccessPushTitle}
                            onChange={(e) => setOnSuccessPushTitle(e.target.value)}
                            placeholder="Заголовок Push (напр. Новая сделка на этапе «Новый лид»)"
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-base md:text-xs"
                          />
                          <input
                            type="text"
                            value={onSuccessPushBody}
                            onChange={(e) => setOnSuccessPushBody(e.target.value)}
                            placeholder="Текст Push (опционально)"
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-base md:text-xs"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {actionType === "ADD_TAG" && (
                  <div className="p-3.5 rounded-xl bg-purple-50/40 border border-purple-200/80">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Тег для добавления к контакту и сделке *
                    </label>
                    <input
                      type="text"
                      value={tagToAdd}
                      onChange={(e) => setTagToAdd(e.target.value)}
                      placeholder="Например: VIP или Прогрев"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                    />
                  </div>
                )}

                {actionType === "CREATE_TASK" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-blue-50/40 border border-blue-200/80">
                    <div className="sm:col-span-3">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Название задачи *
                      </label>
                      <input
                        type="text"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="Например: Перезвонить клиенту и провести диагностику"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Тип задачи</label>
                      <select
                        value={taskType}
                        onChange={(e) => setTaskType(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                      >
                        <option value="CALL">Звонок</option>
                        <option value="MEETING">Встреча</option>
                        <option value="MESSAGE">Написать</option>
                        <option value="TASK">Задача</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Срок выполнения (через минут)
                      </label>
                      <input
                        type="number"
                        min={5}
                        value={taskDueOffsetMinutes}
                        onChange={(e) => setTaskDueOffsetMinutes(Number(e.target.value) || 60)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                      />
                    </div>
                  </div>
                )}

                {actionType === "SEND_PUSH" && (
                  <div className="grid grid-cols-1 gap-3 p-3.5 rounded-xl bg-amber-50/40 border border-amber-200/80">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Заголовок Push-уведомления *
                      </label>
                      <input
                        type="text"
                        value={pushTitle}
                        onChange={(e) => setPushTitle(e.target.value)}
                        placeholder="Например: Сделка перешла на этап КП"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Текст уведомления
                      </label>
                      <input
                        type="text"
                        value={pushBody}
                        onChange={(e) => setPushBody(e.target.value)}
                        placeholder="Дополнительный текст..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                      />
                    </div>
                  </div>
                )}

                {actionType === "MOVE_STAGE" && (
                  <div className="p-3.5 rounded-xl bg-indigo-50/40 border border-indigo-200/80">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Целевой этап воронки *
                    </label>
                    <select
                      value={targetStageId}
                      onChange={(e) => setTargetStageId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-base md:text-xs"
                    >
                      <option value="">Выберите этап...</option>
                      {activePipeline.stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 flex items-center justify-end gap-2 shrink-0 tg-safe-bottom">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{saving ? "Сохранение..." : "Сохранить триггер"}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
