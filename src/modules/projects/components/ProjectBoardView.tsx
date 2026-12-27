"use client";

import { useState, useMemo } from "react";
import { ProjectTaskPriority } from "@prisma/client";
import {
  COLUMN_COLORS,
  formatMinutesShort,
  getInitials,
  isTaskDueToday,
  isTaskOverdue,
  PRIORITY_META,
  ProjectBoardItem,
  ProjectItem,
  ProjectTaskItem,
  ProjectUserRef,
} from "../types";
import {
  createBoardAction,
  createColumnAction,
  createProjectTaskAction,
  deleteBoardAction,
  deleteColumnAction,
  deleteProjectAction,
  moveProjectTaskAction,
  toggleProjectTaskCompletedAction,
  updateColumnAction,
  updateProjectAction,
} from "../actions";
import {
  Plus,
  FolderKanban,
  Archive,
  Settings,
  MoreHorizontal,
  Trash2,
  Edit2,
  KanbanSquare,
  List,
  Search,
  Briefcase,
  User,
  CheckCircle2,
  Circle,
  MessageCircle,
  ListChecks,
  Clock,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Check,
  RotateCcw,
  Timer,
} from "lucide-react";

interface ProjectBoardViewProps {
  projects: ProjectItem[];
  activeProjectId: string | null;
  activeBoardId: string | null;
  onSelectProject: (projectId: string) => void;
  onSelectBoard: (boardId: string) => void;
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: ProjectItem) => void;
  onOpenTask: (task: ProjectTaskItem) => void;
  onOpenDealDrawer: (dealId: string) => void;
  users: ProjectUserRef[];
  currentUserId: string;
  isAdmin: boolean;
  onRefresh: () => void;
}

export function ProjectBoardView({
  projects,
  activeProjectId,
  activeBoardId,
  onSelectProject,
  onSelectBoard,
  onOpenCreateProject,
  onOpenEditProject,
  onOpenTask,
  onOpenDealDrawer,
  users,
  currentUserId,
  isAdmin,
  onRefresh,
}: ProjectBoardViewProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [stickerFilter, setStickerFilter] = useState("");
  const [hideCompleted, setHideCompleted] = useState(false);

  // Quick add board
  const [addingBoard, setAddingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState("");

  // Quick add column
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [newColColor, setNewColColor] = useState(COLUMN_COLORS[1]);
  const [newColIsDone, setNewColIsDone] = useState(false);

  // Column settings menu
  const [openColMenuId, setOpenColMenuId] = useState<string | null>(null);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColName, setEditingColName] = useState("");

  // Quick add task inside column
  const [addingTaskColId, setAddingTaskColId] = useState<string | null>(null);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskBusy, setQuickTaskBusy] = useState(false);

  // Drag & Drop state
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [optimisticMoves, setOptimisticMoves] = useState<Record<string, string>>({});

  // Project menu
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  const visibleProjects = useMemo(
    () =>
      projects.filter((p) =>
        showArchived ? true : p.status === "ACTIVE"
      ),
    [projects, showArchived]
  );

  const activeProject = useMemo(
    () =>
      projects.find((p) => p.id === activeProjectId) ||
      visibleProjects[0] ||
      null,
    [projects, activeProjectId, visibleProjects]
  );

  const activeBoard: ProjectBoardItem | null = useMemo(() => {
    if (!activeProject) return null;
    return (
      activeProject.boards.find((b) => b.id === activeBoardId) ||
      activeProject.boards[0] ||
      null
    );
  }, [activeProject, activeBoardId]);

  // All stickers on active board for filter dropdown
  const boardStickers = useMemo(() => {
    const set = new Set<string>();
    if (!activeBoard) return [];
    for (const col of activeBoard.columns) {
      for (const t of col.tasks) {
        t.stickers.forEach((s) => set.add(s.label));
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ru"));
  }, [activeBoard]);

  // Apply optimistic moves + filters to columns
  const filteredColumns = useMemo(() => {
    if (!activeBoard) return [];

    // Re-bucket tasks with optimistic moves
    const buckets = new Map<string, ProjectTaskItem[]>();
    for (const col of activeBoard.columns) {
      buckets.set(col.id, []);
    }

    for (const col of activeBoard.columns) {
      for (const task of col.tasks) {
        const targetColId = optimisticMoves[task.id] || col.id;
        const targetBucket = buckets.get(targetColId) || buckets.get(col.id);
        if (targetBucket) {
          targetBucket.push({ ...task, columnId: targetColId });
        }
      }
    }

    const q = searchQuery.trim().toLowerCase();

    return activeBoard.columns.map((col) => {
      const list = (buckets.get(col.id) || []).filter((t) => {
        if (hideCompleted && t.isCompleted) return false;
        if (assigneeFilter) {
          if (assigneeFilter === "UNASSIGNED") {
            if (t.assignees.length > 0) return false;
          } else if (!t.assignees.some((a) => a.id === assigneeFilter)) {
            return false;
          }
        }
        if (priorityFilter && t.priority !== priorityFilter) return false;
        if (
          stickerFilter &&
          !t.stickers.some((s) => s.label.toLowerCase() === stickerFilter.toLowerCase())
        ) {
          return false;
        }
        if (q) {
          const hay = [
            `#${t.taskNumber}`,
            t.title,
            t.description || "",
            t.contact?.name || "",
            t.deal?.title || "",
            t.stickers.map((s) => s.label).join(" "),
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return { ...col, tasks: list };
    });
  }, [
    activeBoard,
    optimisticMoves,
    searchQuery,
    assigneeFilter,
    priorityFilter,
    stickerFilter,
    hideCompleted,
  ]);

  const flatFilteredTasks = useMemo(() => {
    const out: Array<{ task: ProjectTaskItem; colName: string; colColor: string }> = [];
    for (const col of filteredColumns) {
      for (const t of col.tasks) {
        out.push({ task: t, colName: col.name, colColor: col.color });
      }
    }
    return out;
  }, [filteredColumns]);

  const hasFilters = Boolean(
    searchQuery.trim() || assigneeFilter || priorityFilter || stickerFilter || hideCompleted
  );

  // Handlers
  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !newBoardName.trim()) return;
    const res = await createBoardAction(activeProject.id, newBoardName.trim());
    if (res.success) {
      setNewBoardName("");
      setAddingBoard(false);
      if (res.boardId) onSelectBoard(res.boardId);
      onRefresh();
    }
  };

  const handleDeleteBoard = async (board: ProjectBoardItem) => {
    if (!confirm(`Удалить доску «${board.name}» и все её колонки/задачи?`)) return;
    const res = await deleteBoardAction(board.id);
    if (!res.success) {
      alert(res.error);
    } else {
      onRefresh();
    }
  };

  const handleCreateColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoard || !newColName.trim()) return;
    const res = await createColumnAction(activeBoard.id, {
      name: newColName.trim(),
      color: newColColor,
      isDoneColumn: newColIsDone,
    });
    if (res.success) {
      setNewColName("");
      setNewColIsDone(false);
      setAddingColumn(false);
      onRefresh();
    }
  };

  const handleSaveColumnRename = async (colId: string) => {
    if (!editingColName.trim()) {
      setEditingColId(null);
      return;
    }
    await updateColumnAction(colId, { name: editingColName.trim() });
    setEditingColId(null);
    onRefresh();
  };

  const handleToggleColumnDone = async (colId: string, nextVal: boolean) => {
    await updateColumnAction(colId, { isDoneColumn: nextVal });
    setOpenColMenuId(null);
    onRefresh();
  };

  const handleDeleteColumn = async (colId: string, colName: string) => {
    if (!confirm(`Удалить колонку «${colName}» вместе с её задачами?`)) return;
    const res = await deleteColumnAction(colId);
    setOpenColMenuId(null);
    if (!res.success) {
      alert(res.error);
    } else {
      onRefresh();
    }
  };

  const handleQuickCreateTask = async (e: React.FormEvent, colId: string) => {
    e.preventDefault();
    if (!activeProject || !activeBoard || !quickTaskTitle.trim() || quickTaskBusy) return;
    setQuickTaskBusy(true);
    const res = await createProjectTaskAction({
      projectId: activeProject.id,
      boardId: activeBoard.id,
      columnId: colId,
      title: quickTaskTitle.trim(),
      assigneeIds: [currentUserId],
    });
    setQuickTaskBusy(false);
    if (res.success) {
      setQuickTaskTitle("");
      setAddingTaskColId(null);
      onRefresh();
    } else if (res.error) {
      alert(res.error);
    }
  };

  const handleDropTask = async (e: React.DragEvent, targetColId: string) => {
    e.preventDefault();
    setDragOverColId(null);
    const taskId = e.dataTransfer.getData("text/plain") || draggedTaskId;
    setDraggedTaskId(null);
    if (!taskId) return;

    setOptimisticMoves((prev) => ({ ...prev, [taskId]: targetColId }));
    const res = await moveProjectTaskAction(taskId, targetColId);
    if (!res.success) {
      setOptimisticMoves((prev) => {
        const copy = { ...prev };
        delete copy[taskId];
        return copy;
      });
      if (res.error) alert(res.error);
    } else {
      onRefresh();
      setTimeout(() => {
        setOptimisticMoves((prev) => {
          const copy = { ...prev };
          delete copy[taskId];
          return copy;
        });
      }, 600);
    }
  };

  const handleQuickToggleTask = async (
    e: React.MouseEvent,
    task: ProjectTaskItem
  ) => {
    e.stopPropagation();
    await toggleProjectTaskCompletedAction(task.id, !task.isCompleted);
    onRefresh();
  };

  const handleArchiveProject = async () => {
    if (!activeProject) return;
    const nextStatus = activeProject.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE";
    await updateProjectAction(activeProject.id, { status: nextStatus });
    setProjectMenuOpen(false);
    onRefresh();
  };

  const handleDeleteProject = async () => {
    if (!activeProject) return;
    if (
      !confirm(
        `Безвозвратно удалить проект «${activeProject.name}» со всеми досками и задачами?`
      )
    ) {
      return;
    }
    const res = await deleteProjectAction(activeProject.id);
    setProjectMenuOpen(false);
    if (!res.success) {
      alert(res.error);
    } else {
      onRefresh();
    }
  };

  const countProjectTasks = (p: ProjectItem) =>
    p.boards.reduce(
      (sum, b) => sum + b.columns.reduce((cs, c) => cs + c.tasks.length, 0),
      0
    );

  // Empty state if zero projects exist
  if (projects.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-10 sm:p-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
          <FolderKanban className="w-8 h-8" />
        </div>
        <div className="max-w-md mx-auto space-y-1.5">
          <h2 className="text-lg font-bold text-slate-900">
            Создайте первый проект
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Организуйте командную работу в стиле YouGile: доски, колонки, стикеры, подзадачи, внутренний чат по каждой задаче и прямая привязка к клиентам и сделкам из CRM.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateProject}
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 inline-flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Создать первый проект</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row gap-4 min-h-[calc(100vh-14rem)]">
      {/* Mobile Project & Board Switcher */}
      <div className="lg:hidden bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5 shadow-xs">
        <div className="flex items-center gap-2">
          <select
            value={activeProject?.id || ""}
            onChange={(e) => onSelectProject(e.target.value)}
            className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-base md:text-xs"
          >
            {visibleProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.status === "ARCHIVED" ? "[Архив] " : ""}
                {p.name} ({countProjectTasks(p)})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onOpenCreateProject}
            className="min-w-[42px] min-h-[42px] rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 cursor-pointer"
            title="Новый проект"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {activeProject && activeProject.boards.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {activeProject.boards.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onSelectBoard(b.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                  activeBoard?.id === b.id
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {b.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Desktop Left Projects & Boards Sidebar */}
      {sidebarOpen && (
        <aside className="hidden lg:flex w-64 shrink-0 bg-white rounded-2xl border border-slate-200 shadow-xs flex-col overflow-hidden self-start sticky top-20 max-h-[calc(100vh-7rem)]">
          <div className="px-3.5 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Проекты ({visibleProjects.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onOpenCreateProject}
                title="Создать проект"
                className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title="Свернуть список проектов"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {visibleProjects.map((proj) => {
              const isSelected = activeProject?.id === proj.id;
              const totalTasks = countProjectTasks(proj);

              return (
                <div key={proj.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => onSelectProject(proj.id)}
                    className={`w-full px-2.5 py-2 rounded-xl text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? "bg-blue-50 text-blue-900 border border-blue-200 font-bold"
                        : "hover:bg-slate-50 text-slate-700 border border-transparent font-medium"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: proj.color }}
                      />
                      <span className="text-xs truncate">{proj.name}</span>
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">
                      {totalTasks}
                    </span>
                  </button>

                  {/* Sub-boards inside active project */}
                  {isSelected && (
                    <div className="pl-5 pr-1 py-1 space-y-0.5">
                      {proj.boards.map((b) => {
                        const isBActive = activeBoard?.id === b.id;
                        return (
                          <div
                            key={b.id}
                            className="group flex items-center justify-between gap-1"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectBoard(b.id)}
                              className={`flex-1 px-2 py-1 rounded-lg text-left text-[11px] truncate cursor-pointer transition-colors ${
                                isBActive
                                  ? "bg-slate-800 text-white font-semibold"
                                  : "text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              {b.name}
                            </button>
                            {proj.boards.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteBoard(b)}
                                title="Удалить доску"
                                className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}

                      {addingBoard ? (
                        <form onSubmit={handleCreateBoard} className="flex items-center gap-1 pt-1">
                          <input
                            type="text"
                            autoFocus
                            value={newBoardName}
                            onChange={(e) => setNewBoardName(e.target.value)}
                            onBlur={() => {
                              if (!newBoardName.trim()) setAddingBoard(false);
                            }}
                            placeholder="Название доски"
                            className="flex-1 min-w-0 px-2 py-1 rounded border border-blue-300 text-[11px] focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="p-1 rounded bg-blue-600 text-white cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAddingBoard(true)}
                          className="w-full px-2 py-1 rounded-lg text-left text-[11px] text-slate-400 hover:text-blue-600 hover:bg-blue-50/50 flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Новая доска</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-2.5 border-t border-slate-100 bg-slate-50/50">
            <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer select-none px-1">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 cursor-pointer"
              />
              <span>Показать архивные</span>
            </label>
          </div>
        </aside>
      )}

      {/* Main Board Area */}
      <div className="flex-1 min-w-0 space-y-3.5">
        {activeProject && activeBoard ? (
          <>
            {/* Active Project Header & Filters Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {!sidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(true)}
                      title="Показать список проектов"
                      className="hidden lg:flex p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                    >
                      <PanelLeftOpen className="w-4 h-4" />
                    </button>
                  )}
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0"
                    style={{ backgroundColor: activeProject.color }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {activeProject.name}
                      </h2>
                      <span className="text-xs text-slate-400 font-medium">
                        / {activeBoard.name}
                      </span>
                      {activeProject.status === "ARCHIVED" && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          Архив
                        </span>
                      )}
                    </div>
                    {activeProject.description && (
                      <p className="text-[11px] text-slate-500 truncate max-w-xl">
                        {activeProject.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Right Controls: CRM badge + View toggle + Project menu */}
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  {activeProject.deal && (
                    <button
                      type="button"
                      onClick={() => onOpenDealDrawer(activeProject.deal!.id)}
                      className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      title="Открыть привязанную сделку CRM"
                    >
                      <Briefcase className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="truncate max-w-[140px]">
                        {activeProject.deal.title}
                      </span>
                    </button>
                  )}

                  {activeProject.contact && !activeProject.deal && (
                    <a
                      href={`/contacts?contactId=${activeProject.contact.id}`}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-semibold flex items-center gap-1.5"
                    >
                      <User className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate max-w-[140px]">
                        {activeProject.contact.name}
                      </span>
                    </a>
                  )}

                  <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setViewMode("kanban")}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        viewMode === "kanban"
                          ? "bg-white text-blue-700 shadow-xs"
                          : "text-slate-500"
                      }`}
                    >
                      <KanbanSquare className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Доска</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        viewMode === "list"
                          ? "bg-white text-blue-700 shadow-xs"
                          : "text-slate-500"
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Список</span>
                    </button>
                  </div>

                  {/* Project settings dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setProjectMenuOpen(!projectMenuOpen)}
                      aria-label="Настройки проекта"
                      className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                    >
                      <Settings className="w-4 h-4" />
                    </button>

                    {projectMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl border border-slate-200 shadow-xl py-1.5 z-30 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setProjectMenuOpen(false);
                            onOpenEditProject(activeProject);
                          }}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 flex items-center gap-2 text-slate-700 cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Настройки проекта</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleArchiveProject}
                          className="w-full px-3.5 py-2 text-left hover:bg-slate-50 flex items-center gap-2 text-slate-700 cursor-pointer"
                        >
                          {activeProject.status === "ACTIVE" ? (
                            <>
                              <Archive className="w-3.5 h-3.5" />
                              <span>В архив</span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Восстановить из архива</span>
                            </>
                          )}
                        </button>
                        {(isAdmin || activeProject.createdById === currentUserId) && (
                          <button
                            type="button"
                            onClick={handleDeleteProject}
                            className="w-full px-3.5 py-2 text-left hover:bg-rose-50 flex items-center gap-2 text-rose-600 border-t border-slate-100 mt-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Удалить проект</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Filters Row */}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                <div className="relative flex-1 min-w-[180px] max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск по задаче, #номеру, клиенту..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-base md:text-xs"
                  />
                </div>

                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-base md:text-xs font-medium text-slate-700"
                >
                  <option value="">Все исполнители</option>
                  <option value="UNASSIGNED">Без исполнителя</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>

                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-base md:text-xs font-medium text-slate-700"
                >
                  <option value="">Любой приоритет</option>
                  {(Object.keys(PRIORITY_META) as ProjectTaskPriority[]).map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>

                {boardStickers.length > 0 && (
                  <select
                    value={stickerFilter}
                    onChange={(e) => setStickerFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-base md:text-xs font-medium text-slate-700"
                  >
                    <option value="">Все стикеры</option>
                    {boardStickers.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none px-1.5">
                  <input
                    type="checkbox"
                    checked={hideCompleted}
                    onChange={(e) => setHideCompleted(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                  <span>Скрыть готовые</span>
                </label>

                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setAssigneeFilter("");
                      setPriorityFilter("");
                      setStickerFilter("");
                      setHideCompleted(false);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Сброс
                  </button>
                )}
              </div>
            </div>

            {/* KANBAN BOARD */}
            {viewMode === "kanban" ? (
              <div className="kanban-scroll-area overflow-x-auto pb-4">
                <div className="flex items-start gap-3.5 min-w-max">
                  {filteredColumns.map((col) => {
                    const isOver = dragOverColId === col.id;
                    return (
                      <div
                        key={col.id}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverColId !== col.id) setDragOverColId(col.id);
                        }}
                        onDragLeave={() => setDragOverColId(null)}
                        onDrop={(e) => handleDropTask(e, col.id)}
                        className={`w-[290px] sm:w-[305px] rounded-2xl border flex flex-col shrink-0 transition-all ${
                          isOver
                            ? "bg-blue-50/70 border-blue-400 ring-2 ring-blue-300/60"
                            : "bg-slate-100/80 border-slate-200/90"
                        }`}
                      >
                        {/* Colored Top Bar */}
                        <div
                          className="h-1.5 rounded-t-2xl w-full shrink-0"
                          style={{ backgroundColor: col.color }}
                        />

                        {/* Column Header */}
                        <div className="px-3 py-2.5 flex items-center justify-between gap-2 relative">
                          {editingColId === col.id ? (
                            <div className="flex items-center gap-1 flex-1">
                              <input
                                type="text"
                                autoFocus
                                value={editingColName}
                                onChange={(e) => setEditingColName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveColumnRename(col.id);
                                  if (e.key === "Escape") setEditingColId(null);
                                }}
                                onBlur={() => handleSaveColumnRename(col.id)}
                                className="flex-1 min-w-0 px-2 py-1 rounded border border-blue-400 bg-white text-xs font-bold focus:outline-none"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onDoubleClick={() => {
                                setEditingColId(col.id);
                                setEditingColName(col.name);
                              }}
                              className="flex items-center gap-2 min-w-0 flex-1 text-left"
                              title="Двойной клик для переименования"
                            >
                              <span className="text-xs font-bold text-slate-800 truncate">
                                {col.name}
                              </span>
                              {col.isDoneColumn && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              )}
                              <span className="px-1.5 py-0.5 rounded-full bg-white text-slate-600 text-[10px] font-bold border border-slate-200/80 shrink-0">
                                {col.tasks.length}
                              </span>
                            </button>
                          )}

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setAddingTaskColId(col.id);
                                setQuickTaskTitle("");
                              }}
                              title="Быстро добавить задачу"
                              className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-white cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenColMenuId(openColMenuId === col.id ? null : col.id)
                              }
                              title="Настройки колонки"
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </div>

                          {openColMenuId === col.id && (
                            <div className="absolute right-2 top-10 w-52 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-30 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenColMenuId(null);
                                  setEditingColId(col.id);
                                  setEditingColName(col.name);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5 text-slate-400" />
                                <span>Переименовать</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleColumnDone(col.id, !col.isDoneColumn)
                                }
                                className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <CheckCircle2
                                  className={`w-3.5 h-3.5 ${
                                    col.isDoneColumn ? "text-emerald-600" : "text-slate-400"
                                  }`}
                                />
                                <span>
                                  {col.isDoneColumn
                                    ? "Снять статус «Готово»"
                                    : "Пометить как «Готово»"}
                                </span>
                              </button>
                              <div className="px-3 py-1.5 flex items-center gap-1.5 flex-wrap border-t border-slate-100 mt-1">
                                {COLUMN_COLORS.map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={async () => {
                                      await updateColumnAction(col.id, { color: hex });
                                      setOpenColMenuId(null);
                                      onRefresh();
                                    }}
                                    className="w-4 h-4 rounded-full cursor-pointer hover:scale-125 transition-transform"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteColumn(col.id, col.name)}
                                className="w-full px-3 py-2 text-left hover:bg-rose-50 text-rose-600 flex items-center gap-2 border-t border-slate-100 mt-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Удалить колонку</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Tasks List */}
                        <div className="px-2.5 pb-2.5 space-y-2 min-h-[60px]">
                          {col.tasks.map((task) => {
                            const pMeta = PRIORITY_META[task.priority];
                            const overdue = isTaskOverdue(task);
                            const dueToday = isTaskDueToday(task);
                            const doneSub = task.subtasks.filter((s) => s.isCompleted).length;
                            const userComments = task.comments.filter((c) => !c.isSystem).length;

                            return (
                              <div
                                key={task.id}
                                draggable
                                onDragStart={(e) => {
                                  setDraggedTaskId(task.id);
                                  e.dataTransfer.setData("text/plain", task.id);
                                }}
                                onClick={() => onOpenTask(task)}
                                className={`group bg-white rounded-xl border p-3 shadow-xs hover:shadow-md hover:border-blue-400 transition-all cursor-pointer space-y-2 select-none ${
                                  task.isCompleted
                                    ? "opacity-70 border-slate-200 bg-slate-50/80"
                                    : overdue
                                    ? "border-slate-200 border-l-4 border-l-rose-500"
                                    : "border-slate-200"
                                }`}
                              >
                                {/* Row 1: Checkbox + #number + Priority */}
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={(e) => handleQuickToggleTask(e, task)}
                                      className="text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0"
                                      title={task.isCompleted ? "Вернуть в работу" : "Выполнить"}
                                    >
                                      {task.isCompleted ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                      ) : (
                                        <Circle className="w-4 h-4" />
                                      )}
                                    </button>
                                    <span className="text-[10px] font-mono font-bold text-slate-400">
                                      #{task.taskNumber}
                                    </span>
                                  </div>

                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${pMeta.bg} ${pMeta.color} ${pMeta.border}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${pMeta.dot}`} />
                                    {pMeta.label}
                                  </span>
                                </div>

                                {/* Stickers */}
                                {task.stickers.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {task.stickers.map((st, idx) => (
                                      <span
                                        key={`${st.label}-${idx}`}
                                        className="px-2 py-0.5 rounded-full text-white text-[10px] font-bold"
                                        style={{ backgroundColor: st.color }}
                                      >
                                        {st.label}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {/* Title */}
                                <div
                                  className={`text-xs font-bold leading-snug ${
                                    task.isCompleted
                                      ? "line-through text-slate-400"
                                      : "text-slate-900 group-hover:text-blue-700"
                                  }`}
                                >
                                  {task.title}
                                </div>

                                {/* Linked CRM badge */}
                                {(task.deal || task.contact) && (
                                  <div className="flex flex-wrap gap-1">
                                    {task.deal ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 text-[10px] font-semibold max-w-full truncate">
                                        <Briefcase className="w-2.5 h-2.5 shrink-0" />
                                        <span className="truncate">{task.deal.title}</span>
                                      </span>
                                    ) : task.contact ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] font-semibold max-w-full truncate">
                                        <User className="w-2.5 h-2.5 shrink-0" />
                                        <span className="truncate">{task.contact.name}</span>
                                      </span>
                                    ) : null}
                                  </div>
                                )}

                                {/* Footer: meta icons + assignees */}
                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                                  <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-500 flex-wrap">
                                    {task.dueDate && (
                                      <span
                                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded ${
                                          task.isCompleted
                                            ? "text-slate-400 bg-slate-100"
                                            : overdue
                                            ? "text-rose-700 bg-rose-50 font-bold"
                                            : dueToday
                                            ? "text-emerald-700 bg-emerald-50 font-bold"
                                            : "text-slate-600 bg-slate-100"
                                        }`}
                                      >
                                        <Clock className="w-2.5 h-2.5" />
                                        {new Date(task.dueDate).toLocaleDateString("ru-RU", {
                                          day: "2-digit",
                                          month: "short",
                                        })}
                                      </span>
                                    )}

                                    {task.subtasks.length > 0 && (
                                      <span
                                        className={`inline-flex items-center gap-0.5 ${
                                          doneSub === task.subtasks.length
                                            ? "text-emerald-600 font-bold"
                                            : ""
                                        }`}
                                      >
                                        <ListChecks className="w-3 h-3" />
                                        {doneSub}/{task.subtasks.length}
                                      </span>
                                    )}

                                    {userComments > 0 && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <MessageCircle className="w-3 h-3" />
                                        {userComments}
                                      </span>
                                    )}

                                    {task.spentMinutes > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-blue-600">
                                        <Timer className="w-3 h-3" />
                                        {formatMinutesShort(task.spentMinutes)}
                                      </span>
                                    )}
                                  </div>

                                  {/* Assignees Avatars */}
                                  {task.assignees.length > 0 && (
                                    <div className="flex items-center -space-x-1.5 shrink-0">
                                      {task.assignees.slice(0, 3).map((a) => (
                                        <span
                                          key={a.id}
                                          title={a.name}
                                          className="w-6 h-6 rounded-full bg-slate-800 text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white"
                                        >
                                          {getInitials(a.name)}
                                        </span>
                                      ))}
                                      {task.assignees.length > 3 && (
                                        <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold flex items-center justify-center ring-2 ring-white">
                                          +{task.assignees.length - 3}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {/* Quick Add Task Form */}
                          {addingTaskColId === col.id ? (
                            <form
                              onSubmit={(e) => handleQuickCreateTask(e, col.id)}
                              className="bg-white rounded-xl border-2 border-blue-400 p-2.5 space-y-2 shadow-sm"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={quickTaskTitle}
                                onChange={(e) => setQuickTaskTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") {
                                    setAddingTaskColId(null);
                                    setQuickTaskTitle("");
                                  }
                                }}
                                placeholder="Название задачи (Enter)..."
                                className="w-full px-2 py-1 text-base md:text-xs focus:outline-none font-medium"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddingTaskColId(null);
                                    setQuickTaskTitle("");
                                  }}
                                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                                >
                                  Отмена
                                </button>
                                <button
                                  type="submit"
                                  disabled={quickTaskBusy || !quickTaskTitle.trim()}
                                  className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                                >
                                  Добавить
                                </button>
                              </div>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setAddingTaskColId(col.id);
                                setQuickTaskTitle("");
                              }}
                              className="w-full py-2 px-2.5 rounded-xl text-slate-500 hover:text-blue-700 hover:bg-white/80 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Добавить задачу</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Add New Column */}
                  <div className="w-[260px] shrink-0">
                    {addingColumn ? (
                      <form
                        onSubmit={handleCreateColumn}
                        className="bg-white rounded-2xl border-2 border-blue-400 p-3 space-y-2.5 shadow-sm"
                      >
                        <input
                          type="text"
                          autoFocus
                          required
                          value={newColName}
                          onChange={(e) => setNewColName(e.target.value)}
                          placeholder="Название колонки..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-base md:text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {COLUMN_COLORS.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setNewColColor(hex)}
                              className={`w-5 h-5 rounded-full cursor-pointer ${
                                newColColor === hex ? "ring-2 ring-offset-1 ring-slate-800" : ""
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newColIsDone}
                            onChange={(e) => setNewColIsDone(e.target.checked)}
                            className="rounded border-slate-300 text-emerald-600 cursor-pointer"
                          />
                          <span>Колонка завершения («Готово»)</span>
                        </label>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAddingColumn(false)}
                            className="px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
                          >
                            Отмена
                          </button>
                          <button
                            type="submit"
                            className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
                          >
                            Создать
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAddingColumn(true)}
                        className="w-full py-3 px-4 rounded-2xl border-2 border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/40 text-slate-500 hover:text-blue-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Добавить колонку</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* LIST / TABLE VIEW */
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-3 px-4 w-10"></th>
                        <th className="py-3 px-3">#</th>
                        <th className="py-3 px-3">Задача</th>
                        <th className="py-3 px-3">Колонка</th>
                        <th className="py-3 px-3">Приоритет</th>
                        <th className="py-3 px-3">CRM Клиент / Сделка</th>
                        <th className="py-3 px-3">Исполнители</th>
                        <th className="py-3 px-3">Подзадачи</th>
                        <th className="py-3 px-4">Срок</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {flatFilteredTasks.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-slate-400">
                            Задач не найдено
                          </td>
                        </tr>
                      ) : (
                        flatFilteredTasks.map(({ task, colName, colColor }) => {
                          const pMeta = PRIORITY_META[task.priority];
                          const overdue = isTaskOverdue(task);
                          const doneSub = task.subtasks.filter((s) => s.isCompleted).length;
                          return (
                            <tr
                              key={task.id}
                              onClick={() => onOpenTask(task)}
                              className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                            >
                              <td className="py-3 px-4">
                                <button
                                  type="button"
                                  onClick={(e) => handleQuickToggleTask(e, task)}
                                  className="text-slate-400 hover:text-emerald-600 cursor-pointer"
                                >
                                  {task.isCompleted ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                  ) : (
                                    <Circle className="w-4 h-4" />
                                  )}
                                </button>
                              </td>
                              <td className="py-3 px-3 font-mono text-slate-400 font-bold">
                                #{task.taskNumber}
                              </td>
                              <td className="py-3 px-3">
                                <div
                                  className={`font-bold ${
                                    task.isCompleted
                                      ? "line-through text-slate-400"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {task.title}
                                </div>
                                {task.stickers.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {task.stickers.map((st, idx) => (
                                      <span
                                        key={idx}
                                        className="px-1.5 py-0.2 rounded-full text-white text-[9px] font-bold"
                                        style={{ backgroundColor: st.color }}
                                      >
                                        {st.label}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: colColor }}
                                  />
                                  {colName}
                                </span>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${pMeta.bg} ${pMeta.color} ${pMeta.border}`}
                                >
                                  {pMeta.label}
                                </span>
                              </td>
                              <td className="py-3 px-3 max-w-[180px] truncate">
                                {task.deal?.title || task.contact?.name || (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                <div className="flex items-center -space-x-1">
                                  {task.assignees.map((a) => (
                                    <span
                                      key={a.id}
                                      title={a.name}
                                      className="w-6 h-6 rounded-full bg-slate-800 text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white"
                                    >
                                      {getInitials(a.name)}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap text-slate-600 font-semibold">
                                {task.subtasks.length > 0
                                  ? `${doneSub}/${task.subtasks.length}`
                                  : "—"}
                              </td>
                              <td
                                className={`py-3 px-4 whitespace-nowrap font-semibold ${
                                  overdue ? "text-rose-600" : "text-slate-600"
                                }`}
                              >
                                {task.dueDate
                                  ? new Date(task.dueDate).toLocaleDateString("ru-RU", {
                                      day: "2-digit",
                                      month: "short",
                                    })
                                  : "—"}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
            Выберите проект слева или создайте новый.
          </div>
        )}
      </div>
    </div>
  );
}
