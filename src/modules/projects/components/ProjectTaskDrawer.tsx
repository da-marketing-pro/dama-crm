"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ProjectTaskPriority } from "@prisma/client";
import {
  formatMinutesShort,
  getInitials,
  isTaskOverdue,
  PRESET_STICKERS,
  PRIORITY_META,
  ProjectBoardItem,
  ProjectCrmContactRef,
  ProjectCrmDealRef,
  ProjectItem,
  ProjectSticker,
  ProjectSubtaskItem,
  ProjectTaskCommentItem,
  ProjectTaskItem,
  ProjectUserRef,
} from "../types";
import {
  addProjectTaskCommentAction,
  convertSubtaskToTaskAction,
  createProjectSubtaskAction,
  deleteProjectSubtaskAction,
  deleteProjectTaskAction,
  getProjectTaskDetailsAction,
  toggleProjectSubtaskAction,
  updateProjectTaskAction,
} from "../actions";
import { formatCurrency } from "@/lib/utils";
import {
  X,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Trash2,
  Plus,
  Send,
  Tag,
  Users,
  Briefcase,
  User,
  Phone,
  MessageCircle,
  ExternalLink,
  ListChecks,
  ArrowUpRight,
  ChevronLeft,
  AlertCircle,
  Timer,
  MapPin,
  Building,
  Mail,
} from "lucide-react";

interface ProjectTaskDrawerProps {
  task: ProjectTaskItem | null;
  project: ProjectItem | null;
  board: ProjectBoardItem | null;
  isOpen: boolean;
  onClose: () => void;
  users: ProjectUserRef[];
  currentUserId: string;
  crmContacts: ProjectCrmContactRef[];
  crmDeals: ProjectCrmDealRef[];
  onUpdated: () => void;
  onDeleted: () => void;
  onOpenDealDrawer?: (dealId: string) => void;
}

function toLocalDatetimeValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function ProjectTaskDrawer({
  task,
  project,
  board,
  isOpen,
  onClose,
  users,
  currentUserId,
  crmContacts,
  crmDeals,
  onUpdated,
  onDeleted,
  onOpenDealDrawer,
}: ProjectTaskDrawerProps) {
  const [mounted, setMounted] = useState(false);
  const [mobileTab, setMobileTab] = useState<"details" | "chat">("details");

  // Core editable fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [columnId, setColumnId] = useState("");
  const [priority, setPriority] = useState<ProjectTaskPriority>("MEDIUM");
  const [dueDate, setDueDate] = useState("");
  const [estimateMinutes, setEstimateMinutes] = useState<string>("");
  const [spentMinutes, setSpentMinutes] = useState<number>(0);
  const [isCompleted, setIsCompleted] = useState(false);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [stickers, setStickers] = useState<ProjectSticker[]>([]);
  const [contactId, setContactId] = useState<string>("");
  const [dealId, setDealId] = useState<string>("");

  // Live subtasks & comments
  const [subtasks, setSubtasks] = useState<ProjectSubtaskItem[]>([]);
  const [comments, setComments] = useState<ProjectTaskCommentItem[]>([]);

  // Sub-forms
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [newSubtaskAssigneeId, setNewSubtaskAssigneeId] = useState("");
  const [newSubtaskDueDate, setNewSubtaskDueDate] = useState("");
  const [subtaskBusy, setSubtaskBusy] = useState(false);

  const [stickerMenuOpen, setStickerMenuOpen] = useState(false);
  const [customStickerLabel, setCustomStickerLabel] = useState("");
  const [customStickerColor, setCustomStickerColor] = useState("#8B5CF6");

  const [assigneeMenuOpen, setAssigneeMenuOpen] = useState(false);

  const [showCrmPicker, setShowCrmPicker] = useState(false);
  const [crmDealSearch, setCrmDealSearch] = useState("");
  const [crmContactSearch, setCrmContactSearch] = useState("");

  const [commentText, setCommentText] = useState("");
  const [sendingComment, setSendingComment] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialSnap, setInitialSnap] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen || !task) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen, task]);

  useEffect(() => {
    if (!task) return;
    const localDue = toLocalDatetimeValue(task.dueDate);
    setTitle(task.title);
    setDescription(task.description || "");
    setColumnId(task.columnId);
    setPriority(task.priority);
    setDueDate(localDue);
    setEstimateMinutes(
      task.estimateMinutes !== null && task.estimateMinutes !== undefined
        ? String(task.estimateMinutes)
        : ""
    );
    setSpentMinutes(task.spentMinutes || 0);
    setIsCompleted(task.isCompleted);
    setAssigneeIds(task.assignees.map((a) => a.id));
    setStickers(task.stickers || []);
    setContactId(task.contactId || "");
    setDealId(task.dealId || "");
    setSubtasks(task.subtasks || []);
    setComments(task.comments || []);
    setError(null);
    setSavedToast(false);
    setShowCrmPicker(false);
    setStickerMenuOpen(false);
    setAssigneeMenuOpen(false);

    setInitialSnap(
      JSON.stringify({
        title: task.title,
        description: task.description || "",
        columnId: task.columnId,
        priority: task.priority,
        dueDate: localDue,
        estimateMinutes:
          task.estimateMinutes !== null && task.estimateMinutes !== undefined
            ? String(task.estimateMinutes)
            : "",
        spentMinutes: task.spentMinutes || 0,
        contactId: task.contactId || "",
        dealId: task.dealId || "",
      })
    );

    // Fetch fresh details in background so chat/subtasks are up to date
    getProjectTaskDetailsAction(task.id)
      .then((res) => {
        if (res.success && res.task) {
          setSubtasks(res.task.subtasks);
          setComments(res.task.comments);
        }
      })
      .catch(() => {});
  }, [task?.id]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [comments.length, mobileTab]);

  const hasUnsaved = useMemo(() => {
    if (!initialSnap) return false;
    return (
      JSON.stringify({
        title,
        description,
        columnId,
        priority,
        dueDate,
        estimateMinutes,
        spentMinutes,
        contactId,
        dealId,
      }) !== initialSnap
    );
  }, [
    initialSnap,
    title,
    description,
    columnId,
    priority,
    dueDate,
    estimateMinutes,
    spentMinutes,
    contactId,
    dealId,
  ]);

  const linkedContact = useMemo(() => {
    if (!contactId) return task?.contact || null;
    return crmContacts.find((c) => c.id === contactId) || task?.contact || null;
  }, [contactId, crmContacts, task?.contact]);

  const linkedDeal = useMemo(() => {
    if (!dealId) return task?.deal || null;
    return crmDeals.find((d) => d.id === dealId) || task?.deal || null;
  }, [dealId, crmDeals, task?.deal]);

  const filteredDeals = useMemo(() => {
    const q = crmDealSearch.trim().toLowerCase();
    if (!q) return crmDeals.slice(0, 60);
    return crmDeals
      .filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.contactName.toLowerCase().includes(q) ||
          d.contactPhone.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [crmDeals, crmDealSearch]);

  const filteredContacts = useMemo(() => {
    const q = crmContactSearch.trim().toLowerCase();
    if (!q) return crmContacts.slice(0, 60);
    return crmContacts
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.company && c.company.toLowerCase().includes(q))
      )
      .slice(0, 60);
  }, [crmContacts, crmContactSearch]);

  const completedSubtasksCount = subtasks.filter((s) => s.isCompleted).length;
  const subtaskProgress =
    subtasks.length > 0 ? Math.round((completedSubtasksCount / subtasks.length) * 100) : 0;

  if (!isOpen || !task || !mounted) return null;

  const flashSaved = () => {
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  const handleSave = async () => {
    if (!title.trim()) {
      setError("Укажите название задачи");
      return;
    }
    setSaving(true);
    setError(null);

    const isoDue = dueDate ? new Date(dueDate).toISOString() : null;
    const estNum = estimateMinutes.trim() ? Number(estimateMinutes) : null;

    const res = await updateProjectTaskAction(task.id, {
      title: title.trim(),
      description: description.trim() || null,
      columnId,
      priority,
      dueDate: isoDue,
      estimateMinutes: estNum !== null && !isNaN(estNum) ? estNum : null,
      spentMinutes,
      contactId: contactId || null,
      dealId: dealId || null,
    });

    setSaving(false);
    if (!res.success) {
      setError(res.error || "Ошибка сохранения задачи");
      return;
    }

    if (res.task) {
      setIsCompleted(res.task.isCompleted);
      setComments(res.task.comments);
    }
    setInitialSnap(
      JSON.stringify({
        title: title.trim(),
        description: description.trim(),
        columnId,
        priority,
        dueDate,
        estimateMinutes,
        spentMinutes,
        contactId,
        dealId,
      })
    );
    flashSaved();
    onUpdated();
  };

  const handleToggleComplete = async () => {
    const next = !isCompleted;
    setIsCompleted(next);
    const res = await updateProjectTaskAction(task.id, { isCompleted: next });
    if (res.success) {
      if (res.task) setComments(res.task.comments);
      onUpdated();
    } else {
      setIsCompleted(!next);
      setError(res.error || "Ошибка обновления статуса");
    }
  };

  const handleToggleAssignee = async (userId: string) => {
    const next = assigneeIds.includes(userId)
      ? assigneeIds.filter((id) => id !== userId)
      : [...assigneeIds, userId];
    setAssigneeIds(next);
    const res = await updateProjectTaskAction(task.id, { assigneeIds: next });
    if (res.success) {
      if (res.task) setComments(res.task.comments);
      flashSaved();
      onUpdated();
    }
  };

  const handleAddSticker = async (sticker: ProjectSticker) => {
    const cleanLabel = sticker.label.trim();
    if (!cleanLabel) return;
    if (stickers.some((s) => s.label.toLowerCase() === cleanLabel.toLowerCase())) {
      return;
    }
    const next = [...stickers, { label: cleanLabel, color: sticker.color }];
    setStickers(next);
    setCustomStickerLabel("");
    await updateProjectTaskAction(task.id, { stickers: next });
    flashSaved();
    onUpdated();
  };

  const handleRemoveSticker = async (idx: number) => {
    const next = stickers.filter((_, i) => i !== idx);
    setStickers(next);
    await updateProjectTaskAction(task.id, { stickers: next });
    onUpdated();
  };

  const handleAddTime = async (minutes: number) => {
    const next = Math.max(0, spentMinutes + minutes);
    setSpentMinutes(next);
    const res = await updateProjectTaskAction(task.id, { spentMinutes: next });
    if (res.success) {
      setInitialSnap((prev) => {
        try {
          const parsed = JSON.parse(prev);
          return JSON.stringify({ ...parsed, spentMinutes: next });
        } catch {
          return prev;
        }
      });
      flashSaved();
      onUpdated();
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
    setSubtaskBusy(true);
    const res = await createProjectSubtaskAction(task.id, {
      title: newSubtaskTitle.trim(),
      assignedToId: newSubtaskAssigneeId || null,
      dueDate: newSubtaskDueDate ? new Date(newSubtaskDueDate).toISOString() : null,
    });
    setSubtaskBusy(false);
    if (res.success && res.subtask) {
      setSubtasks((prev) => [...prev, res.subtask!]);
      setNewSubtaskTitle("");
      setNewSubtaskAssigneeId("");
      setNewSubtaskDueDate("");
      onUpdated();
    } else if (res.error) {
      setError(res.error);
    }
  };

  const handleToggleSubtask = async (sub: ProjectSubtaskItem) => {
    const next = !sub.isCompleted;
    setSubtasks((prev) =>
      prev.map((s) => (s.id === sub.id ? { ...s, isCompleted: next } : s))
    );
    await toggleProjectSubtaskAction(sub.id, next);
    onUpdated();
  };

  const handleDeleteSubtask = async (subId: string) => {
    setSubtasks((prev) => prev.filter((s) => s.id !== subId));
    await deleteProjectSubtaskAction(subId);
    onUpdated();
  };

  const handleConvertSubtask = async (sub: ProjectSubtaskItem) => {
    if (!confirm(`Вынести подзадачу «${sub.title}» в отдельную задачу на доске?`)) return;
    const res = await convertSubtaskToTaskAction(sub.id);
    if (res.success) {
      setSubtasks((prev) => prev.filter((s) => s.id !== sub.id));
      const refreshed = await getProjectTaskDetailsAction(task.id);
      if (refreshed.success && refreshed.task) {
        setComments(refreshed.task.comments);
      }
      onUpdated();
    } else if (res.error) {
      setError(res.error);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || sendingComment) return;
    setSendingComment(true);
    const res = await addProjectTaskCommentAction(task.id, commentText.trim());
    setSendingComment(false);
    if (res.success && res.comment) {
      setComments((prev) => [...prev, res.comment!]);
      setCommentText("");
      onUpdated();
    } else if (res.error) {
      setError(res.error);
    }
  };

  const handleDeleteTask = async () => {
    if (!confirm(`Удалить задачу #${task.taskNumber} «${title}»?`)) return;
    const res = await deleteProjectTaskAction(task.id);
    if (res.success) {
      onDeleted();
      onClose();
    } else {
      setError(res.error || "Ошибка удаления задачи");
    }
  };

  const handleLinkDeal = async (nextDealId: string) => {
    setDealId(nextDealId);
    let nextContactId = contactId;
    if (nextDealId) {
      const matched = crmDeals.find((d) => d.id === nextDealId);
      if (matched) {
        nextContactId = matched.contactId;
        setContactId(matched.contactId);
      }
    }
    await updateProjectTaskAction(task.id, {
      dealId: nextDealId || null,
      contactId: nextContactId || null,
    });
    flashSaved();
    onUpdated();
  };

  const handleLinkContact = async (nextContactId: string) => {
    setContactId(nextContactId);
    await updateProjectTaskAction(task.id, {
      contactId: nextContactId || null,
    });
    flashSaved();
    onUpdated();
  };

  const overdue = isTaskOverdue({ dueDate: dueDate || null, isCompleted });

  return createPortal(
    <div
      style={{
        height: "var(--app-height, 100dvh)",
        maxHeight: "var(--app-height, 100dvh)",
      }}
      className="fixed inset-0 !m-0 z-50 w-full max-w-[100vw] overflow-hidden flex items-stretch justify-end"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
      />

      {/* Drawer (matches DealDrawer / ContactDrawer max-w-[min(1280px,100vw)]) */}
      <div className="relative z-10 w-full max-w-[min(1280px,100vw)] h-full max-h-full bg-white text-slate-900 shadow-2xl flex flex-col border-l border-slate-200 animate-in slide-in-from-right duration-200 overflow-hidden">
        {/* TOP HEADER */}
        <div className="min-h-[56px] px-3 sm:px-5 py-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))] md:pt-2 border-b border-slate-200 bg-slate-50/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть задачу"
              className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 md:p-1.5 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleToggleComplete}
              title={isCompleted ? "Вернуть в работу" : "Отметить выполненной"}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer shrink-0"
              style={
                isCompleted
                  ? { backgroundColor: "#ECFDF5", borderColor: "#6EE7B7", color: "#047857" }
                  : { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#334155" }
              }
            >
              {isCompleted ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <Circle className="w-4 h-4 text-slate-400" />
              )}
              <span className="hidden sm:inline">
                {isCompleted ? "Выполнено" : "Выполнить"}
              </span>
            </button>

            <span className="px-2 py-0.5 rounded bg-slate-200/80 text-slate-600 text-[11px] font-mono font-bold shrink-0">
              #{task.taskNumber}
            </span>

            {project && (
              <span
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-slate-200 bg-white truncate max-w-[200px]"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: project.color }}
                />
                <span className="truncate">{project.name}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {savedToast && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                <Check className="w-3.5 h-3.5" />
                Сохранено
              </span>
            )}

            <button
              type="button"
              onClick={handleDeleteTask}
              title="Удалить задачу"
              aria-label="Удалить задачу"
              className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 md:p-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 md:p-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Error Bar */}
        {error && (
          <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button onClick={() => setError(null)} className="cursor-pointer font-bold">
              ✕
            </button>
          </div>
        )}

        {/* Mobile Tab Switcher */}
        <div className="md:hidden px-3 py-1.5 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="grid grid-cols-2 bg-slate-200/70 p-0.5 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setMobileTab("details")}
              className={`py-1.5 rounded-lg cursor-pointer transition-all ${
                mobileTab === "details"
                  ? "bg-white text-blue-700 shadow-xs"
                  : "text-slate-600"
              }`}
            >
              📋 Задача ({subtasks.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("chat")}
              className={`py-1.5 rounded-lg cursor-pointer transition-all ${
                mobileTab === "chat"
                  ? "bg-white text-blue-700 shadow-xs"
                  : "text-slate-600"
              }`}
            >
              💬 Чат ({comments.filter((c) => !c.isSystem).length})
            </button>
          </div>
        </div>

        {/* 2-COLUMN BODY (YouGile style: 7/12 Task Details + 5/12 Task Chat) */}
        <div className="flex-1 min-h-0 grid grid-cols-12 overflow-hidden">
          {/* LEFT: Task Editor, CRM Card & Subtasks */}
          <div
            className={`col-span-12 md:col-span-7 md:border-r border-slate-200 flex flex-col min-h-0 overflow-hidden ${
              mobileTab === "details" ? "flex" : "hidden md:flex"
            }`}
          >
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 text-xs">
              {/* Editable Title */}
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Название задачи"
                className={`w-full text-lg sm:text-xl font-bold bg-transparent border-b border-transparent focus:border-blue-500 focus:outline-none pb-1 transition-colors ${
                  isCompleted ? "line-through text-slate-400" : "text-slate-900"
                }`}
              />

              {/* Quick Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Колонка (статус)
                  </label>
                  <select
                    value={columnId}
                    onChange={(e) => setColumnId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {(board?.columns || []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Приоритет
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as ProjectTaskPriority)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {(Object.keys(PRIORITY_META) as ProjectTaskPriority[]).map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_META[p].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${
                      overdue ? "text-rose-600" : "text-slate-500"
                    }`}
                  >
                    Дедлайн {overdue ? "(просрочено)" : ""}
                  </label>
                  <input
                    type="datetime-local"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className={`w-full px-2.5 py-1.5 rounded-lg border bg-white text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      overdue ? "border-rose-300 text-rose-700 font-semibold" : "border-slate-200"
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1">
                    <Timer className="w-3 h-3" />
                    <span>Оценка (мин) / Затрачено</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      placeholder="мин"
                      value={estimateMinutes}
                      onChange={(e) => setEstimateMinutes(e.target.value)}
                      className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-base md:text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="text-[11px] font-bold text-slate-700 shrink-0">
                      / {formatMinutesShort(spentMinutes)}
                    </span>
                    <div className="flex items-center gap-1 ml-auto">
                      {[15, 30, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => handleAddTime(m)}
                          className="px-1.5 py-1 rounded bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-[10px] font-bold text-slate-600 hover:text-blue-700 cursor-pointer"
                          title={`Добавить ${m} минут в учёт времени`}
                        >
                          +{m === 60 ? "1ч" : `${m}м`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Assignees */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-blue-600" />
                    <span>Исполнители ({assigneeIds.length})</span>
                  </span>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setAssigneeMenuOpen(!assigneeMenuOpen)}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Назначить</span>
                    </button>

                    {assigneeMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-30">
                        {users.map((u) => {
                          const active = assigneeIds.includes(u.id);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => handleToggleAssignee(u.id)}
                              className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0">
                                  {getInitials(u.name)}
                                </span>
                                <span className="truncate font-medium text-slate-800">
                                  {u.name}
                                </span>
                              </div>
                              {active && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {assigneeIds.length === 0 ? (
                    <span className="text-[11px] text-slate-400 italic">
                      Исполнители не назначены
                    </span>
                  ) : (
                    assigneeIds.map((uid) => {
                      const u = users.find((x) => x.id === uid);
                      if (!u) return null;
                      return (
                        <span
                          key={uid}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold"
                        >
                          <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center">
                            {getInitials(u.name)}
                          </span>
                          <span>{u.name}</span>
                          <button
                            type="button"
                            onClick={() => handleToggleAssignee(uid)}
                            className="text-blue-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })
                  )}
                </div>
              </div>

              {/* YouGile Stickers */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-purple-600" />
                    <span>Стикеры YouGile</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setStickerMenuOpen(!stickerMenuOpen)}
                    className="text-xs font-semibold text-purple-600 hover:text-purple-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Стикер</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {stickers.length === 0 ? (
                    <span className="text-[11px] text-slate-400 italic">Без стикеров</span>
                  ) : (
                    stickers.map((st, idx) => (
                      <span
                        key={`${st.label}-${idx}`}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-white text-[11px] font-bold shadow-xs"
                        style={{ backgroundColor: st.color }}
                      >
                        <span>{st.label}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveSticker(idx)}
                          className="hover:opacity-75 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>

                {stickerMenuOpen && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_STICKERS.map((ps) => (
                        <button
                          key={ps.label}
                          type="button"
                          onClick={() => handleAddSticker(ps)}
                          className="px-2.5 py-1 rounded-full text-white text-[11px] font-bold hover:opacity-90 cursor-pointer"
                          style={{ backgroundColor: ps.color }}
                        >
                          + {ps.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={customStickerColor}
                        onChange={(e) => setCustomStickerColor(e.target.value)}
                        className="w-8 h-8 rounded cursor-pointer border border-slate-200"
                      />
                      <input
                        type="text"
                        value={customStickerLabel}
                        onChange={(e) => setCustomStickerLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddSticker({
                              label: customStickerLabel,
                              color: customStickerColor,
                            });
                          }
                        }}
                        placeholder="Свой стикер..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-base md:text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleAddSticker({
                            label: customStickerLabel,
                            color: customStickerColor,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        Добавить
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Описание задачи
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Подробное ТЗ, ссылки на макеты, критерии готовности..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs leading-relaxed resize-y"
                />
              </div>

              {/* CRM SYNC CARD (Contact & Deal data pulled from CRM) */}
              <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                    <span>Клиент / Сделка из CRM</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCrmPicker(!showCrmPicker)}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    {showCrmPicker
                      ? "Скрыть выбор"
                      : linkedContact || linkedDeal
                      ? "Изменить привязку"
                      : "+ Привязать из CRM"}
                  </button>
                </div>

                {(linkedContact || linkedDeal) && !showCrmPicker && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {linkedContact && (
                      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{linkedContact.name}</span>
                            </div>
                            {linkedContact.company && (
                              <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate mt-0.5">
                                <Building className="w-3 h-3 shrink-0" />
                                <span className="truncate">{linkedContact.company}</span>
                              </div>
                            )}
                          </div>
                          <Link
                            href={`/contacts?contactId=${linkedContact.id}`}
                            className="text-blue-600 hover:text-blue-800 p-1 shrink-0"
                            title="Открыть карточку контакта"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <a
                            href={`tel:${linkedContact.phone.replace(/\s+/g, "")}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[11px] font-semibold"
                          >
                            <Phone className="w-3 h-3" />
                            <span>{linkedContact.phone}</span>
                          </a>
                          <Link
                            href="/whatsapp"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </Link>
                        </div>

                        {(linkedContact.email || linkedContact.city || linkedContact.status) && (
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500 pt-0.5">
                            {linkedContact.city && (
                              <span className="inline-flex items-center gap-0.5">
                                <MapPin className="w-3 h-3" />
                                {linkedContact.city}
                              </span>
                            )}
                            {linkedContact.status && (
                              <span className="font-semibold text-blue-700">
                                {linkedContact.status}
                              </span>
                            )}
                            {linkedContact.email && (
                              <span className="inline-flex items-center gap-0.5 truncate">
                                <Mail className="w-3 h-3" />
                                {linkedContact.email}
                              </span>
                            )}
                          </div>
                        )}

                        {linkedContact.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {linkedContact.tags.slice(0, 4).map((tg) => (
                              <span
                                key={tg}
                                className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold"
                              >
                                #{tg}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {linkedDeal && (
                      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2 flex flex-col justify-between">
                        <div className="space-y-1">
                          <div className="font-bold text-slate-900 line-clamp-1">
                            {linkedDeal.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-slate-500">{linkedDeal.pipelineName}:</span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 font-semibold text-slate-800">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: linkedDeal.stageColor }}
                              />
                              {linkedDeal.stageName}
                            </span>
                          </div>
                          <div className="text-xs font-black text-emerald-600">
                            {formatCurrency(linkedDeal.totalBudget, linkedDeal.currency as any)}
                          </div>
                        </div>

                        {onOpenDealDrawer ? (
                          <button
                            type="button"
                            onClick={() => onOpenDealDrawer(linkedDeal.id)}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          >
                            <span>Открыть карточку сделки</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <Link
                            href={`/deals?dealId=${linkedDeal.id}`}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                          >
                            <span>Открыть сделку</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {!linkedContact && !linkedDeal && !showCrmPicker && (
                  <p className="text-[11px] text-slate-500 italic">
                    К задаче пока не привязан клиент или сделка из CRM.
                  </p>
                )}

                {showCrmPicker && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-xl p-3 border border-blue-200">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-700">
                        Сделка CRM
                      </label>
                      <input
                        type="text"
                        value={crmDealSearch}
                        onChange={(e) => setCrmDealSearch(e.target.value)}
                        placeholder="Поиск сделки..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-base md:text-xs"
                      />
                      <select
                        value={dealId}
                        onChange={(e) => handleLinkDeal(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-base md:text-xs"
                      >
                        <option value="">Без сделки</option>
                        {filteredDeals.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.title} ({d.contactName})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-700">
                        Контакт CRM
                      </label>
                      <input
                        type="text"
                        value={crmContactSearch}
                        onChange={(e) => setCrmContactSearch(e.target.value)}
                        placeholder="Поиск контакта..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-base md:text-xs"
                      />
                      <select
                        value={contactId}
                        onChange={(e) => handleLinkContact(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-base md:text-xs"
                      >
                        <option value="">Без контакта</option>
                        {filteredContacts.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.phone})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Subtasks & Checklists (YouGile style) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <ListChecks className="w-4 h-4 text-emerald-600" />
                    <span>
                      Подзадачи ({completedSubtasksCount}/{subtasks.length})
                    </span>
                  </span>
                  {subtasks.length > 0 && (
                    <span className="text-[11px] font-bold text-emerald-700">
                      {subtaskProgress}%
                    </span>
                  )}
                </div>

                {subtasks.length > 0 && (
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                      style={{ width: `${subtaskProgress}%` }}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  {subtasks.map((sub) => (
                    <div
                      key={sub.id}
                      className="group flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSubtask(sub)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        {sub.isCompleted ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span
                          className={`truncate font-medium ${
                            sub.isCompleted
                              ? "line-through text-slate-400"
                              : "text-slate-800"
                          }`}
                        >
                          {sub.title}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {sub.assignedTo && (
                          <span
                            title={`Исполнитель: ${sub.assignedTo.name}`}
                            className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-[9px] font-bold flex items-center justify-center"
                          >
                            {getInitials(sub.assignedTo.name)}
                          </span>
                        )}
                        {sub.dueDate && (
                          <span className="text-[10px] text-slate-500 font-mono">
                            {new Date(sub.dueDate).toLocaleDateString("ru-RU", {
                              day: "2-digit",
                              month: "short",
                            })}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleConvertSubtask(sub)}
                          title="Вынести в отдельную задачу на доске (YouGile)"
                          className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSubtask(sub.id)}
                          title="Удалить подзадачу"
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add Subtask Form */}
                <form
                  onSubmit={handleAddSubtask}
                  className="p-2.5 rounded-xl border border-dashed border-slate-300 bg-white space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      placeholder="+ Добавить подзадачу..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                    />
                    <button
                      type="submit"
                      disabled={subtaskBusy || !newSubtaskTitle.trim()}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      Добавить
                    </button>
                  </div>
                  {newSubtaskTitle.trim() && (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={newSubtaskAssigneeId}
                        onChange={(e) => setNewSubtaskAssigneeId(e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-base md:text-[11px] bg-slate-50"
                      >
                        <option value="">Без ответственного</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={newSubtaskDueDate}
                        onChange={(e) => setNewSubtaskDueDate(e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-base md:text-[11px] bg-slate-50"
                      />
                    </div>
                  )}
                </form>
              </div>
            </div>

            {/* Bottom Save Bar */}
            {hasUnsaved && (
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0 tg-safe-bottom">
                <span className="text-[11px] text-amber-700 font-semibold">
                  Есть несохранённые изменения
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{saving ? "Сохранение..." : "Сохранить"}</span>
                </button>
              </div>
            )}
          </div>

          {/* RIGHT: YouGile Task Chat */}
          <div
            className={`col-span-12 md:col-span-5 bg-slate-50/70 flex flex-col min-h-0 overflow-hidden ${
              mobileTab === "chat" ? "flex" : "hidden md:flex"
            }`}
          >
            <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-blue-600" />
                <span>Чат задачи</span>
              </div>
              <span className="text-[11px] text-slate-400">
                {comments.filter((c) => !c.isSystem).length} сообщ.
              </span>
            </div>

            {/* Chat Feed */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {comments.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-400">
                  Обсудите задачу с командой здесь — коллеги получат уведомление.
                </div>
              ) : (
                comments.map((cm) => {
                  const isMine = cm.authorId === currentUserId;
                  const timeStr = new Date(cm.createdAt).toLocaleString("ru-RU", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  });

                  if (cm.isSystem) {
                    return (
                      <div key={cm.id} className="flex justify-center">
                        <span className="px-3 py-1 rounded-full bg-slate-200/70 text-slate-600 text-[10px] font-medium text-center max-w-[90%]">
                          {cm.author.name}: {cm.content} · {timeStr}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={cm.id}
                      className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1 text-[10px] text-slate-500 px-1">
                        <span className="font-bold text-slate-700">{cm.author.name}</span>
                        <span>{timeStr}</span>
                      </div>
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                          isMine
                            ? "bg-blue-600 text-white rounded-tr-sm"
                            : "bg-white text-slate-800 border border-slate-200 rounded-tl-sm"
                        }`}
                      >
                        {cm.content}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Chat Composer */}
            <form
              onSubmit={handleSendComment}
              className="p-3 bg-white border-t border-slate-200 flex items-end gap-2 shrink-0 tg-safe-bottom"
            >
              <textarea
                rows={2}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    handleSendComment(e);
                  }
                }}
                placeholder="Написать в чат задачи... (Ctrl+Enter)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs resize-none"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentText.trim()}
                className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
                title="Отправить сообщение"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
