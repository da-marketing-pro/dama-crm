"use client";

import { useState, useMemo } from "react";
import { ProjectTaskPriority } from "@prisma/client";
import {
  isTaskDueToday,
  isTaskOverdue,
  PRIORITY_META,
  ProjectItem,
  ProjectTaskItem,
} from "../types";
import { toggleProjectTaskCompletedAction } from "../actions";
import {
  CheckCircle2,
  Circle,
  Clock,
  AlertTriangle,
  Calendar,
  Briefcase,
  User,
  ListChecks,
  MessageCircle,
  Search,
  ChevronDown,
  ChevronRight,
} from "lucide-react";

interface FlatProjectTask {
  task: ProjectTaskItem;
  project: ProjectItem;
  columnName: string;
  columnColor: string;
}

interface MyTasksSectionProps {
  projects: ProjectItem[];
  currentUserId: string;
  onOpenTask: (task: ProjectTaskItem) => void;
  onRefresh: () => void;
}

export function MyTasksSection({
  projects,
  currentUserId,
  onOpenTask,
  onRefresh,
}: MyTasksSectionProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    done: true,
  });

  const myTasks = useMemo<FlatProjectTask[]>(() => {
    const out: FlatProjectTask[] = [];
    const q = searchQuery.trim().toLowerCase();

    for (const proj of projects) {
      if (proj.status === "ARCHIVED") continue;
      if (projectFilter && proj.id !== projectFilter) continue;

      for (const board of proj.boards) {
        for (const col of board.columns) {
          for (const task of col.tasks) {
            if (!task.assignees.some((a) => a.id === currentUserId)) continue;
            if (priorityFilter && task.priority !== priorityFilter) continue;
            if (q) {
              const hay = [
                `#${task.taskNumber}`,
                task.title,
                proj.name,
                task.contact?.name || "",
                task.deal?.title || "",
              ]
                .join(" ")
                .toLowerCase();
              if (!hay.includes(q)) continue;
            }
            out.push({
              task,
              project: proj,
              columnName: col.name,
              columnColor: col.color,
            });
          }
        }
      }
    }
    return out;
  }, [projects, currentUserId, searchQuery, projectFilter, priorityFilter]);

  const buckets = useMemo(() => {
    const overdue: FlatProjectTask[] = [];
    const today: FlatProjectTask[] = [];
    const thisWeek: FlatProjectTask[] = [];
    const laterOrNone: FlatProjectTask[] = [];
    const done: FlatProjectTask[] = [];

    const endOfWeek = new Date();
    endOfWeek.setDate(endOfWeek.getDate() + 7);
    endOfWeek.setHours(23, 59, 59, 999);

    for (const entry of myTasks) {
      const t = entry.task;
      if (t.isCompleted) {
        done.push(entry);
      } else if (isTaskDueToday(t)) {
        today.push(entry);
      } else if (isTaskOverdue(t)) {
        overdue.push(entry);
      } else if (t.dueDate && new Date(t.dueDate).getTime() <= endOfWeek.getTime()) {
        thisWeek.push(entry);
      } else {
        laterOrNone.push(entry);
      }
    }

    const byDue = (a: FlatProjectTask, b: FlatProjectTask) => {
      const ta = a.task.dueDate ? new Date(a.task.dueDate).getTime() : Infinity;
      const tb = b.task.dueDate ? new Date(b.task.dueDate).getTime() : Infinity;
      return ta - tb;
    };

    overdue.sort(byDue);
    today.sort(byDue);
    thisWeek.sort(byDue);
    laterOrNone.sort(byDue);

    return [
      {
        key: "overdue",
        title: "Просрочено",
        items: overdue,
        headerClass: "text-rose-700 bg-rose-50 border-rose-200",
        icon: AlertTriangle,
      },
      {
        key: "today",
        title: "Сегодня",
        items: today,
        headerClass: "text-emerald-700 bg-emerald-50 border-emerald-200",
        icon: Clock,
      },
      {
        key: "week",
        title: "На ближайшие 7 дней",
        items: thisWeek,
        headerClass: "text-blue-700 bg-blue-50 border-blue-200",
        icon: Calendar,
      },
      {
        key: "later",
        title: "Позже / Без срока",
        items: laterOrNone,
        headerClass: "text-slate-700 bg-slate-50 border-slate-200",
        icon: Calendar,
      },
      {
        key: "done",
        title: "Выполненные",
        items: done,
        headerClass: "text-slate-500 bg-slate-100 border-slate-200",
        icon: CheckCircle2,
      },
    ];
  }, [myTasks]);

  const handleToggleComplete = async (e: React.MouseEvent, task: ProjectTaskItem) => {
    e.stopPropagation();
    await toggleProjectTaskCompletedAction(task.id, !task.isCompleted);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по моим задачам..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
          />
        </div>

        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-base md:text-xs font-medium text-slate-700"
        >
          <option value="">Все проекты</option>
          {projects
            .filter((p) => p.status === "ACTIVE")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-base md:text-xs font-medium text-slate-700"
        >
          <option value="">Любой приоритет</option>
          {(Object.keys(PRIORITY_META) as ProjectTaskPriority[]).map((p) => (
            <option key={p} value={p}>
              {PRIORITY_META[p].label}
            </option>
          ))}
        </select>

        <span className="text-xs text-slate-500 ml-auto font-medium">
          Всего задач: <strong className="text-slate-900">{myTasks.length}</strong>
        </span>
      </div>

      {/* Buckets */}
      <div className="space-y-3">
        {buckets.map((bucket) => {
          const Icon = bucket.icon;
          const isCollapsed = Boolean(collapsedGroups[bucket.key]);

          return (
            <div
              key={bucket.key}
              className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
            >
              <button
                type="button"
                onClick={() =>
                  setCollapsedGroups((prev) => ({
                    ...prev,
                    [bucket.key]: !prev[bucket.key],
                  }))
                }
                className={`w-full px-4 py-3 flex items-center justify-between gap-2 border-b cursor-pointer ${bucket.headerClass}`}
              >
                <div className="flex items-center gap-2 text-xs font-bold">
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                  <Icon className="w-4 h-4" />
                  <span>{bucket.title}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-white/80 text-[11px] font-black">
                  {bucket.items.length}
                </span>
              </button>

              {!isCollapsed && (
                <div className="divide-y divide-slate-100">
                  {bucket.items.length === 0 ? (
                    <div className="py-6 px-4 text-center text-xs text-slate-400">
                      Нет задач в этой группе
                    </div>
                  ) : (
                    bucket.items.map(({ task, project, columnName, columnColor }) => {
                      const pMeta = PRIORITY_META[task.priority];
                      const doneSub = task.subtasks.filter((s) => s.isCompleted).length;
                      const userComments = task.comments.filter((c) => !c.isSystem).length;

                      return (
                        <div
                          key={task.id}
                          onClick={() => onOpenTask(task)}
                          className="px-4 py-3 hover:bg-blue-50/40 cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={(e) => handleToggleComplete(e, task)}
                              className="mt-0.5 text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0"
                            >
                              {task.isCompleted ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              ) : (
                                <Circle className="w-4 h-4" />
                              )}
                            </button>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[10px] font-bold text-slate-400">
                                  #{task.taskNumber}
                                </span>
                                <span
                                  className={`font-bold ${
                                    task.isCompleted
                                      ? "line-through text-slate-400"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {task.title}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                  <span
                                    className="w-2 h-2 rounded-sm"
                                    style={{ backgroundColor: project.color }}
                                  />
                                  {project.name}
                                </span>

                                <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded-full bg-slate-100 text-[10px] font-semibold">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: columnColor }}
                                  />
                                  {columnName}
                                </span>

                                {(task.deal || task.contact) && (
                                  <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                    {task.deal ? (
                                      <>
                                        <Briefcase className="w-3 h-3" />
                                        {task.deal.title}
                                      </>
                                    ) : (
                                      <>
                                        <User className="w-3 h-3 text-emerald-600" />
                                        {task.contact?.name}
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-bold ${pMeta.bg} ${pMeta.color} ${pMeta.border}`}
                            >
                              {pMeta.label}
                            </span>

                            {task.subtasks.length > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 font-semibold">
                                <ListChecks className="w-3.5 h-3.5" />
                                {doneSub}/{task.subtasks.length}
                              </span>
                            )}

                            {userComments > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-500">
                                <MessageCircle className="w-3.5 h-3.5" />
                                {userComments}
                              </span>
                            )}

                            {task.dueDate && (
                              <span className="text-[11px] font-mono text-slate-600">
                                {new Date(task.dueDate).toLocaleDateString("ru-RU", {
                                  day: "2-digit",
                                  month: "short",
                                })}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
