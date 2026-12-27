"use client";

import { useState, useMemo } from "react";
import { isTaskOverdue, ProjectItem, ProjectTaskItem } from "../types";
import { ChevronLeft, ChevronRight, Calendar, Clock } from "lucide-react";

interface ProjectsTimelineSectionProps {
  projects: ProjectItem[];
  onOpenTask: (task: ProjectTaskItem) => void;
}

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

export function ProjectsTimelineSection({
  projects,
  onOpenTask,
}: ProjectsTimelineSectionProps) {
  const [cursorDate, setCursorDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });

  const allActiveTasks = useMemo(() => {
    const out: Array<{ task: ProjectTaskItem; project: ProjectItem }> = [];
    for (const proj of projects) {
      if (proj.status === "ARCHIVED") continue;
      for (const b of proj.boards) {
        for (const c of b.columns) {
          for (const t of c.tasks) {
            out.push({ task: t, project: proj });
          }
        }
      }
    }
    return out;
  }, [projects]);

  const { cells, monthLabel } = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = (firstDay.getDay() + 6) % 7; // Mon=0..Sun=6
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const list: Array<{ date: Date | null; key: string }> = [];
    for (let i = 0; i < startWeekday; i++) {
      list.push({ date: null, key: `empty-start-${i}` });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ date: new Date(year, month, d), key: `${year}-${month}-${d}` });
    }
    while (list.length % 7 !== 0) {
      list.push({ date: null, key: `empty-end-${list.length}` });
    }

    const label = cursorDate.toLocaleDateString("ru-RU", {
      month: "long",
      year: "numeric",
    });

    return { cells: list, monthLabel: label.charAt(0).toUpperCase() + label.slice(1) };
  }, [cursorDate]);

  const tasksByDayKey = useMemo(() => {
    const map = new Map<string, Array<{ task: ProjectTaskItem; project: ProjectItem }>>();
    for (const entry of allActiveTasks) {
      if (!entry.task.dueDate) continue;
      const d = new Date(entry.task.dueDate);
      const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const list = map.get(k) || [];
      list.push(entry);
      map.set(k, list);
    }
    return map;
  }, [allActiveTasks]);

  const unscheduledTasks = useMemo(
    () => allActiveTasks.filter((e) => !e.task.dueDate && !e.task.isCompleted),
    [allActiveTasks]
  );

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;

  const shiftMonth = (delta: number) => {
    setCursorDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Calendar Grid */}
      <div className="xl:col-span-9 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">{monthLabel}</h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setCursorDate(new Date(now.getFullYear(), now.getMonth(), 1));
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
            >
              Сегодня
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[680px]">
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="py-2 text-center text-[11px] font-bold uppercase text-slate-500"
                >
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
              {cells.map((cell) => {
                if (!cell.date) {
                  return <div key={cell.key} className="min-h-[96px] bg-slate-50/40" />;
                }
                const dayTasks = tasksByDayKey.get(cell.key) || [];
                const isToday = cell.key === todayKey;

                return (
                  <div
                    key={cell.key}
                    className={`min-h-[96px] p-1.5 space-y-1 ${
                      isToday ? "bg-blue-50/40" : "bg-white"
                    }`}
                  >
                    <div
                      className={`text-[11px] font-bold w-6 h-6 rounded-full flex items-center justify-center ${
                        isToday ? "bg-blue-600 text-white" : "text-slate-600"
                      }`}
                    >
                      {cell.date.getDate()}
                    </div>

                    <div className="space-y-1">
                      {dayTasks.slice(0, 3).map(({ task, project }) => {
                        const overdue = isTaskOverdue(task);
                        return (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() => onOpenTask(task)}
                            className={`w-full text-left px-1.5 py-0.5 rounded text-[10px] font-semibold truncate cursor-pointer border transition-all hover:opacity-90 ${
                              task.isCompleted
                                ? "bg-slate-100 text-slate-400 border-slate-200 line-through"
                                : overdue
                                ? "bg-rose-50 text-rose-800 border-rose-200"
                                : "text-white border-transparent"
                            }`}
                            style={
                              !task.isCompleted && !overdue
                                ? { backgroundColor: project.color }
                                : undefined
                            }
                            title={`${project.name}: #${task.taskNumber} ${task.title}`}
                          >
                            {task.title}
                          </button>
                        );
                      })}
                      {dayTasks.length > 3 && (
                        <div className="text-[9px] font-bold text-slate-400 pl-1">
                          +{dayTasks.length - 3} ещё
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Side Panel: Unscheduled Tasks */}
      <div className="xl:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col max-h-[600px]">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-slate-500" />
            <span>Без срока</span>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
            {unscheduledTasks.length}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {unscheduledTasks.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              У всех активных задач указаны сроки!
            </div>
          ) : (
            unscheduledTasks.map(({ task, project }) => (
              <button
                key={task.id}
                type="button"
                onClick={() => onOpenTask(task)}
                className="w-full text-left p-2.5 rounded-xl border border-slate-200 hover:border-blue-400 bg-slate-50/60 hover:bg-blue-50/40 transition-colors cursor-pointer space-y-1"
              >
                <div className="text-xs font-bold text-slate-900 line-clamp-2">
                  #{task.taskNumber} {task.title}
                </div>
                <div className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
                  <span
                    className="w-2 h-2 rounded-sm"
                    style={{ backgroundColor: project.color }}
                  />
                  <span className="truncate">{project.name}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
