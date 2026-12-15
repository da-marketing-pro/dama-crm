"use client";

import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { ContactDetail, CustomFieldDef } from "../types";
import {
  buildExportColumns,
  ContactsExportFilters,
  CsvDelimiter,
  ExportFormat,
  filterContactsForExport,
  getContactCity,
  getContactStatus,
  getContactTagsList,
} from "@/lib/contactsExport";
import {
  X,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Columns,
  RotateCcw,
  Check,
  Tag,
  Calendar,
  AlertCircle,
} from "lucide-react";

interface PipelineOption {
  id: string;
  name: string;
  stages: {
    id: string;
    name: string;
    color: string;
    type: any;
  }[];
}

interface ExportContactsModalProps {
  isOpen: boolean;
  onClose: () => void;
  contacts: ContactDetail[];
  users: { id: string; name: string }[];
  customFieldDefs: CustomFieldDef[];
  pipelines: PipelineOption[];
  isAdmin: boolean;
}

function parseFieldOptions(raw: any): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toYmd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function ExportContactsModal({
  isOpen,
  onClose,
  contacts,
  users,
  customFieldDefs,
  pipelines,
  isAdmin,
}: ExportContactsModalProps) {
  const [mounted, setMounted] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [csvDelimiter, setCsvDelimiter] = useState<CsvDelimiter>(";");

  // Filters (amoCRM-style)
  const [assignedToId, setAssignedToId] = useState("");
  const [status, setStatus] = useState("");
  const [city, setCity] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<"any" | "all">("any");
  const [pipelineId, setPipelineId] = useState("");
  const [stageId, setStageId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [onlyWithPayments, setOnlyWithPayments] = useState(false);
  const [onlyWithEmail, setOnlyWithEmail] = useState(false);

  // Columns selection
  const allColumns = useMemo(
    () => buildExportColumns(customFieldDefs, contacts),
    [customFieldDefs, contacts]
  );
  const [selectedColumnIds, setSelectedColumnIds] = useState<string[]>(() =>
    allColumns.map((c) => c.id)
  );
  const [showColumnsSection, setShowColumnsSection] = useState(false);

  // Export status
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setSelectedColumnIds((prev) => {
      if (prev.length === 0) return allColumns.map((c) => c.id);
      const validSet = new Set(allColumns.map((c) => c.id));
      const kept = prev.filter((id) => validSet.has(id));
      return kept.length > 0 ? kept : allColumns.map((c) => c.id);
    });
  }, [allColumns]);

  // Lock body scroll when open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Available options for filters
  const { allTags, allStatuses, allCities } = useMemo(() => {
    const tagSet = new Set<string>();
    const statusSet = new Set<string>();
    const citySet = new Set<string>();

    for (const def of customFieldDefs) {
      if (/статус|тип.*клиент/i.test(def.name)) {
        parseFieldOptions(def.options).forEach((o) => statusSet.add(o));
      }
      if (/город/i.test(def.name)) {
        parseFieldOptions(def.options).forEach((o) => citySet.add(o));
      }
    }

    for (const c of contacts) {
      getContactTagsList(c).forEach((t) => tagSet.add(t));
      const st = getContactStatus(c);
      if (st) statusSet.add(st);
      const ct = getContactCity(c);
      if (ct) citySet.add(ct);
    }

    return {
      allTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, "ru")),
      allStatuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b, "ru")),
      allCities: Array.from(citySet).sort((a, b) => a.localeCompare(b, "ru")),
    };
  }, [contacts, customFieldDefs]);

  const activePipelineObj = useMemo(
    () => pipelines.find((p) => p.id === pipelineId) || null,
    [pipelines, pipelineId]
  );

  const currentFilters: ContactsExportFilters = useMemo(
    () => ({
      assignedToId: assignedToId || undefined,
      status: status || undefined,
      city: city || undefined,
      tags: selectedTags.length > 0 ? selectedTags : undefined,
      tagMatchMode,
      pipelineId: pipelineId || undefined,
      stageId: stageId || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      onlyWithPayments,
      onlyWithEmail,
    }),
    [
      assignedToId,
      status,
      city,
      selectedTags,
      tagMatchMode,
      pipelineId,
      stageId,
      dateFrom,
      dateTo,
      onlyWithPayments,
      onlyWithEmail,
    ]
  );

  const matchedContacts = useMemo(
    () => filterContactsForExport(contacts, currentFilters),
    [contacts, currentFilters]
  );

  const hasActiveFilters = Boolean(
    assignedToId ||
      status ||
      city ||
      selectedTags.length > 0 ||
      pipelineId ||
      stageId ||
      dateFrom ||
      dateTo ||
      onlyWithPayments ||
      onlyWithEmail
  );

  const resetFilters = () => {
    setAssignedToId("");
    setStatus("");
    setCity("");
    setSelectedTags([]);
    setTagMatchMode("any");
    setPipelineId("");
    setStageId("");
    setDateFrom("");
    setDateTo("");
    setOnlyWithPayments(false);
    setOnlyWithEmail(false);
    setExportError(null);
  };

  const applyQuickDate = (daysBack: number | null) => {
    if (daysBack === null) {
      setDateFrom("");
      setDateTo("");
      return;
    }
    const now = new Date();
    const from = new Date();
    from.setDate(now.getDate() - daysBack);
    setDateFrom(toYmd(from));
    setDateTo(toYmd(now));
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleColumn = (id: string) => {
    setSelectedColumnIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleDownload = async () => {
    if (matchedContacts.length === 0) {
      setExportError("По выбранным фильтрам нет контактов для выгрузки");
      return;
    }
    if (selectedColumnIds.length === 0) {
      setExportError("Выберите хотя бы один столбец для выгрузки");
      return;
    }

    setExportError(null);
    setIsExporting(true);

    try {
      const res = await fetch("/api/contacts/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          delimiter: csvDelimiter,
          filters: currentFilters,
          columnIds: selectedColumnIds,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Ошибка выгрузки (HTTP ${res.status})`);
      }

      const blob = await res.blob();
      const dateStamp = new Date().toISOString().slice(0, 10);
      const ext = format === "csv" ? "csv" : "xlsx";
      const fileName = `CRM_Contacts_${dateStamp}.${ext}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      onClose();
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : "Ошибка при формировании файла");
    } finally {
      setIsExporting(false);
    }
  };

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 !m-0 z-50 flex items-end md:items-center justify-center md:p-4">
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
      />

      {/* Modal / Mobile Bottom Sheet */}
      <div className="relative z-10 w-full md:max-w-2xl max-h-[92dvh] bg-white rounded-t-3xl md:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in slide-in-from-bottom md:zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Экспорт контактов
              </h2>
              <p className="text-[11px] text-slate-500">
                Настройте формат, фильтры и столбцы выгрузки
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:p-1.5 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {/* 1. Формат файла */}
          <div className="space-y-2">
            <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
              1. Формат файла
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setFormat("xlsx")}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  format === "xlsx"
                    ? "bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    format === "xlsx"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">Excel (.xlsx)</div>
                  <div className="text-[11px] text-slate-500">Готовая таблица с колонками</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFormat("csv")}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  format === "csv"
                    ? "bg-blue-50 border-blue-500 ring-2 ring-blue-500/20"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    format === "csv"
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">CSV (.csv)</div>
                  <div className="text-[11px] text-slate-500">Универсальный UTF-8 формат</div>
                </div>
              </button>
            </div>

            {format === "csv" && (
              <div className="flex items-center gap-3 pt-1 text-[11px] text-slate-600">
                <span className="font-semibold">Разделитель CSV:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="csvDelimiter"
                    checked={csvDelimiter === ";"}
                    onChange={() => setCsvDelimiter(";")}
                    className="text-blue-600"
                  />
                  <span>Точка с запятой (;) — для Excel</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="csvDelimiter"
                    checked={csvDelimiter === ","}
                    onChange={() => setCsvDelimiter(",")}
                    className="text-blue-600"
                  />
                  <span>Запятая (,)</span>
                </label>
              </div>
            )}
          </div>

          {/* 2. Фильтры выгрузки (amoCRM-style) */}
          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-700 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-blue-600" />
                <span>2. Фильтры выгрузки</span>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Сбросить фильтры</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Ответственный */}
              {isAdmin && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Ответственный
                  </label>
                  <select
                    value={assignedToId}
                    onChange={(e) => setAssignedToId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                  >
                    <option value="">Все менеджеры</option>
                    <option value="UNASSIGNED">Не назначен</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Статус клиента */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Статус клиента
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                >
                  <option value="">Все статусы</option>
                  {allStatuses.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {/* Город */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Город
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                >
                  <option value="">Все города</option>
                  {allCities.map((ct) => (
                    <option key={ct} value={ct}>
                      {ct}
                    </option>
                  ))}
                </select>
              </div>

              {/* Воронка / Сделки */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Воронка / наличие сделок
                </label>
                <select
                  value={pipelineId}
                  onChange={(e) => {
                    setPipelineId(e.target.value);
                    setStageId("");
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                >
                  <option value="">Все контакты</option>
                  <option value="HAS_OPEN_DEAL">Только с активной сделкой</option>
                  <option value="NO_DEALS">Без сделок</option>
                  {pipelines.map((p) => (
                    <option key={p.id} value={p.id}>
                      Воронка: {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Этап выбранной воронки */}
              {activePipelineObj && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Этап воронки «{activePipelineObj.name}»
                  </label>
                  <select
                    value={stageId}
                    onChange={(e) => setStageId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                  >
                    <option value="">Все этапы воронки</option>
                    {activePipelineObj.stages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Период создания */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>Дата создания</span>
                </label>
                <div className="flex items-center gap-1 flex-wrap">
                  {[
                    { label: "Сегодня", days: 0 },
                    { label: "7 дней", days: 7 },
                    { label: "30 дней", days: 30 },
                    { label: "Всё время", days: null },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyQuickDate(preset.days)}
                      className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-600 text-[10px] font-semibold transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                />
              </div>
            </div>

            {/* Теги контакта */}
            {allTags.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                    <Tag className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Теги контакта</span>
                  </label>
                  {selectedTags.length > 1 && (
                    <div className="flex items-center gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setTagMatchMode("any")}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                          tagMatchMode === "any"
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        Любой из
                      </button>
                      <button
                        type="button"
                        onClick={() => setTagMatchMode("all")}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                          tagMatchMode === "all"
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        Все выбранные
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                  {allTags.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer flex items-center gap-1 ${
                          active
                            ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                            : "bg-white text-slate-700 border-slate-200 hover:border-emerald-400"
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                        <span>#{tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Доп. условия */}
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithPayments}
                  onChange={(e) => setOnlyWithPayments(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                />
                <span>Только с оплатами</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithEmail}
                  onChange={(e) => setOnlyWithEmail(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                />
                <span>Только с указанным Email</span>
              </label>
            </div>
          </div>

          {/* 3. Столбцы выгрузки */}
          <div className="space-y-2 pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowColumnsSection(!showColumnsSection)}
                className="font-bold text-slate-700 uppercase tracking-wider text-[11px] flex items-center gap-1.5 cursor-pointer hover:text-blue-700"
              >
                <Columns className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  3. Поля выгрузки ({selectedColumnIds.length} из {allColumns.length})
                </span>
                <span className="text-blue-600 normal-case font-semibold ml-1">
                  {showColumnsSection ? "Скрыть" : "Настроить"}
                </span>
              </button>

              {showColumnsSection && (
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedColumnIds(allColumns.map((c) => c.id))}
                    className="text-blue-600 hover:underline font-semibold cursor-pointer"
                  >
                    Выбрать все
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedColumnIds(["name", "company", "phone", "city", "status", "tags"])
                    }
                    className="text-slate-500 hover:underline font-medium cursor-pointer"
                  >
                    Основные
                  </button>
                </div>
              )}
            </div>

            {showColumnsSection && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 max-h-48 overflow-y-auto">
                {allColumns.map((col) => {
                  const checked = selectedColumnIds.includes(col.id);
                  return (
                    <label
                      key={col.id}
                      className="inline-flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white cursor-pointer select-none text-[11px] text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleColumn(col.id)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer shrink-0"
                      />
                      <span className="truncate" title={col.label}>
                        {col.label}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {exportError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0 tg-safe-bottom">
          <div className="text-xs text-slate-600">
            К выгрузке:{" "}
            <strong className="text-slate-900 font-black">
              {matchedContacts.length}
            </strong>{" "}
            из {contacts.length} контактов
          </div>

          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] md:min-h-0 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={isExporting || matchedContacts.length === 0}
              onClick={handleDownload}
              className="min-h-[44px] md:min-h-0 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>
                {isExporting
                  ? "Формирование..."
                  : format === "xlsx"
                  ? "Скачать Excel (.xlsx)"
                  : "Скачать CSV (.csv)"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
