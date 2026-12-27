"use client";

import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  PROJECT_COLORS,
  ProjectCrmContactRef,
  ProjectCrmDealRef,
  ProjectItem,
} from "../types";
import { createProjectAction, updateProjectAction } from "../actions";
import { X, FolderKanban, Check, AlertCircle, Briefcase, User, Search } from "lucide-react";

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingProject?: ProjectItem | null;
  crmContacts: ProjectCrmContactRef[];
  crmDeals: ProjectCrmDealRef[];
  onSaved: (projectId?: string, boardId?: string | null) => void;
}

export function CreateProjectModal({
  isOpen,
  onClose,
  editingProject,
  crmContacts,
  crmDeals,
  onSaved,
}: CreateProjectModalProps) {
  const [mounted, setMounted] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [dealId, setDealId] = useState("");
  const [contactId, setContactId] = useState("");
  const [dealSearch, setDealSearch] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    if (editingProject) {
      setName(editingProject.name);
      setDescription(editingProject.description || "");
      setColor(editingProject.color || PROJECT_COLORS[0]);
      setDealId(editingProject.dealId || "");
      setContactId(editingProject.contactId || "");
    } else {
      setName("");
      setDescription("");
      setColor(PROJECT_COLORS[0]);
      setDealId("");
      setContactId("");
    }
    setDealSearch("");
    setContactSearch("");
    setError(null);
  }, [isOpen, editingProject]);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  const filteredDeals = useMemo(() => {
    const q = dealSearch.trim().toLowerCase();
    if (!q) return crmDeals.slice(0, 80);
    return crmDeals
      .filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.contactName.toLowerCase().includes(q) ||
          d.contactPhone.toLowerCase().includes(q) ||
          d.pipelineName.toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [crmDeals, dealSearch]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return crmContacts.slice(0, 80);
    return crmContacts
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.company && c.company.toLowerCase().includes(q))
      )
      .slice(0, 80);
  }, [crmContacts, contactSearch]);

  if (!isOpen || !mounted) return null;

  const handleDealChange = (nextDealId: string) => {
    setDealId(nextDealId);
    if (nextDealId) {
      const matched = crmDeals.find((d) => d.id === nextDealId);
      if (matched) setContactId(matched.contactId);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Укажите название проекта");
      return;
    }

    setSaving(true);
    setError(null);

    if (editingProject) {
      const res = await updateProjectAction(editingProject.id, {
        name: name.trim(),
        description: description.trim() || null,
        color,
        dealId: dealId || null,
        contactId: contactId || null,
      });
      setSaving(false);
      if (!res.success) {
        setError(res.error || "Ошибка сохранения проекта");
      } else {
        onSaved(editingProject.id);
        onClose();
      }
    } else {
      const res = await createProjectAction({
        name: name.trim(),
        description: description.trim() || undefined,
        color,
        dealId: dealId || null,
        contactId: contactId || null,
      });
      setSaving(false);
      if (!res.success) {
        setError(res.error || "Ошибка создания проекта");
      } else {
        onSaved(res.projectId, res.boardId);
        onClose();
      }
    }
  };

  return createPortal(
    <div className="fixed inset-0 !m-0 z-50 flex items-end md:items-center justify-center md:p-4">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
      />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full md:max-w-lg max-h-[92dvh] bg-white rounded-t-3xl md:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0"
              style={{ backgroundColor: color }}
            >
              <FolderKanban className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {editingProject ? "Настройки проекта" : "Новый проект"}
              </h2>
              <p className="text-[11px] text-slate-500">
                Создайте пространство с доской, колонками и привязкой к CRM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 md:p-1.5 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Название проекта *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Запуск таргета — Клиника Альфа"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs font-medium"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Описание / цель проекта
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Краткое описание задач, KPI или договорённостей..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs resize-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">
              Цвет проекта
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {PROJECT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  aria-label={`Цвет ${hex}`}
                  className={`w-7 h-7 rounded-lg transition-all cursor-pointer flex items-center justify-center ${
                    color === hex ? "ring-2 ring-offset-2 ring-blue-500 scale-110" : "hover:scale-105"
                  }`}
                  style={{ backgroundColor: hex }}
                >
                  {color === hex && <Check className="w-3.5 h-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          {/* CRM Sync section */}
          <div className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200/80 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
              Синхронизация с CRM (опционально)
            </div>

            {/* Deal */}
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                <span>Привязать сделку</span>
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={dealSearch}
                  onChange={(e) => setDealSearch(e.target.value)}
                  placeholder="Фильтр сделок по названию или телефону..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <select
                value={dealId}
                onChange={(e) => handleDealChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Без привязки к сделке</option>
                {filteredDeals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} — {d.contactName} ({d.pipelineName})
                  </option>
                ))}
              </select>
            </div>

            {/* Contact */}
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-emerald-600" />
                <span>Привязать контакт</span>
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder="Фильтр контактов по имени или телефону..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Без привязки к контакту</option>
                {filteredContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone}){c.company ? ` · ${c.company}` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 flex items-center justify-end gap-2 shrink-0 tg-safe-bottom">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] md:min-h-0 px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="min-h-[42px] md:min-h-0 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>
              {saving
                ? "Сохранение..."
                : editingProject
                ? "Сохранить"
                : "Создать проект"}
            </span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
