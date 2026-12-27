"use client";

import { useState, useMemo } from "react";
import {
  formatMinutesShort,
  getInitials,
  isTaskOverdue,
  PRIORITY_META,
  ProjectItem,
  ProjectTaskItem,
  ProjectUserRef,
} from "../types";
import {
  Users,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Timer,
  ChevronRight,
} from "lucide-react";

interface TeamProgressSectionProps {
  projects: ProjectItem[];
  users: ProjectUserRef[];
  onOpenTask: (task: ProjectTaskItem) => void;
}

interface MemberRow {
  user: ProjectUserRef;
  active: number;
  overdue: number;
  completed: number;
  spentMinutes: number;
  tasks: Array<{
    task: ProjectTaskItem;
    project: ProjectItem;
    columnName: string;
    columnColor: string;
  }>;
}

export function TeamProgressSection({
  projects,
  users,
  onOpenTask,
}: TeamProgressSectionProps) {
  const [selectedUserId, setSelectedUserId] = useState<string>(users[0]?.id || "");

  const memberStats = useMemo<MemberRow[]>(() => {
    const map = new Map<string, MemberRow>();
    for (const u of users) {
      map.set(u.id, {
        user: u,
        active: 0,
        overdue: 0,
        completed: 0,
        spentMinutes: 0,
        tasks: [],
      });
    }

    for (const proj of projects) {
      if (proj.status === "ARCHIVED") continue;
      for (const board of proj.boards) {
        for (const col of board.columns) {
          for (const task of col.tasks) {
            for (const a of task.assignees) {
              const row = map.get(a.id);
              if (!row) continue;
              row.tasks.push({
                task,
                project: proj,
                columnName: col.name,
                columnColor: col.color,
              });
              row.spentMinutes += task.spentMinutes || 0;
              if (task.isCompleted) {
                row.completed++;
              } else {
                row.active++;
                if (isTaskOverdue(task)) row.overdue++;
              }
            }
          }
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.active + b.overdue - (a.active + a.overdue)
    );
  }, [projects, users]);

  const selectedMember =
    memberStats.find((m) => m.user.id === selectedUserId) || memberStats[0] || null;

  return (
    <div className="space-y-5">
      {/* Team Workload Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {memberStats.map((m) => {
          const total = m.active + m.completed;
          const pct = total > 0 ? Math.round((m.completed / total) * 100) : 0;
          const isSelected = selectedMember?.user.id === m.user.id;

          return (
            <button
              key={m.user.id}
              type="button"
              onClick={() => setSelectedUserId(m.user.id)}
              className={`text-left bg-white rounded-2xl border p-4 space-y-3 transition-all cursor-pointer ${
                isSelected
                  ? "border-blue-500 ring-2 ring-blue-500/20 shadow-md"
                  : "border-slate-200 hover:border-blue-300 shadow-xs"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {getInitials(m.user.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {m.user.name}
                    </div>
                    <div className="text-[10px] text-slate-400 uppercase font-semibold">
                      {m.user.role === "ADMIN" ? "Администратор" : "Сотрудник"}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-black text-blue-600">{pct}%</span>
              </div>

              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                <div className="bg-blue-50 rounded-lg py-1.5 px-1">
                  <div className="font-black text-blue-700 text-xs">{m.active}</div>
                  <div className="text-slate-500">В работе</div>
                </div>
                <div className="bg-rose-50 rounded-lg py-1.5 px-1">
                  <div className="font-black text-rose-700 text-xs">{m.overdue}</div>
                  <div className="text-slate-500">Просроч.</div>
                </div>
                <div className="bg-emerald-50 rounded-lg py-1.5 px-1">
                  <div className="font-black text-emerald-700 text-xs">{m.completed}</div>
                  <div className="text-slate-500">Готово</div>
                </div>
                <div className="bg-slate-100 rounded-lg py-1.5 px-1">
                  <div className="font-black text-slate-700 text-xs">
                    {formatMinutesShort(m.spentMinutes)}
                  </div>
                  <div className="text-slate-500">Время</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Employee Tasks */}
      {selectedMember && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Users className="w-4 h-4 text-blue-600" />
              <span>Задачи сотрудника: {selectedMember.user.name}</span>
            </div>
            <span className="text-xs text-slate-500">
              Всего: <strong className="text-slate-900">{selectedMember.tasks.length}</strong>
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {selectedMember.tasks.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                На этого сотрудника пока не назначено задач в активных проектах.
              </div>
            ) : (
              selectedMember.tasks
                .sort((a, b) => Number(a.task.isCompleted) - Number(b.task.isCompleted))
                .map(({ task, project, columnName, columnColor }) => {
                  const overdue = isTaskOverdue(task);
                  const pMeta = PRIORITY_META[task.priority];

                  return (
                    <div
                      key={task.id}
                      onClick={() => onOpenTask(task)}
                      className="px-5 py-3 hover:bg-blue-50/40 cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {task.isCompleted ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : overdue ? (
                            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                          ) : (
                            <Clock className="w-4 h-4 text-blue-500 shrink-0" />
                          )}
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
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pl-6">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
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
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold ${pMeta.bg} ${pMeta.color} ${pMeta.border}`}
                        >
                          {pMeta.label}
                        </span>
                        {task.spentMinutes > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 font-semibold">
                            <Timer className="w-3 h-3" />
                            {formatMinutesShort(task.spentMinutes)}
                          </span>
                        )}
                        {task.dueDate && (
                          <span
                            className={`text-[11px] font-mono ${
                              overdue ? "text-rose-600 font-bold" : "text-slate-500"
                            }`}
                          >
                            {new Date(task.dueDate).toLocaleDateString("ru-RU", {
                              day: "2-digit",
                              month: "short",
                            })}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-slate-300" />
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
