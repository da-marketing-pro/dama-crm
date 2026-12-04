import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sendPushToUser } from "@/lib/push";

export async function POST() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: "Требуется авторизация" },
        { status: 401 }
      );
    }

    const result = await sendPushToUser(session.user.id, {
      title: "DAMA CRM — Тестовое уведомление",
      body: "Push-уведомления успешно настроены! Новые заявки и сообщения будут приходить сюда.",
      url: "/deals",
      tag: "dama-crm-test",
    });

    if (!result.configured) {
      return NextResponse.json(
        {
          success: false,
          error: result.error || "VAPID-ключи не настроены на сервере",
        },
        { status: 500 }
      );
    }

    if (result.total === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Для вашего аккаунта нет активных push-подписок. Включите переключатель выше.",
        },
        { status: 404 }
      );
    }

    if (result.sent === 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            result.removed > 0
              ? "Подписка устарела и была очищена. Включите переключатель заново."
              : "Не удалось доставить уведомление на устройство",
          result,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      sent: result.sent,
      total: result.total,
      removed: result.removed,
    });
  } catch (err: unknown) {
    console.error("[POST /api/push/test Error]:", err);
    return NextResponse.json(
      { success: false, error: "Ошибка отправки тестового уведомления" },
      { status: 500 }
    );
  }
}
