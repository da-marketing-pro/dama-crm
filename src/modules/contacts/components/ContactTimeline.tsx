"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import { ContactNoteItem, ContactPaymentItem, ContactTaskItem } from "../types";
import { addContactNote } from "../actions";
import { formatCurrency } from "@/lib/utils";
import {
  MessageSquare,
  CreditCard,
  CheckSquare,
  Send,
  Clock,
  CheckCircle2,
  Circle,
  MessageCircle,
  Settings,
} from "lucide-react";

interface ContactTimelineProps {
  contactId: string;
  notes: ContactNoteItem[];
  payments: ContactPaymentItem[];
  tasks: ContactTaskItem[];
  feedSearch?: string;
  onNoteAdded?: () => void;
  onOpenWhatsApp?: () => void;
}

type TimelineEvent = {
  id: string;
  date: Date;
  type: "note" | "audit" | "payment" | "task";
  authorName?: string;
  content: string;
  meta?: any;
};

export function ContactTimeline({
  contactId,
  notes,
  payments,
  tasks,
  feedSearch = "",
  onNoteAdded,
  onOpenWhatsApp,
}: ContactTimelineProps) {
  const [localNotes, setLocalNotes] = useState<ContactNoteItem[]>(notes);
  const [newNote, setNewNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalNotes(notes);
  }, [notes]);

  // Combine & sort ascending (chronological: oldest at top, newest at bottom — identical to DealDrawer)
  const events = useMemo(() => {
    const items: TimelineEvent[] = [];

    localNotes.forEach((n) => {
      const isAudit =
        n.content.includes("установлено значение") ||
        n.content.includes("изменено") ||
        n.content.includes("изменен") ||
        n.content.includes("перемещена") ||
        n.content.includes("Теги контакта:") ||
        n.content.includes("Для контакта поле");
      items.push({
        id: `note-${n.id}`,
        date: new Date(n.createdAt),
        type: isAudit ? "audit" : "note",
        authorName: n.author?.name || "Менеджер",
        content: n.content,
      });
    });

    tasks.forEach((t) => {
      items.push({
        id: `task-${t.id}`,
        date: new Date(t.dueDate),
        type: "task",
        authorName: t.assignedTo?.name || "Ответственный",
        content: t.title,
        meta: t,
      });
    });

    payments.forEach((p) => {
      items.push({
        id: `payment-${p.id}`,
        date: new Date(p.paymentDate),
        type: "payment",
        authorName: "Бухгалтерия / CRM",
        content: `Оплата: ${formatCurrency(p.amount, p.currency)}${p.comment ? ` (${p.comment})` : ""}`,
        meta: p,
      });
    });

    // Sort ascending: oldest at top -> newest at bottom (matches DealDrawer)
    items.sort((a, b) => a.date.getTime() - b.date.getTime());

    if (feedSearch.trim()) {
      const q = feedSearch.toLowerCase();
      return items.filter(
        (it) =>
          it.content.toLowerCase().includes(q) ||
          it.authorName?.toLowerCase().includes(q)
      );
    }

    return items;
  }, [localNotes, payments, tasks, feedSearch]);

  const scrollToBottom = (smooth = false) => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    }
  };

  // Auto-scroll to bottom so the latest events are in view (identical to DealDrawer)
  useEffect(() => {
    const timer = setTimeout(() => {
      scrollToBottom(false);
    }, 60);
    return () => clearTimeout(timer);
  }, [events.length, contactId]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;

    setError(null);
    setSubmitting(true);

    const res = await addContactNote(contactId, newNote.trim());
    setSubmitting(false);

    if (!res.success) {
      setError(res.error || "Ошибка сохранения заметки");
    } else {
      if (res.note) {
        setLocalNotes((prev) => [...prev, res.note as ContactNoteItem]);
      }
      setNewNote("");
      setTimeout(() => scrollToBottom(true), 80);
      if (onNoteAdded) onNoteAdded();
    }
  };

  const formatEventDate = (date: Date) => {
    return date.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-[#0b1622]">
      {/* Scrollable Timeline Feed */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3"
      >
        <div className="flex justify-center">
          <span className="px-3 py-1 rounded-full bg-[#132537] border border-[#1f3954] text-[11px] font-medium text-slate-400">
            Начало истории контакта
          </span>
        </div>

        {events.length === 0 ? (
          <div className="text-center py-12 text-slate-500 text-xs">
            {feedSearch.trim()
              ? "По вашему запросу событий не найдено"
              : "История взаимодействий пока пуста. Добавьте первое примечание ниже."}
          </div>
        ) : (
          events.map((ev) => {
            if (ev.type === "payment") {
              const p = ev.meta as ContactPaymentItem;
              return (
                <div
                  key={ev.id}
                  className="rounded-xl bg-emerald-950/35 border border-emerald-800/60 px-3.5 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{ev.authorName}</span>
                    </span>
                    <span className="text-slate-400 font-mono text-[10px]">
                      {formatEventDate(ev.date)}
                    </span>
                  </div>
                  <div className="text-emerald-100 font-medium">{ev.content}</div>
                  {p?.deal && (
                    <div className="text-[11px] text-emerald-400/80">
                      Сделка: {p.deal.title}
                    </div>
                  )}
                </div>
              );
            }

            if (ev.type === "task") {
              const t = ev.meta as ContactTaskItem;
              return (
                <div
                  key={ev.id}
                  className={`rounded-xl px-3.5 py-2.5 text-xs space-y-1 border ${
                    t.isCompleted
                      ? "bg-[#112131] border-[#1c334a] opacity-80"
                      : "bg-amber-950/25 border-amber-800/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                      {t.isCompleted ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>
                        Задача · {ev.authorName}
                      </span>
                    </span>
                    <span className="text-slate-400 font-mono text-[10px] flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatEventDate(ev.date)}
                    </span>
                  </div>
                  <div
                    className={`font-medium ${
                      t.isCompleted ? "line-through text-slate-400" : "text-slate-100"
                    }`}
                  >
                    {ev.content}
                  </div>
                  {t.resultComment && (
                    <div className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-800/50 rounded-lg px-2.5 py-1 mt-1">
                      Итог: {t.resultComment}
                    </div>
                  )}
                </div>
              );
            }

            if (ev.type === "audit") {
              return (
                <div
                  key={ev.id}
                  className="rounded-xl bg-[#112030] border border-[#1d344c] px-3.5 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-blue-300 flex items-center gap-1.5">
                      <Settings className="w-3.5 h-3.5 text-blue-400" />
                      <span>{ev.authorName}</span>
                    </span>
                    <span className="text-slate-500 font-mono text-[10px]">
                      {formatEventDate(ev.date)}
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                    {ev.content}
                  </p>
                </div>
              );
            }

            // Regular note
            return (
              <div
                key={ev.id}
                className="rounded-xl bg-[#132537] border border-[#1f3954] px-3.5 py-2.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-blue-300 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-blue-400" />
                    <span>{ev.authorName}</span>
                  </span>
                  <span className="text-slate-400 font-mono text-[10px]">
                    {formatEventDate(ev.date)}
                  </span>
                </div>
                <p className="text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                  {ev.content}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Docked Note Composer (matches DealDrawer) */}
      <div className="bg-[#0f1d2b] border-t border-[#1b324d] px-3 sm:px-4 pt-2.5 pb-3 tg-safe-bottom shrink-0">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3 text-xs font-semibold">
            <span className="text-white border-b-2 border-[#2e70e9] pb-1">
              Примечание
            </span>
          </div>
          {onOpenWhatsApp && (
            <button
              type="button"
              onClick={onOpenWhatsApp}
              className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>В чат WhatsApp</span>
            </button>
          )}
        </div>

        <form onSubmit={handleAddNote} className="space-y-2">
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleAddNote(e);
                }
              }}
              placeholder="Примечание: введите текст..."
              className="flex-1 bg-[#162838] border border-[#223c56] text-slate-100 placeholder-slate-500 text-base md:text-xs rounded-lg p-2.5 focus:border-[#2e70e9] focus:outline-none resize-none"
            />
            <button
              type="submit"
              disabled={submitting || !newNote.trim()}
              className="min-h-[44px] md:min-h-[38px] px-3.5 py-2 bg-[#2e70e9] hover:bg-[#255ec4] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{submitting ? "..." : "Добавить"}</span>
            </button>
          </div>
          {error && <p className="text-xs text-rose-400">{error}</p>}
        </form>
      </div>
    </div>
  );
}
