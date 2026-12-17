"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import {
  createGoogleCalendarEventForTask,
  getStoredGoogleCalendarConfig,
  isGoogleCalendarAutoSyncConfigured,
} from "@/lib/googleCalendarApi";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Требуется авторизация");
  if (session.user.role !== Role.ADMIN) throw new Error("Доступно только администратору");
  return session.user;
}

export async function getGoogleCalendarSettingsData() {
  const stored = await getStoredGoogleCalendarConfig();
  const envConfigured = isGoogleCalendarAutoSyncConfigured();
  return {
    webhookUrl: stored?.webhookUrl || "",
    webhookSecret: stored?.webhookSecret || "dama-cal-2026",
    isConfigured: Boolean(stored?.webhookUrl || envConfigured),
    configuredViaEnv: !stored?.webhookUrl && envConfigured,
  };
}

export async function saveGoogleCalendarSettingsAction(data: {
  webhookUrl: string;
  webhookSecret: string;
}) {
  try {
    await requireAdmin();

    const cleanUrl = data.webhookUrl.trim();
    const cleanSecret = data.webhookSecret.trim() || "dama-cal-2026";

    if (cleanUrl && !cleanUrl.startsWith("https://")) {
      return {
        success: false,
        error: "URL должен начинаться с https:// (например: https://script.google.com/macros/s/.../exec)",
      };
    }

    let instance =
      (await prisma.whatsappInstance.findFirst({ where: { isDefault: true } })) ||
      (await prisma.whatsappInstance.findFirst());

    if (!instance) {
      instance = await prisma.whatsappInstance.create({
        data: { name: "Основной WhatsApp", isDefault: true },
      });
    }

    await prisma.whatsappInstance.update({
      where: { id: instance.id },
      data: {
        googleCalendarConfig: cleanUrl
          ? ({
              webhookUrl: cleanUrl,
              webhookSecret: cleanSecret,
              calendarId: "primary",
            } as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });

    revalidatePath("/settings");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка сохранения настроек",
    };
  }
}

export async function testGoogleCalendarWebhookAction() {
  try {
    await requireAdmin();

    const startDate = new Date(Date.now() + 15 * 60 * 1000);
    const res = await createGoogleCalendarEventForTask({
      summary: "[Тест DAMA CRM] Проверка автосинхронизации с Google Календарём",
      description:
        "Это тестовое событие создано автоматически из Настроек DAMA CRM. Интеграция работает корректно!",
      startDate,
      durationMinutes: 15,
      timeZone: "Asia/Almaty",
    });

    if (!res.ok) {
      return {
        success: false,
        error: res.error || "Не удалось создать тестовое событие",
      };
    }

    return {
      success: true,
      eventId: res.eventId,
      message: "Тестовое событие успешно создано в твоём Google Календаре (через 15 минут от текущего времени)!",
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Ошибка теста Google Календаря",
    };
  }
}
