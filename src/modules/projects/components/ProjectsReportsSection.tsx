"use client";

import { useMemo } from "react";
import {
  formatMinutesShort,
  isTaskOverdue,
  ProjectItem,
  ProjectUserRef,
} from "../types";
import { formatCurrency } from "@/lib/utils";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  FolderKanban,
  CheckCircle2,
  AlertTriangle,
  Timer,
  Briefcase,
  User,
} from "lucide-react";

interface ProjectsReportsSectionProps {
  projects: ProjectItem[];
  users: ProjectUserRef[];
  onSelectProject: (projectId: string) => void;
}

export function ProjectsReportsSection({
  projects,
  users,
  onSelectProject,
}: ProjectsReportsSectionProps) {
  const analytics = useMemo(() => {
    const activeProjects = projects.filter((p) => p.status === "ACTIVE");
    let totalTasks = 0;
    let completedTasks = 0;
    let overdueTasks = 0;
    let totalSpentMinutes = 0;

    const projectRows = activeProjects.map((p) => {
      let total = 0;
      let done = 0;
      let overdue = 0;
      let spent = 0;

      for (const b of p.boards) {
        for (const c of b.columns) {
          for (const t of c.tasks) {
            total++;
            spent += t.spentMinutes || 0;
            if (t.isCompleted) done++;
            else if (isTaskOverdue(t)) overdue++;
          }
        }
      }

      totalTasks += total;
      completedTasks += done;
      overdueTasks += overdue;
      totalSpentMinutes += spent;

      return {
        project: p,
        total,
        done,
        active: total - done,
        overdue,
        spent,
        pct: total > 0 ? Math.round((done / total) * 100) : 0,
      };
    });

    const userMap = new Map<
      string,
      { name: string; active: number; completed: number; overdue: number }
    >();
    for (const u of users) {
      userMap.set(u.id, { name: u.name, active: 0, completed: 0, overdue: 0 });
    }
    for (const p of activeProjects) {
      for (const b of p.boards) {
        for (const c of b.columns) {
          for (const t of c.tasks) {
            for (const a of t.assignees) {
              const entry = userMap.get(a.id);
              if (!entry) continue;
              if (t.isCompleted) entry.completed++;
              else if (isTaskOverdue(t)) entry.overdue++;
              else entry.active++;
            }
          }
        }
      }
    }

    const overallPct =
      totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      activeProjectsCount: activeProjects.length,
      totalTasks,
      completedTasks,
      overdueTasks,
      totalSpentMinutes,
      overallPct,
      projectRows,
      teamChartData: Array.from(userMap.values()),
    };
  }, [projects, users]);

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <FolderKanban className="w-4 h-4 text-blue-600" />
            <span>Активные проекты</span>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {analytics.activeProjectsCount}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Выполнено задач</span>
          </div>
          <div className="text-2xl font-black text-emerald-600">
            {analytics.overallPct}%{" "}
            <span className="text-xs font-bold text-slate-400">
              ({analytics.completedTasks}/{analytics.totalTasks})
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-500" />
            <span>Просрочено</span>
          </div>
          <div className="text-2xl font-black text-rose-600">
            {analytics.overdueTasks}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold">
            <Timer className="w-4 h-4 text-purple-600" />
            <span>Учтено времени</span>
          </div>
          <div className="text-2xl font-black text-purple-700">
            {formatMinutesShort(analytics.totalSpentMinutes)}
          </div>
        </div>
      </div>

      {/* Team Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Загрузка и прогресс по сотрудникам
        </h3>
        <div className="w-full h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={analytics.teamChartData}
              margin={{ top: 10, right: 16, left: -16, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#475569" }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              <Bar dataKey="active" name="В работе" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              <Bar dataKey="overdue" name="Просрочено" fill="#EF4444" radius={[4, 4, 0, 0]} />
              <Bar dataKey="completed" name="Выполнено" fill="#10B981" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Per-Project Progress Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Прогресс по проектам ({analytics.projectRows.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
              <tr>
                <th className="py-3 px-4">Проект</th>
                <th className="py-3 px-4">Клиент / Сделка CRM</th>
                <th className="py-3 px-4">Прогресс</th>
                <th className="py-3 px-4">В работе</th>
                <th className="py-3 px-4">Просрочено</th>
                <th className="py-3 px-4">Готово</th>
                <th className="py-3 px-4">Время</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analytics.projectRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Активных проектов пока нет
                  </td>
                </tr>
              ) : (
                analytics.projectRows.map((row) => (
                  <tr
                    key={row.project.id}
                    onClick={() => onSelectProject(row.project.id)}
                    className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 font-bold text-slate-900">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: row.project.color }}
                        />
                        <span>{row.project.name}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      {row.project.deal ? (
                        <div className="space-y-0.5">
                          <div className="inline-flex items-center gap-1 font-semibold text-blue-700">
                            <Briefcase className="w-3 h-3" />
                            <span>{row.project.deal.title}</span>
                          </div>
                          <div className="text-[10px] text-emerald-600 font-bold">
                            {formatCurrency(
                              row.project.deal.totalBudget,
                              row.project.deal.currency as any
                            )}
                          </div>
                        </div>
                      ) : row.project.contact ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <User className="w-3 h-3" />
                          {row.project.contact.name}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 min-w-[140px]">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full"
                            style={{ width: `${row.pct}%` }}
                          />
                        </div>
                        <span className="font-bold text-slate-700 w-9 text-right">
                          {row.pct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-blue-700">{row.active}</td>
                    <td className="py-3.5 px-4 font-bold text-rose-600">{row.overdue}</td>
                    <td className="py-3.5 px-4 font-bold text-emerald-700">{row.done}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">
                      {formatMinutesShort(row.spent)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
