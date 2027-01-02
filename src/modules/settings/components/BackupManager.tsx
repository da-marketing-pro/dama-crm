"use client";

import { useEffect, useState } from "react";
import {
  Database,
  Download,
  RefreshCw,
  ShieldCheck,
  HardDrive,
  AlertCircle,
  Loader2,
  FileArchive,
} from "lucide-react";

interface BackupSummary {
  success: boolean;
  createdAt: string;
  dbSizeBytes: number | null;
  totalRows: number;
  tables: Record<string, number>;
  error?: string;
}

const TABLE_LABELS: Record<string, string> = {
  contact: "Контакты",
  deal: "Сделки",
  payment: "Оплаты",
  task: "Задачи CRM",
  contactNote: "Заметки / История",
  whatsappMessage: "Сообщения WhatsApp",
  whatsappInstance: "Инстансы WhatsApp",
  whatsappIgnoredNumber: "Стоп-лист WA",
  pipeline: "Воронки",
  stage: "Этапы воронок",
  user: "Сотрудники",
  project: "Проекты",
  projectTask: "Задачи проектов",
  projectSubtask: "Подзадачи проектов",
  projectTaskComment: "Комментарии проектов",
  broadcastCampaign: "Рассылки",
  broadcastRecipient: "Получатели рассылок",
  emailSignature: "Фирменные подписи",
  customFieldDefinition: "Кастомные поля",
  dashboardWidget: "Виджеты дашборда",
  pushSubscription: "Push-подписки",
};

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "—";
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

export function BackupManager() {
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/backup?mode=summary", { cache: "no-store" });
      const data = (await res.json()) as BackupSummary;
      if (!res.ok || !data?.success) {
        setError(data?.error || "Не удалось загрузить статистику базы данных");
      } else {
        setSummary(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка сети");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const displayedTables = Object.entries(TABLE_LABELS)
    .map(([key, label]) => ({
      key,
      label,
      count: summary?.tables?.[key] ?? 0,
    }))
    .filter((t) => t.count > 0 || ["contact", "deal", "task", "whatsappMessage"].includes(t.key));

  return (
    <div className="space-y-5">
      {/* Main Download Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Скачать резервную копию базы данных
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Потоковая выгрузка всех 28 таблиц PostgreSQL в сжатом формате{" "}
                <code className="bg-slate-100 px-1 py-0.5 rounded">.ndjson.gz</code>.
                Восстанавливается скриптом{" "}
                <code className="bg-slate-100 px-1 py-0.5 rounded">prisma/restore-backup.ts</code>.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadSummary}
            disabled={loading}
            className="self-start px-3 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Обновить
          </button>
        </div>

        {error && (
          <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-slate-400" />
              Размер базы данных
            </div>
            <div className="text-xl font-extrabold text-slate-900 mt-1">
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
              ) : (
                formatBytes(summary?.dbSizeBytes)
              )}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500">
              Всего записей (28 таблиц)
            </div>
            <div className="text-xl font-extrabold text-blue-700 mt-1">
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
              ) : (
                (summary?.totalRows ?? 0).toLocaleString("ru-RU")
              )}
            </div>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              Автобэкапы Coolify
            </div>
            <div className="text-sm font-bold text-emerald-900 mt-1">
              Ежедневно в 00:00 UTC
            </div>
            <div className="text-[10px] text-emerald-700 mt-0.5">
              pg_dumpall · хранится 7 копий на VPS
            </div>
          </div>
        </div>

        {/* Download Buttons */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <a
            href="/api/admin/backup"
            className="min-h-[44px] flex items-center justify-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
          >
            <Download className="w-4 h-4" />
            Скачать полный бэкап БД (.ndjson.gz)
          </a>

          <a
            href="/api/admin/backup?excludeMedia=1"
            className="min-h-[44px] flex items-center justify-center gap-2 px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
          >
            <FileArchive className="w-4 h-4" />
            Скачать компактный бэкап без медиа
          </a>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          <strong>Совет:</strong> полный архив включает вложения WhatsApp и картинки рассылок (может весить сотни МБ и скачиваться 1–3 минуты). Компактная копия без медиа скачивается за пару секунд и содержит все контакты, сделки, оплаты, задачи, тексты переписок, проекты и настройки.
        </p>
      </div>

      {/* Table Breakdown */}
      {!loading && summary && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Содержимое базы данных по разделам
            </h3>
            <span className="text-[11px] text-slate-400">
              Снимок: {new Date(summary.createdAt).toLocaleString("ru-RU")}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {displayedTables.map((t) => (
              <div
                key={t.key}
                className="border border-slate-100 bg-slate-50/70 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <span className="text-xs text-slate-600 truncate">{t.label}</span>
                <span className="text-xs font-bold text-slate-900 tabular-nums shrink-0">
                  {t.count.toLocaleString("ru-RU")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
