"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  isTaskOverdue,
  ProjectBoardItem,
  ProjectCrmContactRef,
  ProjectCrmDealRef,
  ProjectItem,
  ProjectsTab,
  ProjectTaskItem,
  ProjectUserRef,
} from "../types";
import { ProjectBoardView } from "./ProjectBoardView";
import { MyTasksSection } from "./MyTasksSection";
import { TeamProgressSection } from "./TeamProgressSection";
import { ProjectsTimelineSection } from "./ProjectsTimelineSection";
import { ProjectsReportsSection } from "./ProjectsReportsSection";
import { CreateProjectModal } from "./CreateProjectModal";
import { ProjectTaskDrawer } from "./ProjectTaskDrawer";
import { DealDrawer } from "@/modules/deals/components/DealDrawer";
import { getDealDrawerDataAction } from "@/modules/deals/actions";
import {
  DealCustomFieldDef,
  DealItem,
  PipelineWithStages,
} from "@/modules/deals/types";
import {
  FolderKanban,
  CheckSquare,
  Users,
  Calendar,
  BarChart3,
  Plus,
} from "lucide-react";

interface ProjectsWorkspaceProps {
  projects: ProjectItem[];
  users: ProjectUserRef[];
  currentUserId: string;
  isAdmin: boolean;
  crmContacts: ProjectCrmContactRef[];
  crmDeals: ProjectCrmDealRef[];
  initialTab?: string;
  initialTaskId?: string;
  initialProjectId?: string;
}

const VALID_TABS: ProjectsTab[] = ["boards", "my-tasks", "team", "timeline", "reports"];

export function ProjectsWorkspace({
  projects,
  users,
  currentUserId,
  isAdmin,
  crmContacts,
  crmDeals,
  initialTab,
  initialTaskId,
  initialProjectId,
}: ProjectsWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const resolvedInitTab: ProjectsTab = VALID_TABS.includes(initialTab as ProjectsTab)
    ? (initialTab as ProjectsTab)
    : "boards";

  const [activeTab, setActiveTab] = useState<ProjectsTab>(resolvedInitTab);

  const [activeProjectId, setActiveProjectId] = useState<string | null>(
    () =>
      initialProjectId ||
      projects.find((p) => p.status === "ACTIVE")?.id ||
      projects[0]?.id ||
      null
  );

  const [activeBoardId, setActiveBoardId] = useState<string | null>(() => {
    const p =
      projects.find((x) => x.id === (initialProjectId || projects[0]?.id)) ||
      projects[0];
    return p?.boards[0]?.id || null;
  });

  // Modals / Drawers
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
    initialTaskId || null
  );

  // Inline CRM DealDrawer (keeps user on /projects)
  const [activeDealDrawer, setActiveDealDrawer] = useState<{
    deal: DealItem;
    pipelines: PipelineWithStages[];
    sourceOptions: string[];
    initialFieldDefinitions: DealCustomFieldDef[];
  } | null>(null);

  // Keep activeProjectId valid if project was deleted
  useEffect(() => {
    if (!activeProjectId && projects.length > 0) {
      const first = projects.find((p) => p.status === "ACTIVE") || projects[0];
      setActiveProjectId(first.id);
      setActiveBoardId(first.boards[0]?.id || null);
      return;
    }
    if (activeProjectId && !projects.some((p) => p.id === activeProjectId)) {
      const next = projects.find((p) => p.status === "ACTIVE") || projects[0] || null;
      setActiveProjectId(next?.id || null);
      setActiveBoardId(next?.boards[0]?.id || null);
    }
  }, [projects, activeProjectId]);

  // Sync deep-link ?taskId=
  useEffect(() => {
    const paramTask = searchParams?.get("taskId");
    if (paramTask) setSelectedTaskId(paramTask);
  }, [searchParams]);

  // Switch tab & persist in URL
  const handleSelectTab = (tab: ProjectsTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (tab === "boards") url.searchParams.delete("tab");
      else url.searchParams.set("tab", tab);
      window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
    }
  };

  const handleSelectProject = (projId: string) => {
    setActiveProjectId(projId);
    const proj = projects.find((p) => p.id === projId);
    setActiveBoardId(proj?.boards[0]?.id || null);
    setActiveTab("boards");
  };

  // Resolve selected task along with its project & board
  const selectedContext = useMemo<{
    task: ProjectTaskItem | null;
    project: ProjectItem | null;
    board: ProjectBoardItem | null;
  }>(() => {
    if (!selectedTaskId) return { task: null, project: null, board: null };
    for (const p of projects) {
      for (const b of p.boards) {
        for (const c of b.columns) {
          const found = c.tasks.find((t) => t.id === selectedTaskId);
          if (found) return { task: found, project: p, board: b };
        }
      }
    }
    return { task: null, project: null, board: null };
  }, [projects, selectedTaskId]);

  // Counts for sub-nav badges
  const { myActiveCount, overdueCount } = useMemo(() => {
    let myActive = 0;
    let overdue = 0;
    for (const p of projects) {
      if (p.status === "ARCHIVED") continue;
      for (const b of p.boards) {
        for (const c of b.columns) {
          for (const t of c.tasks) {
            if (!t.isCompleted) {
              if (t.assignees.some((a) => a.id === currentUserId)) myActive++;
              if (isTaskOverdue(t)) overdue++;
            }
          }
        }
      }
    }
    return { myActiveCount: myActive, overdueCount: overdue };
  }, [projects, currentUserId]);

  const openDealInDrawer = async (dealId: string) => {
    const res = await getDealDrawerDataAction(dealId);
    if (res.success && res.deal && res.pipelines) {
      setActiveDealDrawer({
        deal: res.deal,
        pipelines: res.pipelines,
        sourceOptions: res.sourceOptions || [],
        initialFieldDefinitions: res.initialFieldDefinitions || [],
      });
    } else if (res.error) {
      alert(res.error);
    }
  };

  const refreshDealDrawer = async () => {
    router.refresh();
    if (!activeDealDrawer?.deal?.id) return;
    const res = await getDealDrawerDataAction(activeDealDrawer.deal.id);
    if (res.success && res.deal && res.pipelines) {
      setActiveDealDrawer({
        deal: res.deal,
        pipelines: res.pipelines,
        sourceOptions: res.sourceOptions || [],
        initialFieldDefinitions: res.initialFieldDefinitions || [],
      });
    }
  };

  const tabs: Array<{
    id: ProjectsTab;
    label: string;
    icon: any;
    badge?: number;
    badgeTone?: "blue" | "rose";
  }> = [
    { id: "boards", label: "Проекты и доски", icon: FolderKanban },
    {
      id: "my-tasks",
      label: "Мои задачи",
      icon: CheckSquare,
      badge: myActiveCount > 0 ? myActiveCount : undefined,
      badgeTone: "blue",
    },
    { id: "team", label: "Команда и сводка", icon: Users },
    {
      id: "timeline",
      label: "Календарь и сроки",
      icon: Calendar,
      badge: overdueCount > 0 ? overdueCount : undefined,
      badgeTone: "rose",
    },
    { id: "reports", label: "Отчёты и прогресс", icon: BarChart3 },
  ];

  return (
    <div className="space-y-4">
      {/* Page Header + Sub-Navigation Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <FolderKanban className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight">
                Проекты
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500">
                Командный таск-трекер: доски, подзадачи, чаты задач и привязка к клиентам CRM
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setIsProjectModalOpen(true);
            }}
            className="min-h-[42px] md:min-h-0 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm shadow-blue-600/20 flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Новый проект</span>
          </button>
        </div>

        {/* Sub-sections Navigation */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 border-t border-slate-100 pt-2.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`min-h-[38px] md:min-h-0 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer shrink-0 border ${
                  active
                    ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                    : "bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border-slate-200/80"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? "text-blue-400" : "text-slate-400"}`} />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      tab.badgeTone === "rose"
                        ? active
                          ? "bg-rose-500 text-white"
                          : "bg-rose-100 text-rose-700"
                        : active
                        ? "bg-blue-500 text-white"
                        : "bg-blue-100 text-blue-700"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Sub-Section Content */}
      {activeTab === "boards" && (
        <ProjectBoardView
          projects={projects}
          activeProjectId={activeProjectId}
          activeBoardId={activeBoardId}
          onSelectProject={handleSelectProject}
          onSelectBoard={(bId) => setActiveBoardId(bId)}
          onOpenCreateProject={() => {
            setEditingProject(null);
            setIsProjectModalOpen(true);
          }}
          onOpenEditProject={(proj) => {
            setEditingProject(proj);
            setIsProjectModalOpen(true);
          }}
          onOpenTask={(task) => setSelectedTaskId(task.id)}
          onOpenDealDrawer={openDealInDrawer}
          users={users}
          currentUserId={currentUserId}
          isAdmin={isAdmin}
          onRefresh={() => router.refresh()}
        />
      )}

      {activeTab === "my-tasks" && (
        <MyTasksSection
          projects={projects}
          currentUserId={currentUserId}
          onOpenTask={(task) => setSelectedTaskId(task.id)}
          onRefresh={() => router.refresh()}
        />
      )}

      {activeTab === "team" && (
        <TeamProgressSection
          projects={projects}
          users={users}
          onOpenTask={(task) => setSelectedTaskId(task.id)}
        />
      )}

      {activeTab === "timeline" && (
        <ProjectsTimelineSection
          projects={projects}
          onOpenTask={(task) => setSelectedTaskId(task.id)}
        />
      )}

      {activeTab === "reports" && (
        <ProjectsReportsSection
          projects={projects}
          users={users}
          onSelectProject={handleSelectProject}
        />
      )}

      {/* Create / Edit Project Modal */}
      <CreateProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => {
          setIsProjectModalOpen(false);
          setEditingProject(null);
        }}
        editingProject={editingProject}
        crmContacts={crmContacts}
        crmDeals={crmDeals}
        onSaved={(projectId, boardId) => {
          if (projectId) {
            setActiveProjectId(projectId);
            if (boardId) setActiveBoardId(boardId);
            setActiveTab("boards");
          }
          router.refresh();
        }}
      />

      {/* YouGile-style Task Drawer */}
      <ProjectTaskDrawer
        task={selectedContext.task}
        project={selectedContext.project}
        board={selectedContext.board}
        isOpen={Boolean(selectedContext.task)}
        onClose={() => {
          setSelectedTaskId(null);
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            if (url.searchParams.has("taskId")) {
              url.searchParams.delete("taskId");
              window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
            }
          }
        }}
        users={users}
        currentUserId={currentUserId}
        crmContacts={crmContacts}
        crmDeals={crmDeals}
        onUpdated={() => router.refresh()}
        onDeleted={() => {
          setSelectedTaskId(null);
          router.refresh();
        }}
        onOpenDealDrawer={openDealInDrawer}
      />

      {/* Inline CRM DealDrawer (triggered from linked deal inside Projects) */}
      {activeDealDrawer && (
        <DealDrawer
          key={activeDealDrawer.deal.id}
          deal={activeDealDrawer.deal}
          isOpen={!!activeDealDrawer}
          onClose={() => {
            setActiveDealDrawer(null);
            router.refresh();
          }}
          isAdmin={isAdmin}
          currentUserId={currentUserId}
          users={users.map((u) => ({ id: u.id, name: u.name }))}
          pipelines={activeDealDrawer.pipelines}
          sourceOptions={activeDealDrawer.sourceOptions}
          initialFieldDefinitions={activeDealDrawer.initialFieldDefinitions}
          onDealDeleted={() => {
            setActiveDealDrawer(null);
            router.refresh();
          }}
          onDealUpdated={refreshDealDrawer}
        />
      )}
    </div>
  );
}
