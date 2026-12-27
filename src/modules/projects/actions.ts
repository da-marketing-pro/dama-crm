"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendPushToUser } from "@/lib/push";
import {
  Prisma,
  ProjectStatus,
  ProjectTaskPriority,
  Role,
} from "@prisma/client";
import {
  parseStickers,
  PRIORITY_META,
  ProjectCrmContactRef,
  ProjectCrmDealRef,
  ProjectSticker,
  ProjectTaskCommentItem,
  ProjectTaskItem,
} from "./types";

const DEFAULT_COLUMNS = [
  { name: "Бэклог", color: "#64748B", order: 0, isDoneColumn: false },
  { name: "В работе", color: "#3B82F6", order: 1, isDoneColumn: false },
  { name: "На проверке", color: "#F59E0B", order: 2, isDoneColumn: false },
  { name: "Готово", color: "#10B981", order: 3, isDoneColumn: true },
];

async function getAuthUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    throw new Error("Требуется авторизация в системе");
  }
  return session.user;
}

function extractCity(cf: Record<string, unknown>): string {
  if (typeof cf["Город"] === "string" && cf["Город"].trim()) return cf["Город"].trim();
  for (const [k, v] of Object.entries(cf)) {
    if (/город/i.test(k) && typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function extractStatus(cf: Record<string, unknown>): string {
  if (typeof cf["Статус"] === "string" && cf["Статус"].trim()) return cf["Статус"].trim();
  if (typeof cf["Тип клиента"] === "string" && cf["Тип клиента"].trim()) {
    return cf["Тип клиента"].trim();
  }
  for (const [k, v] of Object.entries(cf)) {
    if (/статус|тип.*клиент/i.test(k) && typeof v === "string" && v.trim()) {
      return v.trim();
    }
  }
  return "";
}

function mapCrmContact(
  c: {
    id: string;
    name: string;
    phone: string;
    company: string | null;
    email: string | null;
    tags: string[];
    customFields: Prisma.JsonValue | null;
  } | null
): ProjectCrmContactRef | null {
  if (!c) return null;
  const cf =
    c.customFields && typeof c.customFields === "object" && !Array.isArray(c.customFields)
      ? (c.customFields as Record<string, unknown>)
      : {};
  const tags =
    Array.isArray(c.tags) && c.tags.length > 0
      ? c.tags
      : Array.isArray(cf.tags)
      ? cf.tags.filter((t): t is string => typeof t === "string")
      : [];
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    company: c.company,
    email: c.email,
    tags,
    city: extractCity(cf),
    status: extractStatus(cf),
  };
}

function mapCrmDeal(
  d: {
    id: string;
    title: string;
    totalBudget: number;
    currency: string;
    contactId: string;
    pipeline: { name: string };
    stage: { name: string; color: string };
    contact: { name: string; phone: string };
  } | null
): ProjectCrmDealRef | null {
  if (!d) return null;
  return {
    id: d.id,
    title: d.title,
    totalBudget: d.totalBudget,
    currency: d.currency,
    pipelineName: d.pipeline.name,
    stageName: d.stage.name,
    stageColor: d.stage.color,
    contactId: d.contactId,
    contactName: d.contact.name,
    contactPhone: d.contact.phone,
  };
}

const taskInclude = {
  contact: {
    select: {
      id: true,
      name: true,
      phone: true,
      company: true,
      email: true,
      tags: true,
      customFields: true,
    },
  },
  deal: {
    select: {
      id: true,
      title: true,
      totalBudget: true,
      currency: true,
      contactId: true,
      pipeline: { select: { name: true } },
      stage: { select: { name: true, color: true } },
      contact: { select: { name: true, phone: true } },
    },
  },
  createdBy: { select: { id: true, name: true, email: true, role: true } },
  assignees: {
    include: {
      user: { select: { id: true, name: true, email: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  subtasks: {
    include: {
      assignedTo: { select: { id: true, name: true, email: true, role: true } },
    },
    orderBy: [{ order: "asc" as const }, { createdAt: "asc" as const }],
  },
  comments: {
    include: {
      author: { select: { id: true, name: true, email: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
};

function serializeTask(raw: Prisma.ProjectTaskGetPayload<{ include: typeof taskInclude }>): ProjectTaskItem {
  return {
    id: raw.id,
    taskNumber: raw.taskNumber,
    projectId: raw.projectId,
    boardId: raw.boardId,
    columnId: raw.columnId,
    title: raw.title,
    description: raw.description,
    priority: raw.priority,
    stickers: parseStickers(raw.stickers),
    dueDate: raw.dueDate ? raw.dueDate.toISOString() : null,
    estimateMinutes: raw.estimateMinutes,
    spentMinutes: raw.spentMinutes,
    isCompleted: raw.isCompleted,
    completedAt: raw.completedAt ? raw.completedAt.toISOString() : null,
    isArchived: raw.isArchived,
    order: raw.order,
    contactId: raw.contactId,
    contact: mapCrmContact(raw.contact),
    dealId: raw.dealId,
    deal: mapCrmDeal(raw.deal),
    createdById: raw.createdById,
    createdBy: raw.createdBy,
    assignees: raw.assignees.map((a) => a.user),
    subtasks: raw.subtasks.map((s) => ({
      id: s.id,
      taskId: s.taskId,
      title: s.title,
      isCompleted: s.isCompleted,
      completedAt: s.completedAt ? s.completedAt.toISOString() : null,
      dueDate: s.dueDate ? s.dueDate.toISOString() : null,
      assignedToId: s.assignedToId,
      assignedTo: s.assignedTo,
      order: s.order,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    })),
    comments: raw.comments.map((cm) => ({
      id: cm.id,
      taskId: cm.taskId,
      authorId: cm.authorId,
      author: cm.author,
      content: cm.content,
      isSystem: cm.isSystem,
      createdAt: cm.createdAt.toISOString(),
    })),
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
  };
}

// ============================================================
// 1. PROJECTS CRUD
// ============================================================

export async function createProjectAction(data: {
  name: string;
  description?: string;
  color?: string;
  contactId?: string | null;
  dealId?: string | null;
}) {
  try {
    const user = await getAuthUser();
    const cleanName = data.name?.trim();
    if (!cleanName) {
      return { success: false, error: "Укажите название проекта" };
    }

    let resolvedContactId = data.contactId || null;
    const resolvedDealId = data.dealId || null;

    if (resolvedDealId && !resolvedContactId) {
      const deal = await prisma.deal.findUnique({
        where: { id: resolvedDealId },
        select: { contactId: true },
      });
      if (deal) resolvedContactId = deal.contactId;
    }

    const maxOrder = await prisma.project.aggregate({ _max: { order: true } });
    const nextOrder = (maxOrder._max.order ?? -1) + 1;

    const project = await prisma.project.create({
      data: {
        name: cleanName,
        description: data.description?.trim() || null,
        color: data.color || "#2563EB",
        status: ProjectStatus.ACTIVE,
        order: nextOrder,
        contactId: resolvedContactId,
        dealId: resolvedDealId,
        createdById: user.id,
        boards: {
          create: {
            name: "Основная доска",
            order: 0,
            columns: {
              create: DEFAULT_COLUMNS,
            },
          },
        },
      },
      include: {
        boards: {
          include: { columns: { orderBy: { order: "asc" } } },
        },
      },
    });

    revalidatePath("/projects");
    return {
      success: true,
      projectId: project.id,
      boardId: project.boards[0]?.id || null,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка создания проекта",
    };
  }
}

export async function updateProjectAction(
  projectId: string,
  data: {
    name?: string;
    description?: string | null;
    color?: string;
    status?: ProjectStatus;
    contactId?: string | null;
    dealId?: string | null;
  }
) {
  try {
    await getAuthUser();
    const existing = await prisma.project.findUnique({ where: { id: projectId } });
    if (!existing) {
      return { success: false, error: "Проект не найден" };
    }

    let resolvedContactId =
      data.contactId !== undefined ? data.contactId || null : existing.contactId;
    const resolvedDealId =
      data.dealId !== undefined ? data.dealId || null : existing.dealId;

    if (data.dealId && data.contactId === undefined) {
      const deal = await prisma.deal.findUnique({
        where: { id: data.dealId },
        select: { contactId: true },
      });
      if (deal) resolvedContactId = deal.contactId;
    }

    await prisma.project.update({
      where: { id: projectId },
      data: {
        ...(data.name !== undefined && data.name.trim() ? { name: data.name.trim() } : {}),
        ...(data.description !== undefined
          ? { description: data.description?.trim() || null }
          : {}),
        ...(data.color ? { color: data.color } : {}),
        ...(data.status ? { status: data.status } : {}),
        contactId: resolvedContactId,
        dealId: resolvedDealId,
      },
    });

    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка обновления проекта",
    };
  }
}

export async function deleteProjectAction(projectId: string) {
  try {
    const user = await getAuthUser();
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { createdById: true },
    });
    if (!project) {
      return { success: false, error: "Проект не найден" };
    }
    if (user.role !== Role.ADMIN && project.createdById !== user.id) {
      return {
        success: false,
        error: "Удалять проект может только Администратор или его создатель",
      };
    }

    await prisma.project.delete({ where: { id: projectId } });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления проекта",
    };
  }
}

// ============================================================
// 2. BOARDS CRUD
// ============================================================

export async function createBoardAction(projectId: string, name: string) {
  try {
    await getAuthUser();
    const cleanName = name?.trim();
    if (!cleanName) {
      return { success: false, error: "Укажите название доски" };
    }

    const maxOrder = await prisma.projectBoard.aggregate({
      where: { projectId },
      _max: { order: true },
    });

    const board = await prisma.projectBoard.create({
      data: {
        projectId,
        name: cleanName,
        order: (maxOrder._max.order ?? -1) + 1,
        columns: {
          create: DEFAULT_COLUMNS,
        },
      },
    });

    revalidatePath("/projects");
    return { success: true, boardId: board.id };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка создания доски",
    };
  }
}

export async function renameBoardAction(boardId: string, name: string) {
  try {
    await getAuthUser();
    const cleanName = name?.trim();
    if (!cleanName) {
      return { success: false, error: "Укажите название доски" };
    }
    await prisma.projectBoard.update({
      where: { id: boardId },
      data: { name: cleanName },
    });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка переименования доски",
    };
  }
}

export async function deleteBoardAction(boardId: string) {
  try {
    await getAuthUser();
    const board = await prisma.projectBoard.findUnique({
      where: { id: boardId },
      select: { projectId: true },
    });
    if (!board) return { success: false, error: "Доска не найдена" };

    const boardsCount = await prisma.projectBoard.count({
      where: { projectId: board.projectId },
    });
    if (boardsCount <= 1) {
      return { success: false, error: "Нельзя удалить единственную доску в проекте" };
    }

    await prisma.projectBoard.delete({ where: { id: boardId } });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления доски",
    };
  }
}

// ============================================================
// 3. COLUMNS CRUD
// ============================================================

export async function createColumnAction(
  boardId: string,
  data: { name: string; color?: string; isDoneColumn?: boolean }
) {
  try {
    await getAuthUser();
    const cleanName = data.name?.trim();
    if (!cleanName) {
      return { success: false, error: "Укажите название колонки" };
    }

    const maxOrder = await prisma.projectColumn.aggregate({
      where: { boardId },
      _max: { order: true },
    });

    const column = await prisma.projectColumn.create({
      data: {
        boardId,
        name: cleanName,
        color: data.color || "#3B82F6",
        isDoneColumn: Boolean(data.isDoneColumn),
        order: (maxOrder._max.order ?? -1) + 1,
      },
    });

    revalidatePath("/projects");
    return { success: true, columnId: column.id };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка создания колонки",
    };
  }
}

export async function updateColumnAction(
  columnId: string,
  data: { name?: string; color?: string; isDoneColumn?: boolean }
) {
  try {
    await getAuthUser();
    await prisma.projectColumn.update({
      where: { id: columnId },
      data: {
        ...(data.name !== undefined && data.name.trim() ? { name: data.name.trim() } : {}),
        ...(data.color ? { color: data.color } : {}),
        ...(data.isDoneColumn !== undefined ? { isDoneColumn: data.isDoneColumn } : {}),
      },
    });

    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка обновления колонки",
    };
  }
}

export async function deleteColumnAction(columnId: string) {
  try {
    await getAuthUser();
    const col = await prisma.projectColumn.findUnique({
      where: { id: columnId },
      select: { boardId: true },
    });
    if (!col) return { success: false, error: "Колонка не найдена" };

    const count = await prisma.projectColumn.count({
      where: { boardId: col.boardId },
    });
    if (count <= 1) {
      return { success: false, error: "Нельзя удалить единственную колонку на доске" };
    }

    await prisma.projectColumn.delete({ where: { id: columnId } });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления колонки",
    };
  }
}

// ============================================================
// 4. PROJECT TASKS CRUD
// ============================================================

export async function createProjectTaskAction(data: {
  projectId: string;
  boardId: string;
  columnId: string;
  title: string;
  description?: string;
  priority?: ProjectTaskPriority;
  dueDate?: string | null;
  assigneeIds?: string[];
  stickers?: ProjectSticker[];
  contactId?: string | null;
  dealId?: string | null;
  estimateMinutes?: number | null;
}) {
  try {
    const user = await getAuthUser();
    const cleanTitle = data.title?.trim();
    if (!cleanTitle) {
      return { success: false, error: "Укажите название задачи" };
    }

    const [project, column, maxNumAgg, maxOrderAgg] = await Promise.all([
      prisma.project.findUnique({
        where: { id: data.projectId },
        select: { name: true, contactId: true, dealId: true },
      }),
      prisma.projectColumn.findUnique({
        where: { id: data.columnId },
        select: { isDoneColumn: true, name: true },
      }),
      prisma.projectTask.aggregate({
        where: { projectId: data.projectId },
        _max: { taskNumber: true },
      }),
      prisma.projectTask.aggregate({
        where: { columnId: data.columnId },
        _max: { order: true },
      }),
    ]);

    if (!project || !column) {
      return { success: false, error: "Проект или колонка не найдены" };
    }

    let resolvedDealId = data.dealId !== undefined ? data.dealId || null : project.dealId;
    let resolvedContactId =
      data.contactId !== undefined ? data.contactId || null : project.contactId;

    if (resolvedDealId && !resolvedContactId) {
      const deal = await prisma.deal.findUnique({
        where: { id: resolvedDealId },
        select: { contactId: true },
      });
      if (deal) resolvedContactId = deal.contactId;
    }

    const taskNumber = (maxNumAgg._max.taskNumber ?? 0) + 1;
    const order = (maxOrderAgg._max.order ?? -1) + 1;
    const uniqueAssignees = Array.from(new Set(data.assigneeIds || []));
    const parsedDue = data.dueDate ? new Date(data.dueDate) : null;
    const validDue = parsedDue && !isNaN(parsedDue.getTime()) ? parsedDue : null;

    const created = await prisma.projectTask.create({
      data: {
        taskNumber,
        projectId: data.projectId,
        boardId: data.boardId,
        columnId: data.columnId,
        title: cleanTitle,
        description: data.description?.trim() || null,
        priority: data.priority || ProjectTaskPriority.MEDIUM,
        stickers: (data.stickers || []) as unknown as Prisma.InputJsonValue,
        dueDate: validDue,
        estimateMinutes:
          typeof data.estimateMinutes === "number" && data.estimateMinutes >= 0
            ? Math.round(data.estimateMinutes)
            : null,
        isCompleted: column.isDoneColumn,
        completedAt: column.isDoneColumn ? new Date() : null,
        order,
        contactId: resolvedContactId,
        dealId: resolvedDealId,
        createdById: user.id,
        assignees: {
          create: uniqueAssignees.map((uid) => ({ userId: uid })),
        },
        comments: {
          create: {
            authorId: user.id,
            content: `Задача создана в колонке «${column.name}»`,
            isSystem: true,
          },
        },
      },
      include: taskInclude,
    });

    // Web Push notifications to assigned users (excluding creator)
    for (const assigneeId of uniqueAssignees) {
      if (assigneeId === user.id) continue;
      void sendPushToUser(assigneeId, {
        title: `Новая задача в проекте «${project.name}»`,
        body: `#${taskNumber} ${cleanTitle}`,
        url: `/projects?taskId=${created.id}`,
        tag: `project-task-${created.id}`,
      }).catch(() => {});
    }

    revalidatePath("/projects");
    return { success: true, task: serializeTask(created) };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка создания задачи",
    };
  }
}

export async function updateProjectTaskAction(
  taskId: string,
  data: {
    title?: string;
    description?: string | null;
    priority?: ProjectTaskPriority;
    dueDate?: string | null;
    estimateMinutes?: number | null;
    spentMinutes?: number;
    stickers?: ProjectSticker[];
    isCompleted?: boolean;
    columnId?: string;
    boardId?: string;
    contactId?: string | null;
    dealId?: string | null;
    assigneeIds?: string[];
  }
) {
  try {
    const user = await getAuthUser();
    const existing = await prisma.projectTask.findUnique({
      where: { id: taskId },
      include: {
        column: { select: { id: true, name: true, isDoneColumn: true } },
        project: { select: { name: true } },
        assignees: { select: { userId: true } },
      },
    });
    if (!existing) {
      return { success: false, error: "Задача не найдена" };
    }

    const auditLogs: string[] = [];
    const updateData: Prisma.ProjectTaskUncheckedUpdateInput = {};

    if (data.title !== undefined && data.title.trim() && data.title.trim() !== existing.title) {
      updateData.title = data.title.trim();
      auditLogs.push(`Название изменено на «${data.title.trim()}»`);
    }
    if (data.description !== undefined) {
      updateData.description = data.description?.trim() || null;
    }
    if (data.priority !== undefined && data.priority !== existing.priority) {
      updateData.priority = data.priority;
      auditLogs.push(`Приоритет: ${PRIORITY_META[data.priority].label}`);
    }
    if (data.dueDate !== undefined) {
      const parsed = data.dueDate ? new Date(data.dueDate) : null;
      const valid = parsed && !isNaN(parsed.getTime()) ? parsed : null;
      const prevTs = existing.dueDate?.getTime() || null;
      const nextTs = valid?.getTime() || null;
      if (prevTs !== nextTs) {
        updateData.dueDate = valid;
        auditLogs.push(
          valid
            ? `Дедлайн: ${valid.toLocaleString("ru-RU", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}`
            : "Дедлайн снят"
        );
      }
    }
    if (data.estimateMinutes !== undefined) {
      updateData.estimateMinutes =
        data.estimateMinutes !== null && data.estimateMinutes >= 0
          ? Math.round(data.estimateMinutes)
          : null;
    }
    if (data.spentMinutes !== undefined) {
      updateData.spentMinutes = Math.max(0, Math.round(data.spentMinutes));
    }
    if (data.stickers !== undefined) {
      updateData.stickers = data.stickers as unknown as Prisma.InputJsonValue;
    }
    if (data.contactId !== undefined) {
      updateData.contactId = data.contactId || null;
    }
    if (data.dealId !== undefined) {
      updateData.dealId = data.dealId || null;
      if (data.dealId && data.contactId === undefined) {
        const d = await prisma.deal.findUnique({
          where: { id: data.dealId },
          select: { contactId: true },
        });
        if (d) updateData.contactId = d.contactId;
      }
    }

    if (data.boardId !== undefined) {
      updateData.boardId = data.boardId;
    }

    if (data.columnId !== undefined && data.columnId !== existing.columnId) {
      const targetCol = await prisma.projectColumn.findUnique({
        where: { id: data.columnId },
        select: { id: true, name: true, isDoneColumn: true, boardId: true },
      });
      if (targetCol) {
        updateData.columnId = targetCol.id;
        updateData.boardId = targetCol.boardId;
        auditLogs.push(`Колонка: «${existing.column.name}» → «${targetCol.name}»`);
        if (data.isCompleted === undefined) {
          if (targetCol.isDoneColumn) {
            updateData.isCompleted = true;
            updateData.completedAt = new Date();
          } else if (existing.column.isDoneColumn) {
            updateData.isCompleted = false;
            updateData.completedAt = null;
          }
        }
      }
    }

    if (data.isCompleted !== undefined && data.isCompleted !== existing.isCompleted) {
      updateData.isCompleted = data.isCompleted;
      updateData.completedAt = data.isCompleted ? new Date() : null;
      auditLogs.push(data.isCompleted ? "Задача отмечена выполненной" : "Задача возвращена в работу");
    }

    // Update assignees diff
    let newlyAddedAssigneeIds: string[] = [];
    if (data.assigneeIds !== undefined) {
      const prevIds = existing.assignees.map((a) => a.userId);
      const nextIds = Array.from(new Set(data.assigneeIds));
      newlyAddedAssigneeIds = nextIds.filter((id) => !prevIds.includes(id));

      await prisma.projectTaskAssignee.deleteMany({ where: { taskId } });
      if (nextIds.length > 0) {
        await prisma.projectTaskAssignee.createMany({
          data: nextIds.map((userId) => ({ taskId, userId })),
          skipDuplicates: true,
        });
      }

      if (newlyAddedAssigneeIds.length > 0 || prevIds.some((id) => !nextIds.includes(id))) {
        auditLogs.push("Обновлён состав исполнителей");
      }
    }

    if (Object.keys(updateData).length > 0) {
      await prisma.projectTask.update({
        where: { id: taskId },
        data: updateData,
      });
    }

    if (auditLogs.length > 0) {
      await prisma.projectTaskComment.create({
        data: {
          taskId,
          authorId: user.id,
          content: auditLogs.join(" • "),
          isSystem: true,
        },
      });
    }

    for (const assigneeId of newlyAddedAssigneeIds) {
      if (assigneeId === user.id) continue;
      void sendPushToUser(assigneeId, {
        title: `Вас назначили на задачу (${existing.project.name})`,
        body: `#${existing.taskNumber} ${data.title?.trim() || existing.title}`,
        url: `/projects?taskId=${taskId}`,
        tag: `project-assign-${taskId}-${assigneeId}`,
      }).catch(() => {});
    }

    const refreshed = await prisma.projectTask.findUnique({
      where: { id: taskId },
      include: taskInclude,
    });

    revalidatePath("/projects");
    return { success: true, task: refreshed ? serializeTask(refreshed) : undefined };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка обновления задачи",
    };
  }
}

export async function moveProjectTaskAction(taskId: string, targetColumnId: string) {
  try {
    const user = await getAuthUser();
    const [task, targetCol] = await Promise.all([
      prisma.projectTask.findUnique({
        where: { id: taskId },
        include: { column: { select: { name: true, isDoneColumn: true } } },
      }),
      prisma.projectColumn.findUnique({
        where: { id: targetColumnId },
        select: { id: true, name: true, isDoneColumn: true, boardId: true },
      }),
    ]);

    if (!task || !targetCol) {
      return { success: false, error: "Задача или колонка не найдены" };
    }
    if (task.columnId === targetCol.id) {
      return { success: true };
    }

    const maxOrder = await prisma.projectTask.aggregate({
      where: { columnId: targetCol.id },
      _max: { order: true },
    });

    const isCompleted = targetCol.isDoneColumn
      ? true
      : task.column.isDoneColumn
      ? false
      : task.isCompleted;

    await prisma.projectTask.update({
      where: { id: taskId },
      data: {
        columnId: targetCol.id,
        boardId: targetCol.boardId,
        order: (maxOrder._max.order ?? -1) + 1,
        isCompleted,
        completedAt: isCompleted ? task.completedAt || new Date() : null,
      },
    });

    await prisma.projectTaskComment.create({
      data: {
        taskId,
        authorId: user.id,
        content: `Перемещена: «${task.column.name}» → «${targetCol.name}»`,
        isSystem: true,
      },
    });

    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка перемещения задачи",
    };
  }
}

export async function toggleProjectTaskCompletedAction(
  taskId: string,
  isCompleted: boolean
) {
  try {
    const user = await getAuthUser();
    await prisma.projectTask.update({
      where: { id: taskId },
      data: {
        isCompleted,
        completedAt: isCompleted ? new Date() : null,
      },
    });

    await prisma.projectTaskComment.create({
      data: {
        taskId,
        authorId: user.id,
        content: isCompleted
          ? "Задача отмечена выполненной"
          : "Задача возвращена в работу",
        isSystem: true,
      },
    });

    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка изменения статуса задачи",
    };
  }
}

export async function deleteProjectTaskAction(taskId: string) {
  try {
    await getAuthUser();
    await prisma.projectTask.delete({ where: { id: taskId } });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления задачи",
    };
  }
}

// ============================================================
// 5. SUBTASKS CRUD & CONVERT TO TASK
// ============================================================

export async function createProjectSubtaskAction(
  taskId: string,
  data: { title: string; assignedToId?: string | null; dueDate?: string | null }
) {
  try {
    await getAuthUser();
    const cleanTitle = data.title?.trim();
    if (!cleanTitle) {
      return { success: false, error: "Укажите название подзадачи" };
    }

    const maxOrder = await prisma.projectSubtask.aggregate({
      where: { taskId },
      _max: { order: true },
    });

    const parsedDue = data.dueDate ? new Date(data.dueDate) : null;
    const validDue = parsedDue && !isNaN(parsedDue.getTime()) ? parsedDue : null;

    const subtask = await prisma.projectSubtask.create({
      data: {
        taskId,
        title: cleanTitle,
        assignedToId: data.assignedToId || null,
        dueDate: validDue,
        order: (maxOrder._max.order ?? -1) + 1,
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    revalidatePath("/projects");
    return {
      success: true,
      subtask: {
        id: subtask.id,
        taskId: subtask.taskId,
        title: subtask.title,
        isCompleted: subtask.isCompleted,
        completedAt: subtask.completedAt ? subtask.completedAt.toISOString() : null,
        dueDate: subtask.dueDate ? subtask.dueDate.toISOString() : null,
        assignedToId: subtask.assignedToId,
        assignedTo: subtask.assignedTo,
        order: subtask.order,
        createdAt: subtask.createdAt.toISOString(),
        updatedAt: subtask.updatedAt.toISOString(),
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка создания подзадачи",
    };
  }
}

export async function toggleProjectSubtaskAction(subtaskId: string, isCompleted: boolean) {
  try {
    await getAuthUser();
    await prisma.projectSubtask.update({
      where: { id: subtaskId },
      data: {
        isCompleted,
        completedAt: isCompleted ? new Date() : null,
      },
    });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка обновления подзадачи",
    };
  }
}

export async function updateProjectSubtaskAction(
  subtaskId: string,
  data: { title?: string; assignedToId?: string | null; dueDate?: string | null }
) {
  try {
    await getAuthUser();
    const updateData: Prisma.ProjectSubtaskUncheckedUpdateInput = {};
    if (data.title !== undefined && data.title.trim()) {
      updateData.title = data.title.trim();
    }
    if (data.assignedToId !== undefined) {
      updateData.assignedToId = data.assignedToId || null;
    }
    if (data.dueDate !== undefined) {
      const parsed = data.dueDate ? new Date(data.dueDate) : null;
      updateData.dueDate = parsed && !isNaN(parsed.getTime()) ? parsed : null;
    }

    await prisma.projectSubtask.update({
      where: { id: subtaskId },
      data: updateData,
    });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка обновления подзадачи",
    };
  }
}

export async function deleteProjectSubtaskAction(subtaskId: string) {
  try {
    await getAuthUser();
    await prisma.projectSubtask.delete({ where: { id: subtaskId } });
    revalidatePath("/projects");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка удаления подзадачи",
    };
  }
}

export async function convertSubtaskToTaskAction(subtaskId: string) {
  try {
    const user = await getAuthUser();
    const subtask = await prisma.projectSubtask.findUnique({
      where: { id: subtaskId },
      include: { task: true },
    });
    if (!subtask) {
      return { success: false, error: "Подзадача не найдена" };
    }

    const parent = subtask.task;
    const maxNumAgg = await prisma.projectTask.aggregate({
      where: { projectId: parent.projectId },
      _max: { taskNumber: true },
    });
    const maxOrderAgg = await prisma.projectTask.aggregate({
      where: { columnId: parent.columnId },
      _max: { order: true },
    });

    const newTask = await prisma.projectTask.create({
      data: {
        taskNumber: (maxNumAgg._max.taskNumber ?? 0) + 1,
        projectId: parent.projectId,
        boardId: parent.boardId,
        columnId: parent.columnId,
        title: subtask.title,
        description: `Создана из подзадачи родительской задачи #${parent.taskNumber} «${parent.title}».`,
        priority: parent.priority,
        dueDate: subtask.dueDate,
        isCompleted: subtask.isCompleted,
        completedAt: subtask.completedAt,
        order: (maxOrderAgg._max.order ?? -1) + 1,
        contactId: parent.contactId,
        dealId: parent.dealId,
        createdById: user.id,
        assignees: subtask.assignedToId
          ? { create: [{ userId: subtask.assignedToId }] }
          : undefined,
        comments: {
          create: {
            authorId: user.id,
            content: `Преобразована из подзадачи #${parent.taskNumber}`,
            isSystem: true,
          },
        },
      },
      include: taskInclude,
    });

    await prisma.projectSubtask.delete({ where: { id: subtaskId } });

    await prisma.projectTaskComment.create({
      data: {
        taskId: parent.id,
        authorId: user.id,
        content: `Подзадача «${subtask.title}» вынесена в отдельную задачу #${newTask.taskNumber}`,
        isSystem: true,
      },
    });

    revalidatePath("/projects");
    return { success: true, task: serializeTask(newTask) };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка преобразования подзадачи",
    };
  }
}

// ============================================================
// 6. TASK CHAT COMMENTS & DETAILS
// ============================================================

export async function addProjectTaskCommentAction(taskId: string, content: string) {
  try {
    const user = await getAuthUser();
    const clean = content?.trim();
    if (!clean) {
      return { success: false, error: "Введите текст сообщения" };
    }

    const task = await prisma.projectTask.findUnique({
      where: { id: taskId },
      include: {
        assignees: { select: { userId: true } },
        project: { select: { name: true } },
      },
    });
    if (!task) {
      return { success: false, error: "Задача не найдена" };
    }

    const created = await prisma.projectTaskComment.create({
      data: {
        taskId,
        authorId: user.id,
        content: clean,
        isSystem: false,
      },
      include: {
        author: { select: { id: true, name: true, email: true, role: true } },
      },
    });

    // Notify other assignees and creator via Web Push
    const recipients = new Set<string>(task.assignees.map((a) => a.userId));
    recipients.add(task.createdById);
    recipients.delete(user.id);

    const shortText = clean.length > 100 ? `${clean.slice(0, 97)}...` : clean;
    for (const recipientId of Array.from(recipients)) {
      void sendPushToUser(recipientId, {
        title: `${user.name || "Коллега"} в задаче #${task.taskNumber}`,
        body: `${task.title}: ${shortText}`,
        url: `/projects?taskId=${taskId}`,
        tag: `project-comment-${taskId}`,
      }).catch(() => {});
    }

    const serialized: ProjectTaskCommentItem = {
      id: created.id,
      taskId: created.taskId,
      authorId: created.authorId,
      author: created.author,
      content: created.content,
      isSystem: created.isSystem,
      createdAt: created.createdAt.toISOString(),
    };

    revalidatePath("/projects");
    return { success: true, comment: serialized };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка отправки сообщения",
    };
  }
}

export async function getProjectTaskDetailsAction(taskId: string) {
  try {
    await getAuthUser();
    const raw = await prisma.projectTask.findUnique({
      where: { id: taskId },
      include: taskInclude,
    });
    if (!raw) {
      return { success: false as const, error: "Задача не найдена" };
    }
    return { success: true as const, task: serializeTask(raw) };
  } catch (err: unknown) {
    return {
      success: false as const,
      error: err instanceof Error ? err.message : "Ошибка загрузки задачи",
    };
  }
}
