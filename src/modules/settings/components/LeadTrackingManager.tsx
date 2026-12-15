"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  buildWhatsappTrackingLink,
  LeadRoutingMatchMode,
  matchWhatsappRoutingRule,
  WhatsappLeadRoutingRule,
} from "@/lib/whatsappLeadRouting";
import {
  deleteLeadRoutingRuleAction,
  saveLeadRoutingRuleAction,
  toggleLeadRoutingRuleAction,
} from "../leadRoutingActions";
import {
  Target,
  Plus,
  Edit2,
  Trash2,
  Check,
  Copy,
  Sparkles,
  GitBranch,
  Tag,
  ArrowLeft,
  AlertCircle,
  Search,
  Power,
  Link2,
  Activity,
} from "lucide-react";

interface PipelineInfo {
  id: string;
  name: string;
  stages: {
    id: string;
    name: string;
    color: string;
    type: string;
  }[];
}

interface LeadTrackingManagerProps {
  initialRules: WhatsappLeadRoutingRule[];
  pipelines: PipelineInfo[];
  whatsappPhone: string | null;
  isAdmin: boolean;
}

export function LeadTrackingManager({
  initialRules,
  pipelines,
  whatsappPhone,
  isAdmin,
}: LeadTrackingManagerProps) {
  const router = useRouter();
  const [rules, setRules] = useState<WhatsappLeadRoutingRule[]>(initialRules);

  // Form state (create or edit)
  const defaultTargetPipeline = useMemo(() => {
    return (
      pipelines.find((p) => {
        const l = p.name.toLowerCase();
        return l.includes("таргет") && l.includes("instagram");
      }) ||
      pipelines.find((p) => p.name.toLowerCase().includes("таргет")) ||
      pipelines[0]
    );
  }, [pipelines]);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [matchMode, setMatchMode] = useState<LeadRoutingMatchMode>("EXACT_CODE");
  const [pipelineId, setPipelineId] = useState(defaultTargetPipeline?.id || "");
  const [stageId, setStageId] = useState(defaultTargetPipeline?.stages[0]?.id || "");
  const [tag, setTag] = useState("");
  const [source, setSource] = useState(defaultTargetPipeline?.name || "Таргет Instagram");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Copy feedback
  const [copiedRuleId, setCopiedRuleId] = useState<string | null>(null);

  // Live message tester
  const [testMessage, setTestMessage] = useState(
    "Здравствуйте! Увидел рекламу, код DENKAZ-1. Хочу узнать подробнее."
  );

  const selectedPipelineObj = useMemo(
    () => pipelines.find((p) => p.id === pipelineId) || null,
    [pipelines, pipelineId]
  );

  const testMatch = useMemo(
    () => matchWhatsappRoutingRule(testMessage, rules),
    [testMessage, rules]
  );

  const testMatchedPipeline = useMemo(() => {
    if (!testMatch) return null;
    const pipe = pipelines.find((p) => p.id === testMatch.rule.pipelineId);
    if (!pipe) return null;
    const st =
      (testMatch.rule.stageId && pipe.stages.find((s) => s.id === testMatch.rule.stageId)) ||
      pipe.stages.find((s) => s.type === "OPEN") ||
      pipe.stages[0];
    return { pipe, stage: st };
  }, [testMatch, pipelines]);

  const openNewForm = () => {
    setEditingId(null);
    setName("");
    setCode("");
    setMatchMode("EXACT_CODE");
    const pipe = defaultTargetPipeline;
    setPipelineId(pipe?.id || "");
    setStageId(pipe?.stages[0]?.id || "");
    setTag("");
    setSource(pipe?.name || "Таргет Instagram");
    setError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (rule: WhatsappLeadRoutingRule) => {
    setEditingId(rule.id);
    setName(rule.name);
    setCode(rule.code);
    setMatchMode(rule.matchMode);
    setPipelineId(rule.pipelineId);
    const pipe = pipelines.find((p) => p.id === rule.pipelineId);
    setStageId(rule.stageId || pipe?.stages[0]?.id || "");
    setTag(rule.tag || "");
    setSource(rule.source || pipe?.name || "");
    setError(null);
    setIsFormOpen(true);
  };

  const handlePipelineChange = (nextPipeId: string) => {
    setPipelineId(nextPipeId);
    const pipe = pipelines.find((p) => p.id === nextPipeId);
    if (pipe) {
      setStageId(pipe.stages[0]?.id || "");
      if (!editingId) {
        setSource(pipe.name);
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !pipelineId) return;

    setSaving(true);
    setError(null);

    const res = await saveLeadRoutingRuleAction({
      id: editingId || undefined,
      name: name.trim() || `Креатив ${code.trim()}`,
      code: code.trim(),
      matchMode,
      pipelineId,
      stageId: stageId || null,
      tag: tag.trim() || null,
      source: source.trim() || null,
    });

    setSaving(false);

    if (!res.success) {
      setError(res.error || "Ошибка сохранения правила");
    } else {
      if (res.rules) setRules(res.rules);
      setIsFormOpen(false);
      router.refresh();
    }
  };

  const handleToggle = async (rule: WhatsappLeadRoutingRule) => {
    if (!isAdmin) return;
    const res = await toggleLeadRoutingRuleAction(rule.id, !rule.isActive);
    if (res.success && res.rules) {
      setRules(res.rules);
      router.refresh();
    }
  };

  const handleDelete = async (rule: WhatsappLeadRoutingRule) => {
    if (!isAdmin) return;
    if (!confirm(`Удалить правило отслеживания «${rule.name}» (${rule.code})?`)) return;
    const res = await deleteLeadRoutingRuleAction(rule.id);
    if (res.success && res.rules) {
      setRules(res.rules);
      router.refresh();
    }
  };

  const handleCopyLink = (rule: WhatsappLeadRoutingRule) => {
    const link = buildWhatsappTrackingLink({
      whatsappPhone,
      code: rule.code,
    });
    navigator.clipboard.writeText(link);
    setCopiedRuleId(rule.id);
    setTimeout(() => setCopiedRuleId(null), 2200);
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div className="space-y-1">
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Назад в Настройки</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <Target className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Отслеживание лидов по кодам (Таргет / Реклама)
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Автоматическое распределение входящих WhatsApp-лидов по воронкам и тегирование по коду рекламного креатива
              </p>
            </div>
          </div>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openNewForm}
            className="min-h-[44px] md:min-h-0 px-4 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-purple-600/20 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>+ Добавить код отслеживания</span>
          </button>
        )}
      </div>

      {/* Info Banner */}
      <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-4 text-xs text-purple-950 space-y-1.5">
        <div className="font-bold flex items-center gap-1.5 text-purple-800">
          <Sparkles className="w-4 h-4 text-purple-600 shrink-0" />
          <span>Как работает маршрутизация (модель amoCRM / Bitrix24)</span>
        </div>
        <p className="text-purple-900/80 leading-relaxed">
          Когда клиент пишет в WhatsApp приветственное сообщение с кодом (например,{" "}
          <code className="px-1.5 py-0.5 rounded bg-white border border-purple-200 font-mono font-bold text-purple-800">
            DENKAZ-1
          </code>
          ), CRM автоматически распознаёт креатив, направляет сделку в выбранную воронку и помечает контакт и сделку соответствующим тегом.
          Если указать маску с звёздочкой (например,{" "}
          <code className="px-1.5 py-0.5 rounded bg-white border border-purple-200 font-mono font-bold text-purple-800">
            DENKAZ-*
          </code>
          ), система сама поймает любой новый код (<code className="font-mono">DENKAZ-2</code>,{" "}
          <code className="font-mono">DENKAZ-3</code>...) и выставит его тегом! Все остальные сообщения без кода идут по стандартному маршруту в «WhatsApp входящие».
        </p>
      </div>

      {/* Create / Edit Rule Form */}
      {isFormOpen && isAdmin && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-2xl border-2 border-purple-300 shadow-lg p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">
              {editingId ? "Редактировать правило отслеживания" : "Новое правило отслеживания"}
            </h2>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              Отмена
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            {/* Код отслеживания */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Код в сообщении *
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => {
                  const val = e.target.value;
                  setCode(val);
                  if (val.endsWith("*")) {
                    setMatchMode("PREFIX_WILDCARD");
                  }
                  if (!editingId && !val.endsWith("*")) {
                    setTag(val.trim());
                  }
                }}
                placeholder="DENKAZ-1 или DENKAZ-*"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono font-bold text-base md:text-xs"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Поиск без учёта регистра. <code className="font-mono">DENKAZ-1</code> не сработает на <code className="font-mono">DENKAZ-10</code>.
              </p>
            </div>

            {/* Режим распознавания */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Режим распознавания
              </label>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as LeadRoutingMatchMode)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
              >
                <option value="EXACT_CODE">Точный код (например: DENKAZ-1)</option>
                <option value="PREFIX_WILDCARD">
                  Префикс-маска (например: DENKAZ-* → тег = найденный код)
                </option>
              </select>
            </div>

            {/* Название креатива / правила */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Название правила / креатива
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Таргет Instagram — Креатив 2"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
              />
            </div>

            {/* Тег */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Тег для контакта и сделки
              </label>
              <input
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder={
                  matchMode === "PREFIX_WILDCARD"
                    ? "Оставьте пустым — выставится сам найденный код"
                    : "По умолчанию равен коду (DENKAZ-1)"
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
              />
            </div>

            {/* Целевая воронка */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Целевая воронка *
              </label>
              <select
                required
                value={pipelineId}
                onChange={(e) => handlePipelineChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
              >
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Целевой этап */}
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Этап воронки
              </label>
              <select
                value={stageId}
                onChange={(e) => setStageId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
              >
                {(selectedPipelineObj?.stages || []).map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Источник лида */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Источник лида (запишется в поле «Источник» контакта и сделки)
              </label>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="Таргет Instagram"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? "Сохранение..." : "Сохранить правило"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Rules List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Активные правила маршрутизации ({rules.length})
          </h2>
        </div>

        {rules.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Target className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs text-slate-500">
              Пока нет ни одного правила отслеживания кодов. Добавьте первый код (например,{" "}
              <strong className="font-mono">DENKAZ-1</strong>).
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rules.map((rule) => {
              const pipe = pipelines.find((p) => p.id === rule.pipelineId);
              const stage =
                (rule.stageId && pipe?.stages.find((s) => s.id === rule.stageId)) ||
                pipe?.stages.find((s) => s.type === "OPEN") ||
                pipe?.stages[0];

              return (
                <div
                  key={rule.id}
                  className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                    rule.isActive ? "bg-white" : "bg-slate-50/70 opacity-70"
                  }`}
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Code Pill */}
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 border border-purple-200 font-mono font-bold text-xs">
                        {rule.code}
                      </span>

                      <span className="font-bold text-sm text-slate-900">{rule.name}</span>

                      {rule.matchMode === "PREFIX_WILDCARD" && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold">
                          Префикс-маска
                        </span>
                      )}

                      {!rule.isActive && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-semibold">
                          Выключено
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      {/* Target Pipeline & Stage */}
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200/80 font-medium">
                        <GitBranch className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>{pipe?.name || "Воронка удалена"}</span>
                        {stage && (
                          <>
                            <span className="text-slate-400">→</span>
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: stage.color || "#3b82f6" }}
                            />
                            <span className="font-semibold text-slate-800">{stage.name}</span>
                          </>
                        )}
                      </span>

                      {/* Tag */}
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                        <Tag className="w-3 h-3 shrink-0" />
                        <span>
                          #{rule.tag || (rule.matchMode === "PREFIX_WILDCARD" ? "<найденный код>" : rule.code)}
                        </span>
                      </span>

                      {/* Source */}
                      {rule.source && (
                        <span className="text-[11px] text-slate-500">
                          Источник: <strong className="text-slate-700">{rule.source}</strong>
                        </span>
                      )}

                      {/* Hits stats */}
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Activity className="w-3 h-3 text-slate-400" />
                        <span>
                          Лидов: <strong className="text-slate-800">{rule.hitsCount || 0}</strong>
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyLink(rule)}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 text-slate-600 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      title="Скопировать готовую ссылку wa.me для рекламы с этим кодом"
                    >
                      {copiedRuleId === rule.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Скопировано</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Ссылка wa.me</span>
                        </>
                      )}
                    </button>

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggle(rule)}
                          title={rule.isActive ? "Выключить правило" : "Включить правило"}
                          className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                            rule.isActive
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              : "border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-700"
                          }`}
                        >
                          <Power className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditForm(rule)}
                          title="Редактировать"
                          className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(rule)}
                          title="Удалить"
                          className="p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Tester (amoCRM / Bitrix style preview) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
          <Search className="w-4 h-4 text-purple-600" />
          <span>Проверка распознавания приветственного сообщения</span>
        </div>

        <input
          type="text"
          value={testMessage}
          onChange={(e) => setTestMessage(e.target.value)}
          placeholder="Вставьте пример текста сообщения от лида..."
          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 text-base md:text-xs"
        />

        {testMatch && testMatchedPipeline ? (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Распознан код <strong className="font-mono">{testMatch.matchedCode}</strong> → воронка{" "}
              <strong>«{testMatchedPipeline.pipe.name}»</strong> (этап{" "}
              <strong>«{testMatchedPipeline.stage?.name}»</strong>), тег{" "}
              <strong className="text-emerald-700">#{testMatch.resolvedTag}</strong>
            </span>
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            Код отслеживания не найден — сообщение пойдёт по стандартному маршруту (в «WhatsApp входящие» или к текущей сделке контакта).
          </div>
        )}
      </div>
    </div>
  );
}
