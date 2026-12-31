"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BroadcastChannel } from "@prisma/client";
import {
  BroadcastCampaignDTO,
  BroadcastContactDTO,
  BroadcastPipelineDTO,
  EmailSignatureDTO,
} from "../types";
import {
  createOrUpdateBroadcastAction,
  sendTestBroadcastAction,
} from "../actions";
import {
  BroadcastAudienceFilter,
  getContactCity,
  getContactStatus,
  getDefaultAntiBanSettings,
  resolveBroadcastRecipients,
} from "@/lib/broadcastUtils";
import {
  X,
  Mail,
  MessageCircle,
  Users,
  Code2,
  FileText,
  Image as ImageIcon,
  Calendar,
  ShieldCheck,
  Send,
  Monitor,
  Smartphone,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
} from "lucide-react";

interface BroadcastEditorModalProps {
  isOpen: boolean;
  initialChannel: BroadcastChannel;
  editingCampaign: BroadcastCampaignDTO | null;
  contacts: BroadcastContactDTO[];
  pipelines: BroadcastPipelineDTO[];
  users: { id: string; name: string }[];
  signatures: EmailSignatureDTO[];
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Предложение от DA Marketing</title>
</head>
<body style="margin:0;padding:24px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
    <tr>
      <td style="background:#0f172a;padding:28px 32px;color:#ffffff;">
        <h1 style="margin:0;font-size:22px;font-weight:700;">{Добрый день|Здравствуйте}, {{имя}}!</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 32px;color:#334155;font-size:15px;line-height:1.6;">
        <p style="margin:0 0 16px;">Подготовили для вашей компании <strong>{{компания}}</strong> разбор точек роста в маркетинге и продажах.</p>
        <p style="margin:0 0 24px;">Готовы показать, как увеличить поток целевых заявок уже в ближайший месяц.</p>
        <a href="https://da-marketing.pro" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:10px;">
          Обсудить проект
        </a>
      </td>
    </tr>
  </table>
</body>
</html>`;

function toLocalDatetimeValue(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 3600_000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function BroadcastEditorModal({
  isOpen,
  initialChannel,
  editingCampaign,
  contacts,
  pipelines,
  users,
  signatures,
  onClose,
  onSaved,
}: BroadcastEditorModalProps) {
  const [mounted, setMounted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [channel, setChannel] = useState<BroadcastChannel>(initialChannel);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [bodyHtml, setBodyHtml] = useState(DEFAULT_HTML_TEMPLATE);
  const [isHtmlMode, setIsHtmlMode] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFileName, setImageFileName] = useState<string | null>(null);
  const [signatureId, setSignatureId] = useState<string>("");

  // Audience state
  const [audienceMode, setAudienceMode] = useState<"FILTER" | "MANUAL">("FILTER");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [excludeTags, setExcludeTags] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [selectedCities, setSelectedCities] = useState<string[]>([]);
  const [pipelineId, setPipelineId] = useState("");
  const [stageId, setStageId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [searchFilter, setSearchFilter] = useState("");
  const [manualIds, setManualIds] = useState<string[]>([]);
  const [manualSearch, setManualSearch] = useState("");

  // Schedule & Anti-ban
  const [launchMode, setLaunchMode] = useState<"DRAFT" | "SCHEDULE" | "NOW">("DRAFT");
  const [scheduledAt, setScheduledAt] = useState("");
  const [humanMode, setHumanMode] = useState(true);
  const [minDelaySec, setMinDelaySec] = useState(30);
  const [maxDelaySec, setMaxDelaySec] = useState(75);
  const [batchSize, setBatchSize] = useState(15);
  const [batchPauseMin, setBatchPauseMin] = useState(6);
  const [dailyLimit, setDailyLimit] = useState(80);
  const [respectWorkHours, setRespectWorkHours] = useState(true);
  const [workHoursStart, setWorkHoursStart] = useState(9);
  const [workHoursEnd, setWorkHoursEnd] = useState(20);
  const [checkWhatsappBeforeSend, setCheckWhatsappBeforeSend] = useState(true);

  // Test send
  const [testDestination, setTestDestination] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const defaultSig = signatures.find((s) => s.isDefault) || signatures[0];

    if (editingCampaign) {
      setChannel(editingCampaign.channel);
      setName(editingCampaign.name);
      setSubject(editingCampaign.subject || "");
      setBodyText(editingCampaign.bodyText || "");
      setBodyHtml(editingCampaign.bodyHtml || DEFAULT_HTML_TEMPLATE);
      setIsHtmlMode(editingCampaign.isHtmlMode);
      setImageUrl(editingCampaign.imageUrl);
      setImageFileName(editingCampaign.imageFileName);
      setSignatureId(editingCampaign.signatureId || "");

      const af = editingCampaign.audienceFilter || {};
      setAudienceMode(af.mode || "FILTER");
      setSelectedTags(af.tags || []);
      setExcludeTags(af.excludeTags || []);
      setSelectedStatuses(af.statuses || []);
      setSelectedCities(af.cities || []);
      setPipelineId(af.pipelineId || "");
      setStageId(af.stageId || "");
      setAssignedToId(af.assignedToId || "");
      setSearchFilter(af.search || "");
      setManualIds(af.selectedContactIds || []);

      setLaunchMode(editingCampaign.status === "SCHEDULED" ? "SCHEDULE" : "DRAFT");
      setScheduledAt(toLocalDatetimeValue(editingCampaign.scheduledAt));
      setHumanMode(editingCampaign.humanMode);
      setMinDelaySec(editingCampaign.minDelaySec);
      setMaxDelaySec(editingCampaign.maxDelaySec);
      setBatchSize(editingCampaign.batchSize);
      setBatchPauseMin(editingCampaign.batchPauseMin);
      setDailyLimit(editingCampaign.dailyLimit);
      setRespectWorkHours(editingCampaign.respectWorkHours);
      setWorkHoursStart(editingCampaign.workHoursStart);
      setWorkHoursEnd(editingCampaign.workHoursEnd);
      setCheckWhatsappBeforeSend(editingCampaign.checkWhatsappBeforeSend);
    } else {
      const defaults = getDefaultAntiBanSettings(initialChannel);
      setChannel(initialChannel);
      setName("");
      setSubject("");
      setBodyText("");
      setBodyHtml(DEFAULT_HTML_TEMPLATE);
      setIsHtmlMode(false);
      setImageUrl(null);
      setImageFileName(null);
      setSignatureId(initialChannel === "EMAIL" && defaultSig ? defaultSig.id : "");

      setAudienceMode("FILTER");
      setSelectedTags([]);
      setExcludeTags(initialChannel === "WHATSAPP" ? ["нет Ватсапп"] : []);
      setSelectedStatuses([]);
      setSelectedCities([]);
      setPipelineId("");
      setStageId("");
      setAssignedToId("");
      setSearchFilter("");
      setManualIds([]);

      setLaunchMode("SCHEDULE");
      setScheduledAt(toLocalDatetimeValue(null));
      setHumanMode(defaults.humanMode);
      setMinDelaySec(defaults.minDelaySec);
      setMaxDelaySec(defaults.maxDelaySec);
      setBatchSize(defaults.batchSize);
      setBatchPauseMin(defaults.batchPauseMin);
      setDailyLimit(defaults.dailyLimit);
      setRespectWorkHours(defaults.respectWorkHours);
      setWorkHoursStart(defaults.workHoursStart);
      setWorkHoursEnd(defaults.workHoursEnd);
      setCheckWhatsappBeforeSend(defaults.checkWhatsappBeforeSend);
    }
    setError(null);
    setTestFeedback(null);
  }, [isOpen, initialChannel, editingCampaign, signatures]);

  const switchChannel = (next: BroadcastChannel) => {
    setChannel(next);
    if (!editingCampaign) {
      const defaults = getDefaultAntiBanSettings(next);
      setHumanMode(defaults.humanMode);
      setMinDelaySec(defaults.minDelaySec);
      setMaxDelaySec(defaults.maxDelaySec);
      setBatchSize(defaults.batchSize);
      setBatchPauseMin(defaults.batchPauseMin);
      setDailyLimit(defaults.dailyLimit);
      setRespectWorkHours(defaults.respectWorkHours);
      setWorkHoursStart(defaults.workHoursStart);
      setWorkHoursEnd(defaults.workHoursEnd);
      setCheckWhatsappBeforeSend(defaults.checkWhatsappBeforeSend);
      setExcludeTags(next === "WHATSAPP" ? ["нет Ватсапп"] : []);
    }
  };

  // Available facet options from contacts
  const allTags = useMemo(() => {
    const s = new Set<string>(["нет Ватсапп"]);
    contacts.forEach((c) => c.tags.forEach((t) => s.add(t)));
    return Array.from(s).sort((a, b) => a.localeCompare(b, "ru"));
  }, [contacts]);

  const allStatuses = useMemo(() => {
    const s = new Set<string>();
    contacts.forEach((c) => {
      const st = getContactStatus(c.customFields);
      if (st) s.add(st);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, "ru"));
  }, [contacts]);

  const allCities = useMemo(() => {
    const s = new Set<string>();
    contacts.forEach((c) => {
      const ct = getContactCity(c.customFields);
      if (ct) s.add(ct);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, "ru"));
  }, [contacts]);

  const activePipeline = pipelines.find((p) => p.id === pipelineId);

  const audienceFilter: BroadcastAudienceFilter = useMemo(
    () => ({
      mode: audienceMode,
      tags: selectedTags,
      excludeTags,
      statuses: selectedStatuses,
      cities: selectedCities,
      pipelineId: pipelineId || undefined,
      stageId: stageId || undefined,
      assignedToId: assignedToId || undefined,
      search: searchFilter || undefined,
      selectedContactIds: manualIds,
    }),
    [
      audienceMode,
      selectedTags,
      excludeTags,
      selectedStatuses,
      selectedCities,
      pipelineId,
      stageId,
      assignedToId,
      searchFilter,
      manualIds,
    ]
  );

  const matchedRecipients = useMemo(
    () => resolveBroadcastRecipients(contacts, channel, audienceFilter),
    [contacts, channel, audienceFilter]
  );

  const manualContactList = useMemo(() => {
    const q = manualSearch.trim().toLowerCase();
    return contacts
      .filter((c) => {
        if (channel === "EMAIL" && !c.email?.trim()) return false;
        if (channel === "WHATSAPP" && !c.phone?.trim()) return false;
        if (!q) return true;
        return [c.name, c.company || "", c.email || "", c.phone || ""]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 120);
  }, [contacts, channel, manualSearch]);

  const toggleArr = (list: string[], value: string, setter: (v: string[]) => void) => {
    setter(list.includes(value) ? list.filter((i) => i !== value) : [...list, value]);
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError("Размер картинки не должен превышать 4 МБ");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageUrl(reader.result);
        setImageFileName(file.name);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const insertSnippet = (snippet: string) => {
    if (channel === "EMAIL" && isHtmlMode) {
      setBodyHtml((prev) => `${prev}${snippet}`);
    } else {
      setBodyText((prev) => `${prev}${snippet}`);
    }
  };

  const selectedSignature = signatures.find((s) => s.id === signatureId);

  const htmlPreviewSrcDoc = useMemo(() => {
    let html = bodyHtml || "";
    html = html
      .replace(/\{\{\s*(имя|name)\s*\}\}/gi, "Алексей")
      .replace(/\{\{\s*(компания|company)\s*\}\}/gi, "ТОО Пример");
    if (selectedSignature?.htmlContent) {
      const sigBlock = `<div style="margin-top:20px;padding-top:12px;border-top:1px solid #e2e8f0;">${selectedSignature.htmlContent}</div>`;
      html = /<\/body\s*>/i.test(html)
        ? html.replace(/<\/body\s*>/i, `${sigBlock}</body>`)
        : `${html}${sigBlock}`;
    }
    return html;
  }, [bodyHtml, selectedSignature]);

  const estimatedDurationMin = useMemo(() => {
    const n = matchedRecipients.length;
    if (n <= 1) return 0;
    const avgDelay = humanMode ? (minDelaySec + maxDelaySec) / 2 : 4;
    const batches = batchSize > 0 ? Math.floor((n - 1) / batchSize) : 0;
    const totalSec = (n - 1) * avgDelay + (humanMode ? batches * batchPauseMin * 60 : 0);
    return Math.ceil(totalSec / 60);
  }, [matchedRecipients.length, humanMode, minDelaySec, maxDelaySec, batchSize, batchPauseMin]);

  const handleTestSend = async () => {
    if (!testDestination.trim()) {
      setTestFeedback({
        ok: false,
        msg: channel === "EMAIL" ? "Введите тестовый Email" : "Введите тестовый номер WhatsApp",
      });
      return;
    }
    setTestSending(true);
    setTestFeedback(null);
    const res = await sendTestBroadcastAction({
      channel,
      destination: testDestination.trim(),
      subject,
      bodyText,
      bodyHtml,
      isHtmlMode,
      imageUrl,
      imageFileName,
      signatureId: signatureId || null,
    });
    setTestSending(false);
    setTestFeedback(
      res.success
        ? { ok: true, msg: "Тестовое сообщение отправлено!" }
        : { ok: false, msg: res.error || "Ошибка отправки теста" }
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);

    const res = await createOrUpdateBroadcastAction({
      id: editingCampaign?.id,
      name,
      channel,
      subject,
      bodyText,
      bodyHtml,
      isHtmlMode,
      imageUrl,
      imageFileName,
      signatureId: signatureId || null,
      scheduledAt: launchMode === "SCHEDULE" && scheduledAt ? new Date(scheduledAt).toISOString() : null,
      audienceFilter,
      humanMode,
      minDelaySec,
      maxDelaySec,
      batchSize,
      batchPauseMin,
      dailyLimit,
      respectWorkHours,
      workHoursStart,
      workHoursEnd,
      checkWhatsappBeforeSend,
      launchMode,
    });

    setSaving(false);
    if (!res.success) {
      setError(res.error || "Ошибка сохранения рассылки");
      return;
    }

    onSaved();
    onClose();
  };

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[65] !m-0 flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full h-full md:h-auto md:max-h-[92vh] md:max-w-5xl bg-white md:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top,0px))] border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {editingCampaign ? "Редактирование рассылки" : "Новая рассылка"}
            </h2>
            <div className="hidden sm:flex items-center bg-white border border-slate-200 rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => switchChannel("EMAIL")}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  channel === "EMAIL"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Email (Zoho)
              </button>
              <button
                type="button"
                onClick={() => switchChannel("WHATSAPP")}
                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  channel === "WHATSAPP"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-2 flex items-center justify-center text-slate-500 hover:bg-slate-200 rounded-xl cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mobile Channel Switcher */}
        <div className="sm:hidden px-4 py-2 border-b border-slate-100 bg-white flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => switchChannel("EMAIL")}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border ${
              channel === "EMAIL"
                ? "bg-blue-600 border-blue-600 text-white"
                : "bg-slate-50 border-slate-200 text-slate-700"
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email (Zoho)
          </button>
          <button
            type="button"
            onClick={() => switchChannel("WHATSAPP")}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border ${
              channel === "WHATSAPP"
                ? "bg-emerald-600 border-emerald-600 text-white"
                : "bg-slate-50 border-slate-200 text-slate-700"
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl px-4 py-2.5 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {/* Campaign Name */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Название рассылки
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                channel === "EMAIL"
                  ? "Например: Приглашение на разбор — база Казахстан"
                  : "Например: Напоминание о диагностике — лиды декабрь"
              }
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-base md:text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* ================= STEP 1: AUDIENCE ================= */}
          <section className="border border-slate-200 rounded-2xl p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                1. Получатели
              </h3>
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                    matchedRecipients.length > 0
                      ? channel === "EMAIL"
                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                        : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "bg-amber-50 text-amber-700 border border-amber-200"
                  }`}
                >
                  Найдено: {matchedRecipients.length}{" "}
                  {channel === "EMAIL" ? "email" : "номеров"}
                </span>
                <div className="flex bg-slate-100 rounded-lg p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setAudienceMode("FILTER")}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      audienceMode === "FILTER" ? "bg-white shadow-xs text-slate-900" : "text-slate-500"
                    }`}
                  >
                    По фильтрам
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudienceMode("MANUAL")}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      audienceMode === "MANUAL" ? "bg-white shadow-xs text-slate-900" : "text-slate-500"
                    }`}
                  >
                    Вручную
                  </button>
                </div>
              </div>
            </div>

            {audienceMode === "FILTER" ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Воронка
                    </label>
                    <select
                      value={pipelineId}
                      onChange={(e) => {
                        setPipelineId(e.target.value);
                        setStageId("");
                      }}
                      className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-base md:text-xs text-slate-900 bg-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">Любая воронка</option>
                      {pipelines.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Этап
                    </label>
                    <select
                      value={stageId}
                      onChange={(e) => setStageId(e.target.value)}
                      disabled={!pipelineId}
                      className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-base md:text-xs text-slate-900 bg-white disabled:bg-slate-50 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">Любой этап</option>
                      {(activePipeline?.stages || []).map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Ответственный
                    </label>
                    <select
                      value={assignedToId}
                      onChange={(e) => setAssignedToId(e.target.value)}
                      className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-base md:text-xs text-slate-900 bg-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">Любой менеджер</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Поиск по имени/компании
                    </label>
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="Фильтр..."
                      className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                {allStatuses.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                      Статус клиента (оставьте пустым для всех)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allStatuses.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => toggleArr(selectedStatuses, st, setSelectedStatuses)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                            selectedStatuses.includes(st)
                              ? "bg-blue-600 border-blue-600 text-white"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {allCities.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 mb-1.5">Город</div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {allCities.map((ct) => (
                        <button
                          key={ct}
                          type="button"
                          onClick={() => toggleArr(selectedCities, ct, setSelectedCities)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                            selectedCities.includes(ct)
                              ? "bg-indigo-600 border-indigo-600 text-white"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {ct}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                      Включить теги (любой из выбранных)
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {allTags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleArr(selectedTags, tag, setSelectedTags)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                            selectedTags.includes(tag)
                              ? "bg-emerald-600 border-emerald-600 text-white"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                      Исключить теги
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {allTags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleArr(excludeTags, tag, setExcludeTags)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                            excludeTags.includes(tag)
                              ? "bg-rose-600 border-rose-600 text-white"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          − #{tag}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={manualSearch}
                    onChange={(e) => setManualSearch(e.target.value)}
                    placeholder="Поиск контактов..."
                    className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setManualIds(manualContactList.map((c) => c.id))}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
                  >
                    Выбрать всех
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualIds([])}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 rounded-xl cursor-pointer"
                  >
                    Сброс
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {manualContactList.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      Нет подходящих контактов с {channel === "EMAIL" ? "email" : "телефоном"}
                    </div>
                  ) : (
                    manualContactList.map((c) => {
                      const checked = manualIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 cursor-pointer text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleArr(manualIds, c.id, setManualIds)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600"
                          />
                          <span className="font-semibold text-slate-800 truncate">{c.name}</span>
                          <span className="text-slate-400 font-mono ml-auto shrink-0">
                            {channel === "EMAIL" ? c.email : c.phone}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </section>

          {/* ================= STEP 2: CONTENT ================= */}
          <section className="border border-slate-200 rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                {channel === "EMAIL" ? (
                  <Mail className="w-4 h-4 text-blue-600" />
                ) : (
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                )}
                2. Содержание {channel === "EMAIL" ? "письма" : "сообщения"}
              </h3>

              {channel === "EMAIL" && (
                <div className="flex bg-slate-100 rounded-lg p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setIsHtmlMode(false)}
                    className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer ${
                      !isHtmlMode ? "bg-white shadow-xs text-slate-900" : "text-slate-500"
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Текст
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsHtmlMode(true)}
                    className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer ${
                      isHtmlMode ? "bg-white shadow-xs text-blue-700" : "text-slate-500"
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    HTML-код
                  </button>
                </div>
              )}
            </div>

            {channel === "EMAIL" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Тема письма
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Например: Разбор маркетинга для {{компания}}"
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}

            {/* Personalization & Spintax helper buttons */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500 font-medium flex items-center gap-1 mr-1">
                <Sparkles className="w-3 h-3 text-amber-500" />
                Подстановка (уникализация):
              </span>
              {[
                ["{{имя}}", "Имя"],
                ["{{компания}}", "Компания"],
                ["{Добрый день|Здравствуйте|Привет}", "Спинтакс приветствия"],
              ].map(([snippet, label]) => (
                <button
                  key={snippet}
                  type="button"
                  onClick={() => insertSnippet(snippet)}
                  className="px-2 py-0.5 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 rounded-md font-medium text-slate-700 cursor-pointer transition-colors"
                >
                  + {label}
                </button>
              ))}
            </div>

            {channel === "EMAIL" && isHtmlMode ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>HTML-код (сохраняются все стили и шрифты)</span>
                    <button
                      type="button"
                      onClick={() => setBodyHtml(DEFAULT_HTML_TEMPLATE)}
                      className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                    >
                      Вставить шаблон
                    </button>
                  </div>
                  <textarea
                    rows={15}
                    value={bodyHtml}
                    onChange={(e) => setBodyHtml(e.target.value)}
                    placeholder="Вставьте готовый HTML-код письма..."
                    className="w-full h-[360px] border border-slate-200 rounded-xl p-3 font-mono text-base md:text-xs bg-slate-900 text-emerald-300 focus:border-blue-500 focus:outline-none resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>Предпросмотр письма</span>
                    <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice("desktop")}
                        className={`p-1 rounded cursor-pointer ${
                          previewDevice === "desktop" ? "bg-white shadow-xs text-slate-900" : "text-slate-400"
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice("mobile")}
                        className={`p-1 rounded cursor-pointer ${
                          previewDevice === "mobile" ? "bg-white shadow-xs text-slate-900" : "text-slate-400"
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="h-[360px] border border-slate-200 rounded-xl bg-slate-100 overflow-hidden flex justify-center">
                    <iframe
                      title="HTML Preview"
                      srcDoc={htmlPreviewSrcDoc}
                      sandbox="allow-same-origin"
                      className={`h-full bg-white transition-all border-0 ${
                        previewDevice === "mobile" ? "w-[360px] shadow-md" : "w-full"
                      }`}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <textarea
                rows={channel === "WHATSAPP" ? 6 : 7}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder={
                  channel === "WHATSAPP"
                    ? "{Добрый день|Здравствуйте}, {{имя}}!\nПодготовили для вас предложение..."
                    : "{Добрый день|Здравствуйте}, {{имя}}!\nПишу вам с предложением..."
                }
                className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-base md:text-sm text-slate-900 focus:border-blue-500 focus:outline-none resize-y"
              />
            )}

            {/* Image Upload & Signature Picker */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Изображение (необязательно, до 4 МБ)
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleImagePick}
                  className="hidden"
                />
                {imageUrl ? (
                  <div className="flex items-center gap-3 p-2 border border-slate-200 rounded-xl bg-slate-50">
                    <img
                      src={imageUrl}
                      alt="Preview"
                      className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">
                        {imageFileName || "image.jpg"}
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[11px] text-blue-600 hover:underline mt-0.5 cursor-pointer"
                      >
                        Заменить
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl(null);
                        setImageFileName(null);
                      }}
                      className="p-2 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-3 px-4 border-2 border-dashed border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded-xl text-xs font-semibold text-slate-600 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <ImageIcon className="w-4 h-4 text-slate-400" />
                    Прикрепить картинку с компьютера
                  </button>
                )}
              </div>

              {channel === "EMAIL" && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Фирменная подпись
                  </label>
                  <select
                    value={signatureId}
                    onChange={(e) => setSignatureId(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-base md:text-xs text-slate-900 bg-white focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">Без подписи</option>
                    {signatures.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.isDefault ? " (по умолчанию)" : ""}
                      </option>
                    ))}
                  </select>
                  {selectedSignature && !isHtmlMode && (
                    <div
                      className="p-2.5 bg-slate-50 border border-slate-100 rounded-xl text-[11px] text-slate-600"
                      dangerouslySetInnerHTML={{ __html: selectedSignature.htmlContent }}
                    />
                  )}
                </div>
              )}
            </div>
          </section>

          {/* ================= STEP 3: SCHEDULE & ANTI-BAN ================= */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Schedule */}
            <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-600" />
                3. Дата и время запуска
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    ["DRAFT", "Черновик"],
                    ["SCHEDULE", "Запланировать"],
                    ["NOW", "Запустить сразу"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLaunchMode(key)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                      launchMode === key
                        ? "bg-slate-900 border-slate-900 text-white"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {launchMode === "SCHEDULE" && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Когда начать отправку (ваше местное время)
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              {estimatedDurationMin > 0 && (
                <div className="flex items-center gap-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Примерная длительность отправки ({matchedRecipients.length} шт.):{" "}
                  <strong>~{estimatedDurationMin} мин</strong>
                </div>
              )}

              {/* Test Send */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-600">
                  Проверка перед запуском (тестовая отправка)
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={testDestination}
                    onChange={(e) => setTestDestination(e.target.value)}
                    placeholder={
                      channel === "EMAIL" ? "your@email.com" : "+7 701 000 00 00"
                    }
                    className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={testSending}
                    onClick={handleTestSend}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-xl disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    {testSending ? "Отправка..." : "Тест"}
                  </button>
                </div>
                {testFeedback && (
                  <div
                    className={`text-[11px] flex items-center gap-1.5 ${
                      testFeedback.ok ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {testFeedback.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5" />
                    )}
                    {testFeedback.msg}
                  </div>
                )}
              </div>
            </div>

            {/* Anti-Ban Human-Like Mode */}
            <div className="border border-emerald-200 bg-emerald-50/40 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Имитация человека (Анти-бан)
                </h3>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={humanMode}
                    onChange={(e) => setHumanMode(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-300 peer-checked:bg-emerald-600 rounded-full transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
                </label>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {channel === "WHATSAPP"
                  ? "Снижает риск блокировки номера WhatsApp: случайные паузы, эффект набора текста, перерывы между пачками и проверка наличия WhatsApp."
                  : "Защищает корпоративную почту Zoho от спам-фильтров: плавная отправка, случайные интервалы, лимиты и автоматическая text-версия письма."}
              </p>

              <div className={`grid grid-cols-2 gap-2.5 ${humanMode ? "" : "opacity-50 pointer-events-none"}`}>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Пауза от (сек)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={600}
                    value={minDelaySec}
                    onChange={(e) => setMinDelaySec(Number(e.target.value))}
                    className="w-full border border-slate-200 bg-white rounded-lg px-2.5 py-1.5 text-base md:text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Пауза до (сек)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={900}
                    value={maxDelaySec}
                    onChange={(e) => setMaxDelaySec(Number(e.target.value))}
                    className="w-full border border-slate-200 bg-white rounded-lg px-2.5 py-1.5 text-base md:text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Размер пачки (шт.)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={batchSize}
                    onChange={(e) => setBatchSize(Number(e.target.value))}
                    className="w-full border border-slate-200 bg-white rounded-lg px-2.5 py-1.5 text-base md:text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Перерыв после пачки (мин)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={batchPauseMin}
                    onChange={(e) => setBatchPauseMin(Number(e.target.value))}
                    className="w-full border border-slate-200 bg-white rounded-lg px-2.5 py-1.5 text-base md:text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                    Лимит в день (шт.)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(Number(e.target.value))}
                    className="w-full border border-slate-200 bg-white rounded-lg px-2.5 py-1.5 text-base md:text-xs"
                  />
                </div>
                <div className="flex items-end gap-1.5">
                  <div className="flex-1">
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      Часы с
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={workHoursStart}
                      onChange={(e) => setWorkHoursStart(Number(e.target.value))}
                      className="w-full border border-slate-200 bg-white rounded-lg px-2 py-1.5 text-base md:text-xs"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                      до
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={workHoursEnd}
                      onChange={(e) => setWorkHoursEnd(Number(e.target.value))}
                      className="w-full border border-slate-200 bg-white rounded-lg px-2 py-1.5 text-base md:text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={respectWorkHours}
                    onChange={(e) => setRespectWorkHours(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600"
                  />
                  Отправлять только в рабочие часы (не беспокоить ночью)
                </label>

                {channel === "WHATSAPP" && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checkWhatsappBeforeSend}
                      onChange={(e) => setCheckWhatsappBeforeSend(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600"
                    />
                    Проверять наличие WhatsApp перед отправкой
                  </label>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom,0px))] border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-slate-500 text-center sm:text-left">
            Получателей: <strong className="text-slate-900">{matchedRecipients.length}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-5 py-2 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer transition-colors ${
                channel === "EMAIL"
                  ? "bg-blue-600 hover:bg-blue-700"
                  : "bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              {saving
                ? "Сохранение..."
                : launchMode === "NOW"
                ? "Запустить рассылку"
                : launchMode === "SCHEDULE"
                ? "Запланировать"
                : "Сохранить черновик"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
