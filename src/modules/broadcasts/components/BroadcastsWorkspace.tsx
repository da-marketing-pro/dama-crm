"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BroadcastChannel, BroadcastStatus } from "@prisma/client";
import {
  BroadcastCampaignDTO,
  BroadcastContactDTO,
  BroadcastPipelineDTO,
  BroadcastSmtpStatusDTO,
  BroadcastWhatsappStatusDTO,
  EmailSignatureDTO,
} from "../types";
import {
  deleteBroadcastAction,
  duplicateBroadcastAction,
  launchBroadcastAction,
  pauseBroadcastAction,
} from "../actions";
import { saveSmtpSettings } from "@/modules/settings/actions";
import { BroadcastEditorModal } from "./BroadcastEditorModal";
import { SignaturesManager } from "./SignaturesManager";
import { CampaignDetailDrawer } from "./CampaignDetailDrawer";
import {
  Mail,
  MessageCircle,
  Plus,
  Play,
  Pause,
  Copy,
  Trash2,
  Eye,
  Edit3,
  ShieldCheck,
  PenTool,
  Settings,
  CheckCircle2,
  AlertCircle,
  Clock,
  Calendar,
  Ban,
  Megaphone,
  ExternalLink,
} from "lucide-react";

interface BroadcastsWorkspaceProps {
  campaigns: BroadcastCampaignDTO[];
  signatures: EmailSignatureDTO[];
  contacts: BroadcastContactDTO[];
  pipelines: BroadcastPipelineDTO[];
  users: { id: string; name: string }[];
  smtpStatus: BroadcastSmtpStatusDTO;
  whatsappStatus: BroadcastWhatsappStatusDTO;
  isAdmin: boolean;
}

type TabKey = "all" | "email" | "whatsapp" | "signatures" | "settings";

const STATUS_META: Record<
  BroadcastStatus,
  { label: string; className: string; icon: typeof Clock }
> = {
  DRAFT: {
    label: "Черновик",
    className: "bg-slate-100 text-slate-700 border-slate-200",
    icon: Edit3,
  },
  SCHEDULED: {
    label: "Запланирована",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
    icon: Calendar,
  },
  RUNNING: {
    label: "Идёт отправка",
    className: "bg-blue-50 text-blue-700 border-blue-200 animate-pulse",
    icon: Play,
  },
  PAUSED: {
    label: "Пауза",
    className: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Pause,
  },
  COMPLETED: {
    label: "Завершена",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: CheckCircle2,
  },
  CANCELLED: {
    label: "Отменена",
    className: "bg-slate-100 text-slate-500 border-slate-200",
    icon: Ban,
  },
  FAILED: {
    label: "Ошибка",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    icon: AlertCircle,
  },
};

export function BroadcastsWorkspace({
  campaigns,
  signatures,
  contacts,
  pipelines,
  users,
  smtpStatus,
  whatsappStatus,
  isAdmin,
}: BroadcastsWorkspaceProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorChannel, setEditorChannel] = useState<BroadcastChannel>("EMAIL");
  const [editingCampaign, setEditingCampaign] = useState<BroadcastCampaignDTO | null>(null);
  const [detailCampaignId, setDetailCampaignId] = useState<string | null>(null);

  // Zoho SMTP form state (inside settings tab for admin)
  const [smtpHost, setSmtpHost] = useState(smtpStatus.host || "smtp.zoho.com");
  const [smtpPort, setSmtpPort] = useState(String(smtpStatus.port || 465));
  const [smtpUser, setSmtpUser] = useState(smtpStatus.user || "");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpFromEmail, setSmtpFromEmail] = useState(smtpStatus.fromEmail || "");
  const [smtpFromName, setSmtpFromName] = useState(smtpStatus.fromName || "DA Marketing");
  const [smtpEnabled, setSmtpEnabled] = useState<boolean>(
    smtpStatus.hasPassword ? smtpStatus.enabled : true
  );
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpMsg, setSmtpMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const hasRunning = useMemo(
    () => campaigns.some((c) => c.status === "RUNNING"),
    [campaigns]
  );

  // Auto-refresh while a broadcast is actively running
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => {
      router.refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [hasRunning, router]);

  const filteredCampaigns = useMemo(() => {
    if (activeTab === "email") return campaigns.filter((c) => c.channel === "EMAIL");
    if (activeTab === "whatsapp") return campaigns.filter((c) => c.channel === "WHATSAPP");
    return campaigns;
  }, [campaigns, activeTab]);

  const stats = useMemo(() => {
    return {
      total: campaigns.length,
      email: campaigns.filter((c) => c.channel === "EMAIL").length,
      whatsapp: campaigns.filter((c) => c.channel === "WHATSAPP").length,
      running: campaigns.filter((c) => c.status === "RUNNING").length,
      sentTotal: campaigns.reduce((acc, c) => acc + c.sentCount, 0),
      withEmailCount: contacts.filter((c) => c.email && c.email.includes("@")).length,
      withPhoneCount: contacts.filter((c) => c.phone && c.phone.replace(/\D/g, "").length >= 10)
        .length,
    };
  }, [campaigns, contacts]);

  const openCreate = (ch: BroadcastChannel) => {
    setEditingCampaign(null);
    setEditorChannel(ch);
    setEditorOpen(true);
  };

  const openEdit = (c: BroadcastCampaignDTO) => {
    setEditingCampaign(c);
    setEditorChannel(c.channel);
    setEditorOpen(true);
  };

  const handleLaunch = async (id: string) => {
    await launchBroadcastAction(id);
    router.refresh();
  };

  const handlePause = async (id: string) => {
    await pauseBroadcastAction(id);
    router.refresh();
  };

  const handleDuplicate = async (id: string) => {
    await duplicateBroadcastAction(id);
    router.refresh();
  };

  const handleDelete = async (c: BroadcastCampaignDTO) => {
    if (!window.confirm(`Удалить рассылку «${c.name}»?`)) return;
    await deleteBroadcastAction(c.id);
    router.refresh();
  };

  const applyZohoPreset = (host: string, port: number) => {
    setSmtpHost(host);
    setSmtpPort(String(port));
    setSmtpEnabled(true);
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpSaving(true);
    setSmtpMsg(null);

    const fd = new FormData();
    fd.set("host", smtpHost);
    fd.set("port", smtpPort);
    fd.set("secure", Number(smtpPort) === 465 ? "true" : "false");
    fd.set("user", smtpUser);
    fd.set("password", smtpPassword);
    fd.set("fromEmail", smtpFromEmail || smtpUser);
    fd.set("fromName", smtpFromName);
    fd.set("enabled", smtpEnabled ? "true" : "false");

    const res = await saveSmtpSettings(fd);
    setSmtpSaving(false);
    if (res.success) {
      setSmtpPassword("");
      setSmtpMsg({ ok: true, text: "Настройки Zoho SMTP сохранены!" });
      router.refresh();
    } else {
      setSmtpMsg({ ok: false, text: res.error || "Ошибка сохранения SMTP" });
    }
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Megaphone className="w-6 h-6 text-blue-600" />
            Рассылки
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Email (Zoho) и WhatsApp рассылки по базе контактов с планировщиком, HTML-редактором, фирменными подписями и защитой от блокировок.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreate("EMAIL")}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            Email-рассылка
          </button>
          <button
            type="button"
            onClick={() => openCreate("WHATSAPP")}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            WhatsApp-рассылка
          </button>
        </div>
      </div>

      {/* Status & KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Zoho Email (SMTP)</span>
            <Mail className="w-4 h-4 text-blue-500" />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            {smtpStatus.configured ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Подключено
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab("settings")}
                className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 hover:underline cursor-pointer"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                Настроить SMTP
              </button>
            )}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 truncate">
            {smtpStatus.configured
              ? smtpStatus.fromEmail
              : `В базе ${stats.withEmailCount} email`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>WhatsApp шлюз</span>
            <MessageCircle className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            {whatsappStatus.connected ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Подключено
              </span>
            ) : (
              <Link
                href="/settings"
                className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 hover:underline"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                Не подключено
              </Link>
            )}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 truncate">
            {whatsappStatus.phoneNumber || `В базе ${stats.withPhoneCount} номеров`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="text-xs text-slate-500 font-medium">Всего рассылок</div>
          <div className="mt-1.5 text-2xl font-extrabold text-slate-900">{stats.total}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Email: {stats.email} · WA: {stats.whatsapp}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4">
          <div className="text-xs text-slate-500 font-medium">Отправлено сообщений</div>
          <div className="mt-1.5 text-2xl font-extrabold text-blue-600">
            {stats.sentTotal}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {stats.running > 0 ? `Активных сейчас: ${stats.running}` : "Все кампании в покое"}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            ["all", `Все (${stats.total})`, Megaphone],
            ["email", `Email (${stats.email})`, Mail],
            ["whatsapp", `WhatsApp (${stats.whatsapp})`, MessageCircle],
            ["signatures", `Подписи (${signatures.length})`, PenTool],
            ["settings", "Настройки и Анти-бан", Settings],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
              activeTab === key
                ? "bg-slate-900 text-white shadow-sm"
                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === "signatures" ? (
        <SignaturesManager
          signatures={signatures}
          onChanged={() => router.refresh()}
        />
      ) : activeTab === "settings" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Zoho SMTP Settings */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-600" />
                  Корпоративная почта Zoho (SMTP)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Используется для Email-рассылок и отправки писем прямо из карточек сделок и контактов.
                </p>
              </div>
            </div>

            {isAdmin ? (
              <form onSubmit={handleSaveSmtp} className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-[11px] text-slate-500 self-center mr-1">
                    Пресеты Zoho:
                  </span>
                  <button
                    type="button"
                    onClick={() => applyZohoPreset("smtp.zoho.com", 465)}
                    className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    Zoho Global (.com)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyZohoPreset("smtp.zoho.eu", 465)}
                    className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    Zoho Europe (.eu)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyZohoPreset("smtppro.zoho.com", 465)}
                    className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    Zoho Pro (домен)
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      SMTP сервер
                    </label>
                    <input
                      type="text"
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      placeholder="smtp.zoho.com"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Порт
                    </label>
                    <input
                      type="number"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(e.target.value)}
                      placeholder="465"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Логин Zoho (Email)
                    </label>
                    <input
                      type="email"
                      value={smtpUser}
                      onChange={(e) => setSmtpUser(e.target.value)}
                      placeholder="denis@da-marketing.pro"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Пароль приложения Zoho
                    </label>
                    <input
                      type="password"
                      value={smtpPassword}
                      onChange={(e) => setSmtpPassword(e.target.value)}
                      placeholder={smtpStatus.hasPassword ? "•••••• (оставьте пустым)" : "Введите пароль"}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Email отправителя (From)
                    </label>
                    <input
                      type="email"
                      value={smtpFromEmail}
                      onChange={(e) => setSmtpFromEmail(e.target.value)}
                      placeholder="denis@da-marketing.pro"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Имя отправителя
                    </label>
                    <input
                      type="text"
                      value={smtpFromName}
                      onChange={(e) => setSmtpFromName(e.target.value)}
                      placeholder="Денис Бедарев | DA Marketing"
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-base md:text-xs"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smtpEnabled}
                    onChange={(e) => setSmtpEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  Включить отправку писем через SMTP
                </label>

                {smtpMsg && (
                  <div
                    className={`text-xs px-3 py-2 rounded-xl border ${
                      smtpMsg.ok
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                        : "bg-rose-50 border-rose-200 text-rose-700"
                    }`}
                  >
                    {smtpMsg.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={smtpSaving}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  {smtpSaving ? "Сохранение..." : "Сохранить настройки Zoho SMTP"}
                </button>
              </form>
            ) : (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600">
                Настройки корпоративной почты Zoho SMTP доступны только администратору CRM.
              </div>
            )}
          </div>

          {/* Anti-Ban Recommendations */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Защита от блокировок (Режим человека)
            </h2>
            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-1.5">
                <div className="font-bold text-emerald-900">WhatsApp (Evolution API) — по умолчанию</div>
                <ul className="list-disc pl-4 space-y-1 text-emerald-800">
                  <li>Случайная пауза <strong>30–75 сек</strong> между сообщениями + эффект «печатает...»</li>
                  <li>Пауза <strong>6 мин</strong> после каждых <strong>15 сообщений</strong></li>
                  <li>Дневной лимит <strong>80 сообщений</strong>, только в рабочие часы 09:00–20:00</li>
                  <li>Автопроверка наличия WhatsApp перед отправкой и пропуск тега <code>#нет Ватсапп</code></li>
                  <li>Используйте спинтакс <code>{"{Добрый день|Здравствуйте}"}</code> и <code>{"{{имя}}"}</code></li>
                </ul>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 space-y-1.5">
                <div className="font-bold text-blue-900">Zoho Mail (Email) — по умолчанию</div>
                <ul className="list-disc pl-4 space-y-1 text-blue-800">
                  <li>Случайная пауза <strong>12–28 сек</strong> между письмами</li>
                  <li>Пауза <strong>4 мин</strong> после каждых <strong>20 писем</strong></li>
                  <li>Дневной лимит <strong>100 писем</strong> (безопасно для тарифов Zoho)</li>
                  <li>Автоматическая генерация plain-text версии вместе с HTML для снижения спам-скора</li>
                  <li>Используйте <code>From</code> совпадающий с логином Zoho (и проверьте SPF/DKIM домена)</li>
                </ul>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="text-slate-500">Подключение WhatsApp:</span>
                <Link
                  href="/settings"
                  className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-1"
                >
                  Перейти в настройки
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Campaigns List */
        <div className="space-y-3">
          {filteredCampaigns.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <Megaphone className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                Пока нет рассылок в этом разделе
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Создайте первую Email-рассылку (с поддержкой HTML-вёрстки и подписи) или WhatsApp-рассылку с безопасным режимом имитации человека.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openCreate("EMAIL")}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  + Email-рассылка
                </button>
                <button
                  type="button"
                  onClick={() => openCreate("WHATSAPP")}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
                >
                  + WhatsApp-рассылка
                </button>
              </div>
            </div>
          ) : (
            filteredCampaigns.map((c) => {
              const meta = STATUS_META[c.status] || STATUS_META.DRAFT;
              const StatusIcon = meta.icon;
              const processed = c.sentCount + c.failedCount + c.skippedCount;
              const pct =
                c.totalRecipients > 0
                  ? Math.min(100, Math.round((processed / c.totalRecipients) * 100))
                  : 0;

              return (
                <div
                  key={c.id}
                  className="bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-4 sm:p-5 transition-all space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            c.channel === "EMAIL"
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}
                        >
                          {c.channel === "EMAIL" ? (
                            <Mail className="w-3 h-3" />
                          ) : (
                            <MessageCircle className="w-3 h-3" />
                          )}
                          {c.channel === "EMAIL" ? "Email" : "WhatsApp"}
                        </span>

                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.className}`}
                        >
                          <StatusIcon className="w-3 h-3" />
                          {meta.label}
                        </span>

                        {c.humanMode && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50/70 px-2 py-0.5 rounded-full">
                            <ShieldCheck className="w-3 h-3" />
                            Анти-бан {c.minDelaySec}–{c.maxDelaySec}с
                          </span>
                        )}

                        {c.isHtmlMode && (
                          <span className="text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-full">
                            HTML
                          </span>
                        )}
                      </div>

                      <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {c.name}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        {c.subject && <span className="truncate max-w-xs">Тема: {c.subject}</span>}
                        {c.scheduledAt && c.status === "SCHEDULED" && (
                          <span className="text-indigo-600 font-semibold inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Запуск:{" "}
                            {new Date(c.scheduledAt).toLocaleString("ru-RU", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        )}
                        {c.signature && <span>Подпись: {c.signature.name}</span>}
                        <span>Автор: {c.createdByName}</span>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      {(c.status === "DRAFT" ||
                        c.status === "PAUSED" ||
                        c.status === "SCHEDULED") && (
                        <button
                          type="button"
                          onClick={() => handleLaunch(c.id)}
                          title={c.status === "PAUSED" ? "Продолжить" : "Запустить сейчас"}
                          className="p-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl cursor-pointer transition-colors"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                      )}
                      {c.status === "RUNNING" && (
                        <button
                          type="button"
                          onClick={() => handlePause(c.id)}
                          title="Пауза"
                          className="p-2 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl cursor-pointer transition-colors"
                        >
                          <Pause className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailCampaignId(c.id)}
                        title="Детали и лог доставки"
                        className="p-2 text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer transition-colors"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {c.status !== "RUNNING" && (
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="Редактировать"
                          className="p-2 text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDuplicate(c.id)}
                        title="Дублировать"
                        className="p-2 text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(c)}
                        title="Удалить"
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 font-medium">
                      <span>
                        Отправлено: <strong className="text-emerald-700">{c.sentCount}</strong> из{" "}
                        <strong>{c.totalRecipients}</strong>
                        {c.skippedCount > 0 && (
                          <span className="text-amber-600 ml-2">
                            Пропущено: {c.skippedCount}
                          </span>
                        )}
                        {c.failedCount > 0 && (
                          <span className="text-rose-600 ml-2">Ошибок: {c.failedCount}</span>
                        )}
                      </span>
                      <span className="font-bold">{pct}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-500 ${
                          c.channel === "EMAIL" ? "bg-blue-600" : "bg-emerald-600"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {c.lastError && (
                      <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        {c.lastError}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Editor Modal */}
      <BroadcastEditorModal
        isOpen={editorOpen}
        initialChannel={editorChannel}
        editingCampaign={editingCampaign}
        contacts={contacts}
        pipelines={pipelines}
        users={users}
        signatures={signatures}
        onClose={() => {
          setEditorOpen(false);
          setEditingCampaign(null);
        }}
        onSaved={() => router.refresh()}
      />

      {/* Detail / Logs Drawer */}
      <CampaignDetailDrawer
        campaignId={detailCampaignId}
        onClose={() => setDetailCampaignId(null)}
        onChanged={() => router.refresh()}
      />
    </div>
  );
}
