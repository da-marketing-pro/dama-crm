"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { parseClientDueDate } from "@/lib/utils";
import { createGoogleCalendarEventForTask } from "@/lib/googleCalendarApi";

async function getAuthUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    throw new Error("Требуется авторизация в системе");
  }
  return session.user;
}

// 1. Создание задачи
export async function createTask(data: {
  title: string;
  description?: string;
  taskType?: string;
  dueDate: Date | string;
  dealId?: string;
  contactId?: string;
  assignedToId?: string;
  syncToGoogleCalendar?: boolean;
}) {
  try {
    const user = await getAuthUser();

    if (!data.title?.trim() || !data.dueDate) {
      return { success: false, error: "Укажите название задачи и срок выполнения" };
    }

    // Если сделка указана, а контакт нет — подтягиваем контакт из сделки
    let contactId = data.contactId;
    if (data.dealId && !contactId) {
      const deal = await prisma.deal.findUnique({
        where: { id: data.dealId },
        select: { contactId: true },
      });
      if (deal) contactId = deal.contactId;
    }

    const parsedDue = parseClientDueDate(data.dueDate);

    const task = await prisma.task.create({
      data: {
        title: data.title.trim(),
        description: data.description?.trim() || null,
        taskType: data.taskType || "CALL",
        dueDate: parsedDue,
        dealId: data.dealId || null,
        contactId: contactId || null,
        assignedToId: data.assignedToId || user.id,
        createdById: user.id,
      },
      include: {
        deal: { select: { id: true, title: true } },
        contact: { select: { id: true, name: true, phone: true, company: true } },
      },
    });

    let googleCalendarSynced = false;
    let googleCalendarError: string | undefined;

    if (data.syncToGoogleCalendar) {
      const typeLabels: Record<string, string> = {
        CALL: "Звонок",
        MEETING: "Встреча",
        OFFER: "Отправить КП",
        PAYMENT: "Оплата",
        MESSAGE: "Написать",
      };
      const typeLabel = typeLabels[task.taskType] || "Задача";
      const clientLabel = task.contact?.name
        ? `${task.contact.name}${task.contact.phone ? ` (${task.contact.phone})` : ""}`
        : "";
      const summary = `[${typeLabel}] ${task.title}${clientLabel ? ` — ${clientLabel}` : ""}`;

      const descParts = [
        task.deal ? `Сделка: ${task.deal.title}` : null,
        task.contact?.name ? `Контакт: ${task.contact.name}` : null,
        task.contact?.phone ? `Телефон: ${task.contact.phone}` : null,
        task.contact?.company ? `Компания: ${task.contact.company}` : null,
        task.description ? `Описание: ${task.description}` : null,
        task.deal
          ? `Открыть в CRM: https://crm.da-marketing.pro/deals?dealId=${task.deal.id}`
          : "Открыть в CRM: https://crm.da-marketing.pro/tasks",
      ].filter(Boolean);

      const calRes = await createGoogleCalendarEventForTask({
        summary,
        description: descParts.join("\n"),
        startDate: parsedDue,
        durationMinutes: 30,
        timeZone: "Asia/Almaty",
      });

      if (calRes.ok) {
        googleCalendarSynced = true;
      } else {
        googleCalendarError = calRes.error;
      }
    }

    revalidatePath("/tasks");
    revalidatePath("/deals");
    revalidatePath("/contacts");
    revalidatePath("/");
    return {
      success: true,
      taskId: task.id,
      googleCalendarSynced,
      googleCalendarError,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Ошибка создания задачи";
    return { success: false, error: message };
  }
}

// 2. Завершение задачи с комментарием результата
export async function completeTask(taskId: string, resultComment?: string) {
  try {
    const user = await getAuthUser();

    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      return { success: false, error: "Задача не найдена" };
    }

    await prisma.task.update({
      where: { id: taskId },
      data: {
        isCompleted: true,
        completedAt: new Date(),
        resultComment: resultComment?.trim() || null,
      },
    });

    // Если к задаче привязан контакт — добавляем запись в ленту
    if (task.contactId) {
      await prisma.contactNote.create({
        data: {
          contactId: task.contactId,
          authorId: user.id,
          content: `Завершена задача «${task.title}»${resultComment ? ` с результатом: ${resultComment}` : ""}`,
        },
      });
    }

    revalidatePath("/tasks");
    revalidatePath("/deals");
    revalidatePath("/contacts");
    revalidatePath("/");
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Ошибка завершения задачи";
    return { success: false, error: message };
  }
}

// 3. Удаление задачи
export async function deleteTask(taskId: string) {
  try {
    await getAuthUser();

    await prisma.task.delete({
      where: { id: taskId },
    });

    revalidatePath("/tasks");
    revalidatePath("/deals");
    revalidatePath("/contacts");
    revalidatePath("/");
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Ошибка удаления задачи";
    return { success: false, error: message };
  }
}

// 4. Перенос срока задачи (для перетаскивания в канбане)
export async function updateTaskDueDate(taskId: string, newDueDate: Date | string) {
  try {
    await getAuthUser();

    await prisma.task.update({
      where: { id: taskId },
      data: {
        dueDate: parseClientDueDate(newDueDate),
      },
    });

    revalidatePath("/tasks");
    revalidatePath("/deals");
    revalidatePath("/contacts");
    revalidatePath("/");
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Ошибка изменения срока задачи";
    return { success: false, error: message };
  }
}

// 4.1 Полное редактирование задачи (время, дата, тип, название, описание, ответственный)
export async function updateTask(data: {
  taskId: string;
  title?: string;
  description?: string;
  taskType?: string;
  dueDate?: Date | string;
  assignedToId?: string;
}) {
  try {
    await getAuthUser();

    const task = await prisma.task.findUnique({
      where: { id: data.taskId },
    });

    if (!task) {
      return { success: false, error: "Задача не найдена" };
    }

    const updatedDueDate = data.dueDate ? parseClientDueDate(data.dueDate) : undefined;

    const updated = await prisma.task.update({
      where: { id: data.taskId },
      data: {
        ...(data.title?.trim() ? { title: data.title.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.taskType ? { taskType: data.taskType } : {}),
        ...(updatedDueDate ? { dueDate: updatedDueDate } : {}),
        ...(data.assignedToId ? { assignedToId: data.assignedToId } : {}),
      },
      include: {
        assignedTo: true,
        deal: true,
        contact: true,
      },
    });

    revalidatePath("/tasks");
    revalidatePath("/deals");
    revalidatePath("/contacts");
    revalidatePath("/");
    return { success: true, task: updated };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Ошибка обновления задачи";
    return { success: false, error: message };
  }
}

// 5. Переключение статуса выполнения задачи
export async function toggleTaskCompleted(taskId: string, isCompleted: boolean, resultComment?: string) {
  try {
    const user = await getAuthUser();

    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return { success: false, error: "Задача не найдена" };

    await prisma.task.update({
      where: { id: taskId },
      data: {
        isCompleted,
        completedAt: isCompleted ? new Date() : null,
        resultComment: isCompleted ? (resultComment?.trim() || null) : null,
      },
    });

    if (isCompleted && task.contactId) {
      await prisma.contactNote.create({
        data: {
          contactId: task.contactId,
          authorId: user.id,
          content: `Завершена задача «${task.title}»${resultComment ? ` с результатом: ${resultComment}` : ""}`,
        },
      });
    }

    revalidatePath("/tasks");
    revalidatePath("/deals");
    revalidatePath("/contacts");
    revalidatePath("/");
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Ошибка обновления статуса задачи";
    return { success: false, error: message };
  }
}
