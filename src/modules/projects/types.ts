import { ProjectStatus, ProjectTaskPriority } from "@prisma/client";

export interface ProjectSticker {
  label: string;
  color: string;
}

export interface ProjectUserRef {
  id: string;
  name: string;
  email?: string;
  role?: string;
}

export interface ProjectCrmContactRef {
  id: string;
  name: string;
  phone: string;
  company: string | null;
  email: string | null;
  tags: string[];
  city: string;
  status: string;
}

export interface ProjectCrmDealRef {
  id: string;
  title: string;
  totalBudget: number;
  currency: string;
  pipelineName: string;
  stageName: string;
  stageColor: string;
  contactId: string;
  contactName: string;
  contactPhone: string;
}

export interface ProjectSubtaskItem {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  completedAt: string | null;
  dueDate: string | null;
  assignedToId: string | null;
  assignedTo: ProjectUserRef | null;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTaskCommentItem {
  id: string;
  taskId: string;
  authorId: string;
  author: ProjectUserRef;
  content: string;
  isSystem: boolean;
  createdAt: string;
}

export interface ProjectTaskItem {
  id: string;
  taskNumber: number;
  projectId: string;
  boardId: string;
  columnId: string;
  title: string;
  description: string | null;
  priority: ProjectTaskPriority;
  stickers: ProjectSticker[];
  dueDate: string | null;
  estimateMinutes: number | null;
  spentMinutes: number;
  isCompleted: boolean;
  completedAt: string | null;
  isArchived: boolean;
  order: number;
  contactId: string | null;
  contact: ProjectCrmContactRef | null;
  dealId: string | null;
  deal: ProjectCrmDealRef | null;
  createdById: string;
  createdBy: ProjectUserRef;
  assignees: ProjectUserRef[];
  subtasks: ProjectSubtaskItem[];
  comments: ProjectTaskCommentItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectColumnItem {
  id: string;
  boardId: string;
  name: string;
  color: string;
  order: number;
  isDoneColumn: boolean;
  tasks: ProjectTaskItem[];
}

export interface ProjectBoardItem {
  id: string;
  projectId: string;
  name: string;
  order: number;
  columns: ProjectColumnItem[];
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string | null;
  color: string;
  status: ProjectStatus;
  order: number;
  contactId: string | null;
  contact: ProjectCrmContactRef | null;
  dealId: string | null;
  deal: ProjectCrmDealRef | null;
  createdById: string;
  createdBy: ProjectUserRef;
  boards: ProjectBoardItem[];
  createdAt: string;
  updatedAt: string;
}

export type ProjectsTab = "boards" | "my-tasks" | "team" | "timeline" | "reports";

export const PROJECT_COLORS: string[] = [
  "#2563EB", // Blue
  "#7C3AED", // Violet
  "#059669", // Emerald
  "#D97706", // Amber
  "#DC2626", // Red
  "#0891B2", // Cyan
  "#DB2777", // Pink
  "#4F46E5", // Indigo
  "#475569", // Slate
];

export const COLUMN_COLORS: string[] = [
  "#64748B",
  "#3B82F6",
  "#8B5CF6",
  "#F59E0B",
  "#10B981",
  "#EF4444",
  "#06B6D4",
  "#EC4899",
];

export const PRESET_STICKERS: ProjectSticker[] = [
  { label: "Срочно", color: "#EF4444" },
  { label: "Дизайн", color: "#EC4899" },
  { label: "Таргет", color: "#8B5CF6" },
  { label: "Контент", color: "#F59E0B" },
  { label: "Разработка", color: "#3B82F6" },
  { label: "Согласование", color: "#06B6D4" },
  { label: "Клиент", color: "#10B981" },
  { label: "Баг", color: "#DC2626" },
];

export const PRIORITY_META: Record<
  ProjectTaskPriority,
  { label: string; color: string; bg: string; border: string; dot: string; order: number }
> = {
  URGENT: {
    label: "Срочный",
    color: "text-rose-700",
    bg: "bg-rose-50",
    border: "border-rose-200",
    dot: "bg-rose-500",
    order: 0,
  },
  HIGH: {
    label: "Высокий",
    color: "text-amber-700",
    bg: "bg-amber-50",
    border: "border-amber-200",
    dot: "bg-amber-500",
    order: 1,
  },
  MEDIUM: {
    label: "Средний",
    color: "text-blue-700",
    bg: "bg-blue-50",
    border: "border-blue-200",
    dot: "bg-blue-500",
    order: 2,
  },
  LOW: {
    label: "Низкий",
    color: "text-slate-600",
    bg: "bg-slate-100",
    border: "border-slate-200",
    dot: "bg-slate-400",
    order: 3,
  },
};

export function parseStickers(raw: unknown): ProjectSticker[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectSticker[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as Record<string, unknown>).label === "string"
    ) {
      const obj = item as Record<string, unknown>;
      const label = String(obj.label).trim();
      const color =
        typeof obj.color === "string" && obj.color.trim()
          ? obj.color.trim()
          : "#3B82F6";
      if (label) out.push({ label, color });
    }
  }
  return out;
}

export function formatMinutesShort(minutes: number | null | undefined): string {
  const m = Math.max(0, Math.round(minutes || 0));
  if (m === 0) return "0м";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}м`;
  if (rem === 0) return `${h}ч`;
  return `${h}ч ${rem}м`;
}

export function isTaskOverdue(task: Pick<ProjectTaskItem, "dueDate" | "isCompleted">): boolean {
  if (task.isCompleted || !task.dueDate) return false;
  return new Date(task.dueDate).getTime() < Date.now();
}

export function isTaskDueToday(task: Pick<ProjectTaskItem, "dueDate" | "isCompleted">): boolean {
  if (task.isCompleted || !task.dueDate) return false;
  const due = new Date(task.dueDate);
  const now = new Date();
  return (
    due.getFullYear() === now.getFullYear() &&
    due.getMonth() === now.getMonth() &&
    due.getDate() === now.getDate()
  );
}

export function getInitials(name: string): string {
  const parts = (name || "?").trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || "?").toUpperCase();
}
