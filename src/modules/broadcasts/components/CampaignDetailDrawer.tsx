"use client";

import { useEffect, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { BroadcastRecipientStatus, BroadcastStatus } from "@prisma/client";
import {
  cancelBroadcastAction,
  getBroadcastDetailAction,
  launchBroadcastAction,
  pauseBroadcastAction,
} from "../actions";
import { BroadcastRecipientDTO } from "../types";
import {
  X,
  Mail,
  MessageCircle,
  Play,
  Pause,
  Ban,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  SkipForward,
  ShieldCheck,
} from "lucide-react";

interface CampaignDetailDrawerProps {
  campaignId: string | null;
  onClose: () => void;
  onChanged: () => void;
}

export function CampaignDetailDrawer({
  campaignId,
  onClose,
  onChanged,
}: CampaignDetailDrawerProps) {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"ALL" | BroadcastRecipientStatus>("ALL");
  const [detail, setDetail] = useState<{
    id: string;
    name: string;
    channel: "EMAIL" | "WHATSAPP";
    status: BroadcastStatus;
    subject: string | null;
    totalRecipients: number;
    sentCount: number;
    failedCount: number;
    skippedCount: number;
    lastError: string | null;
    scheduledAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    humanMode: boolean;
    minDelaySec: number;
    maxDelaySec: number;
    batchSize: number;
    batchPauseMin: number;
    dailyLimit: number;
    sentTodayCount: number;
  } | null>(null);
  const [recipients, setRecipients] = useState<BroadcastRecipientDTO[]>([]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadDetail = useCallback(async () => {
    if (!campaignId) return;
    setLoading(true);
    const res = await getBroadcastDetailAction(campaignId);
    if (res.success && res.campaign) {
      setDetail(res.campaign);
      setRecipients(res.recipients || []);
    }
    setLoading(false);
  }, [campaignId]);

  useEffect(() => {
    if (!campaignId) return;
    loadDetail();
  }, [campaignId, loadDetail]);

  useEffect(() => {
    if (!campaignId || !detail || detail.status !== "RUNNING") return;
    const timer = setInterval(() => {
      loadDetail();
    }, 4000);
    return () => clearInterval(timer);
  }, [campaignId, detail?.status, loadDetail]);

  if (!mounted || !campaignId) return null;

  const processed = (detail?.sentCount || 0) + (detail?.failedCount || 0) + (detail?.skippedCount || 0);
  const total = Math.max(detail?.totalRecipients || 0, 1);
  const pct = Math.min(100, Math.round((processed / total) * 100));

  const filteredRecipients = recipients.filter((r) =>
    statusFilter === "ALL" ? true : r.status === statusFilter
  );

  const handleAction = async (action: "launch" | "pause" | "cancel") => {
    if (!campaignId) return;
    if (action === "launch") await launchBroadcastAction(campaignId);
    if (action === "pause") await pauseBroadcastAction(campaignId);
    if (action === "cancel") {
      if (!window.confirm("Остановить и отменить рассылку?")) return;
      await cancelBroadcastAction(campaignId);
    }
    await loadDetail();
    onChanged();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[65] !m-0 flex justify-end bg-slate-900/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 pt-[max(1rem,env(safe-area-inset-top,0px))] border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {detail?.channel === "EMAIL" ? (
                <Mail className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <h2 className="text-base font-bold text-slate-900 truncate">
                {detail?.name || "Загрузка..."}
              </h2>
            </div>
            {detail?.subject && (
              <div className="text-xs text-slate-500 truncate mt-0.5">
                Тема: {detail.subject}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={loadDetail}
              title="Обновить"
              className="p-2 text-slate-500 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:bg-slate-200 rounded-xl cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {detail && (
            <>
              {/* Progress */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900">
                    Прогресс: {processed} / {detail.totalRecipients} ({pct}%)
                  </div>
                  <div className="flex items-center gap-2">
                    {(detail.status === "DRAFT" ||
                      detail.status === "PAUSED" ||
                      detail.status === "SCHEDULED") && (
                      <button
                        type="button"
                        onClick={() => handleAction("launch")}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {detail.status === "PAUSED" ? "Продолжить" : "Запустить"}
                      </button>
                    )}
                    {detail.status === "RUNNING" && (
                      <button
                        type="button"
                        onClick={() => handleAction("pause")}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Пауза
                      </button>
                    )}
                    {(detail.status === "RUNNING" ||
                      detail.status === "PAUSED" ||
                      detail.status === "SCHEDULED") && (
                      <button
                        type="button"
                        onClick={() => handleAction("cancel")}
                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Отменить
                      </button>
                    )}
                  </div>
                </div>

                <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      detail.channel === "EMAIL" ? "bg-blue-600" : "bg-emerald-600"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="bg-white border border-slate-200 rounded-xl p-2">
                    <div className="text-lg font-extrabold text-emerald-600">
                      {detail.sentCount}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                      Отправлено
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-2">
                    <div className="text-lg font-extrabold text-slate-700">
                      {Math.max(0, detail.totalRecipients - processed)}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                      В очереди
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-2">
                    <div className="text-lg font-extrabold text-amber-600">
                      {detail.skippedCount}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                      Пропущено
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-2">
                    <div className="text-lg font-extrabold text-rose-600">
                      {detail.failedCount}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">
                      Ошибки
                    </div>
                  </div>
                </div>

                {detail.humanMode && (
                  <div className="flex items-center gap-2 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Анти-бан активен: пауза {detail.minDelaySec}–{detail.maxDelaySec} сек, перерыв{" "}
                      {detail.batchPauseMin} мин каждые {detail.batchSize} сообщ., лимит{" "}
                      {detail.dailyLimit}/день.
                    </span>
                  </div>
                )}

                {detail.lastError && (
                  <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{detail.lastError}</span>
                  </div>
                )}
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["ALL", "Все"],
                    ["SENT", "Отправлено"],
                    ["PENDING", "В очереди"],
                    ["SKIPPED", "Пропущено"],
                    ["FAILED", "Ошибки"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      statusFilter === key
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Recipients list */}
              <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                {filteredRecipients.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Нет записей по выбранному фильтру
                  </div>
                ) : (
                  filteredRecipients.map((r) => (
                    <div
                      key={r.id}
                      className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {r.contactName}
                          {r.companyName ? (
                            <span className="text-slate-400 font-normal"> · {r.companyName}</span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">
                          {r.destination}
                        </div>
                        {r.error && (
                          <div className="text-[11px] text-rose-600 mt-0.5">{r.error}</div>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        {r.status === "SENT" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                            <CheckCircle2 className="w-3 h-3" />
                            Отправлено
                          </span>
                        )}
                        {r.status === "PENDING" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 px-2 py-0.5 rounded-full">
                            <Clock className="w-3 h-3" />
                            В очереди
                          </span>
                        )}
                        {r.status === "SKIPPED" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full">
                            <SkipForward className="w-3 h-3" />
                            Пропущено
                          </span>
                        )}
                        {r.status === "FAILED" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full">
                            <AlertCircle className="w-3 h-3" />
                            Ошибка
                          </span>
                        )}
                        {r.sentAt && (
                          <div className="text-[10px] text-slate-400 mt-1">
                            {new Date(r.sentAt).toLocaleString("ru-RU", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
