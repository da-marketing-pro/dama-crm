"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  saveGoogleCalendarSettingsAction,
  testGoogleCalendarWebhookAction,
} from "../googleCalendarActions";
import {
  Calendar,
  Check,
  Copy,
  AlertCircle,
  Send,
  ExternalLink,
  CheckCircle2,
} from "lucide-react";

interface GoogleCalendarManagerProps {
  initialWebhookUrl: string;
  initialWebhookSecret: string;
  isConfigured: boolean;
  configuredViaEnv: boolean;
  isAdmin: boolean;
}

export function GoogleCalendarManager({
  initialWebhookUrl,
  initialWebhookSecret,
  isConfigured,
  configuredViaEnv,
  isAdmin,
}: GoogleCalendarManagerProps) {
  const router = useRouter();
  const [webhookUrl, setWebhookUrl] = useState(initialWebhookUrl);
  const [webhookSecret, setWebhookSecret] = useState(initialWebhookSecret || "dama-cal-2026");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const appsScriptCode = `function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  const SECRET = "${webhookSecret || "dama-cal-2026"}";
  if (data.secret !== SECRET) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Forbidden" }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const cal = CalendarApp.getDefaultCalendar();
  const event = cal.createEvent(
    data.summary,
    new Date(data.startIso),
    new Date(data.endIso),
    { description: data.description || "" }
  );
  return ContentService.createTextOutput(JSON.stringify({ ok: true, eventId: event.getId() }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(appsScriptCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2200);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setFeedback(null);

    const res = await saveGoogleCalendarSettingsAction({
      webhookUrl,
      webhookSecret,
    });

    setSaving(false);
    if (!res.success) {
      setFeedback({ type: "error", text: res.error || "Ошибка сохранения" });
    } else {
      setFeedback({
        type: "success",
        text: "Настройки Google Календаря сохранены! Нажми «Проверить и создать тестовое событие» ниже.",
      });
      router.refresh();
    }
  };

  const handleTest = async () => {
    if (!isAdmin) return;
    setTesting(true);
    setFeedback(null);

    const res = await testGoogleCalendarWebhookAction();
    setTesting(false);

    if (!res.success) {
      setFeedback({ type: "error", text: res.error || "Ошибка проверки" });
    } else {
      setFeedback({
        type: "success",
        text: res.message || "Тестовое событие создано в Google Календаре!",
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Status Banner */}
      <div
        className={`rounded-2xl border p-4 flex items-center justify-between gap-3 text-xs ${
          isConfigured
            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
            : "bg-amber-50 border-amber-200 text-amber-900"
        }`}
      >
        <div className="flex items-center gap-2.5">
          {isConfigured ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
          )}
          <div>
            <div className="font-bold">
              {isConfigured
                ? "Google Календарь подключен"
                : "Google Календарь ещё не подключен"}
            </div>
            <div className="opacity-80 mt-0.5">
              {isConfigured
                ? configuredViaEnv
                  ? "Настроено через переменные окружения сервера. Задачи с галочкой «Передать в Google Календарь» добавляются автоматически."
                  : "Задачи с галочкой «Передать в Google Календарь» автоматически создаются в твоём календаре без открытия новых окон."
                : "Выполни 3 простых шага ниже (займёт 2 минуты) — после этого галочка «Передать в Google Календарь» в сделке заработает автоматически."}
            </div>
          </div>
        </div>
      </div>

      {/* Step-by-Step Setup Instructions */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-600" />
            <span>Быстрое подключение за 2 минуты (Google Apps Script)</span>
          </h3>
          <a
            href="https://script.google.com/home/start"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:underline font-semibold inline-flex items-center gap-1"
          >
            <span>Открыть script.google.com</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <ol className="list-decimal list-inside space-y-1.5 text-slate-600 leading-relaxed">
          <li>
            Открой <strong>script.google.com</strong> под своим Google-аккаунтом и нажми{" "}
            <strong>«Новый проект»</strong>.
          </li>
          <li>Удали стандартный текст в редакторе, вставь код ниже и сохрани (Cmd+S / Ctrl+S):</li>
        </ol>

        <div className="relative">
          <pre className="bg-slate-900 text-slate-100 rounded-xl p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
            {appsScriptCode}
          </pre>
          <button
            type="button"
            onClick={handleCopyCode}
            className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1 border border-slate-700 cursor-pointer"
          >
            {copiedCode ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Скопировать код</span>
              </>
            )}
          </button>
        </div>

        <ol start={3} className="list-decimal list-inside space-y-1.5 text-slate-600 leading-relaxed">
          <li>
            Нажми <strong>«Начать развёртывание» → «Новое развёртывание» → тип «Веб-приложение»</strong>.
          </li>
          <li>
            Выбери: Запуск от имени: <strong>Меня</strong>, У кого есть доступ: <strong>Все</strong> → нажми{" "}
            <strong>«Начать развёртывание»</strong>, разреши доступ к Календарю и скопируй выданный{" "}
            <strong>URL веб-приложения</strong> (<code className="font-mono">https://script.google.com/macros/s/.../exec</code>).
          </li>
          <li>Вставь этот URL в поле ниже, нажми <strong>«Сохранить»</strong> и проверь кнопкой теста!</li>
        </ol>
      </div>

      {/* Config Form */}
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 text-xs"
      >
        <div className="grid grid-cols-1 gap-3.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              URL веб-приложения Google Apps Script *
            </label>
            <input
              type="url"
              disabled={!isAdmin}
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-base md:text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Секретный ключ (должен совпадать с SECRET в скрипте)
            </label>
            <input
              type="text"
              disabled={!isAdmin}
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="dama-cal-2026"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-base md:text-xs"
            />
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
              feedback.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-700"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] md:min-h-0 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? "Сохранение..." : "Сохранить"}</span>
            </button>

            <button
              type="button"
              disabled={testing || (!webhookUrl.trim() && !configuredViaEnv)}
              onClick={handleTest}
              className="min-h-[42px] md:min-h-0 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {testing ? "Отправка теста..." : "Проверить и создать тестовое событие"}
              </span>
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
